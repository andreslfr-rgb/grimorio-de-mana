/* Grimorio de Maná: small go-between so the app can read public decks and
 * primers from Archidekt and Moxfield. Runs free on Cloudflare
 * Workers. It only talks to those two sites, only reads (GET), and keeps
 * answers in Cloudflare's cache for a few hours so the sites are not
 * asked twice for the same deck.
 *
 * Routes (all GET):
 *   /archidekt/search?commander=Jalira, Master Polymorphist
 *       -> { decks: [{ id, name, views, hasPrimer, updated }] }
 *   /archidekt/deck/7434387
 *       -> { id, name, views, url, primer, cards: [{ n, q, c: [categories] }] }
 *   /moxfield/deck/<publicId>
 *       -> Moxfield's deck JSON (used to import a deck from its link)
 *   /manabox/deck/<id>
 *       -> { name, text } plain decklist from a shared ManaBox link
 *   /spellbook/list?url=<deck link on almost any site>
 *       -> { main: [{ card, quantity }], commanders: [...] }
 *   POST /spellbook/combos  (body: Commander Spellbook "find-my-combos" request)
 *       -> { combos: [{ cards, extra, tag, makes }], near: [... plus miss: [card]] }
 *   /moxfield/search?commander=Jalira, Master Polymorphist
 *       -> { decks: [{ id, name, views, hasPrimer, updated }] }
 *   /moxfield/primer/<publicId>
 *       -> { id, name, views, url, primer, cards: [{ n, q, c: [tags] }] }
 *
 * Moxfield: the personal User Agent Moxfield gave you is read from the
 * Worker secret MOXFIELD_UA (Settings -> Variables and Secrets). It is only
 * sent to Moxfield and never returned to the app. Calls to Moxfield are
 * spaced at least 1.1 s apart, and answers are cached for hours.
 */
const ALLOWED_ORIGINS = [
  "https://andreslfr-rgb.github.io",
  "http://localhost:8766",
  "http://localhost:8000"
];
const UA = "GrimorioDeMana/1.0 (+https://andreslfr-rgb.github.io/grimorio-de-mana/)";
const TTL = 6 * 3600;

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Accept, Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const url0 = new URL(request.url);
    if (request.method === "POST" && url0.pathname.replace(/\/+$/, "") === "/spellbook/combos") {
      try { return withCors(await spellbook(request, ctx), cors); }
      catch (e) { return withCors(json({ error: String(e && e.message || e) }, 502, {}), cors); }
    }
    if (request.method !== "GET") return json({ error: "solo GET" }, 405, cors);

    const url = new URL(request.url);
    const cache = caches.default;
    const key = new Request(url.toString(), { method: "GET" });
    const hit = await cache.match(key);
    if (hit) return withCors(hit, cors);

    let res;
    try {
      res = await route(url, env);
    } catch (e) {
      res = json({ error: String(e && e.message || e) }, 502, {});
    }
    if (res.status === 200) {
      const copy = new Response(res.clone().body, res);
      copy.headers.set("Cache-Control", "public, max-age=" + TTL);
      ctx.waitUntil(cache.put(key, copy));
    }
    return withCors(res, cors);
  }
};

async function route(url, env) {
  const p = url.pathname.replace(/\/+$/, "");
  if (p === "" || p === "/") return json({ ok: true, app: "grimorio-de-mana primers" });

  if (p === "/archidekt/search") {
    const cmd = (url.searchParams.get("commander") || "").slice(0, 120);
    if (!cmd) return json({ error: "falta commander" }, 400);
    const api = "https://archidekt.com/api/decks/v3/?deckFormat=3&orderBy=-viewCount&commanderName=" + encodeURIComponent(cmd);
    const d = await getJson(api);
    const decks = (d.results || []).filter(r => !r.private && !r.unlisted).map(r => ({
      id: r.id, name: r.name, views: r.viewCount || 0, hasPrimer: !!r.hasPrimer, updated: r.updatedAt, size: r.size
    }));
    return json({ decks });
  }

  let m = p.match(/^\/archidekt\/deck\/(\d{1,12})$/);
  if (m) {
    const d = await getJson("https://archidekt.com/api/decks/" + m[1] + "/");
    const inDeck = {};
    (d.categories || []).forEach(c => { inDeck[c.name] = c.includedInDeck !== false; });
    const cards = [];
    (d.cards || []).forEach(c => {
      const cats = (c.categories || []);
      if (cats.length && cats.every(x => inDeck[x] === false)) return; // maybeboard etc.
      const o = (c.card && c.card.oracleCard) || {};
      if (!o.name) return;
      cards.push({ n: o.name, q: c.quantity || 1, c: cats.filter(x => inDeck[x] !== false) });
    });
    return json({
      id: d.id, name: d.name, views: d.viewCount || 0, updated: d.updatedAt,
      url: "https://archidekt.com/decks/" + d.id,
      primer: deltaToText(d.description).slice(0, 12000),
      cards
    });
  }

  m = p.match(/^\/moxfield\/deck\/([A-Za-z0-9_-]{6,40})$/);
  if (m) {
    const d = await moxJson(env, "/v3/decks/all/" + m[1]);
    return json(d);
  }

  if (p === "/spellbook/list") {
    const u = (url.searchParams.get("url") || "").slice(0, 400);
    if (!/^https?:\/\//.test(u)) return json({ error: "falta url" }, 400);
    const d = await getJson("https://backend.commanderspellbook.com/card-list-from-url?url=" + encodeURIComponent(u));
    return json({ main: d.main || [], commanders: d.commanders || [] });
  }

  m = p.match(/^\/manabox\/deck\/([A-Za-z0-9_-]{6,60})$/);
  if (m) return json(await manaboxDeck(m[1]));

  if (p === "/moxfield/search") {
    const cmd = (url.searchParams.get("commander") || "").split(" // ")[0].slice(0, 120);
    if (!cmd) return json({ error: "falta commander" }, 400);
    const cardId = await moxCardId(env, cmd);
    if (!cardId) return json({ decks: [] });
    const d = await moxJson(env, "/v2/decks/search?pageNumber=1&pageSize=20&sortType=views&sortDirection=Descending&fmt=commander&commanderCardId=" + encodeURIComponent(cardId));
    const decks = (d.data || []).filter(r => !r.visibility || r.visibility === "public").map(r => ({
      id: r.publicId, name: r.name, views: r.viewCount || 0, hasPrimer: !!(r.hasPrimer || r.hasDescription),
      updated: r.lastUpdatedAtUtc, size: r.mainboardCount
    })).filter(r => r.id);
    return json({ decks });
  }

  m = p.match(/^\/moxfield\/primer\/([A-Za-z0-9_-]{6,40})$/);
  if (m) {
    const d = await moxJson(env, "/v3/decks/all/" + m[1]);
    // The primer is kept apart from the deck: /v1/decks/<id>/primer -> { content }.
    let primerText = d.description || "";
    if (d.hasPrimer) {
      for (const id of [d.publicId || m[1], d.id]) {
        if (!id) continue;
        try { const pr = await moxJson(env, "/v1/decks/" + id + "/primer"); primerText = pr.content || pr.primer || primerText; break; }
        catch (e) { /* try the next id */ }
      }
    }
    const tags = d.authorTags || {};
    const cards = [];
    const boards = d.boards || {};
    ["commanders", "mainboard"].forEach(b => {
      const list = (boards[b] && boards[b].cards) || {};
      Object.keys(list).forEach(k => {
        const c = list[k], n = c && c.card && c.card.name;
        if (n) cards.push({ n, q: c.quantity || 1, c: tags[n] || [] });
      });
    });
    return json({
      id: d.publicId || m[1], name: d.name, views: d.viewCount || 0, updated: d.lastUpdatedAtUtc,
      url: d.publicUrl || "https://moxfield.com/decks/" + m[1],
      primer: mdToText(primerText).slice(0, 12000),
      cards
    });
  }

  return json({ error: "ruta desconocida" }, 404);
}

async function getJson(u) {
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept": "application/json" }, cf: { cacheTtl: TTL } });
  if (!r.ok) throw new Error("el sitio respondió " + r.status);
  return r.json();
}

// ---- Moxfield: secret User Agent, at most one call per second, card ids cached
let moxNext = 0;
async function moxJson(env, path) {
  const ua = env && env.MOXFIELD_UA;
  if (!ua) throw new Error("falta el secreto MOXFIELD_UA");
  const wait = moxNext - Date.now();
  moxNext = Math.max(Date.now(), moxNext) + 1100;
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  const r = await fetch("https://api2.moxfield.com" + path, { headers: { "User-Agent": ua, "Accept": "application/json" } });
  if (!r.ok) throw new Error("Moxfield respondió " + r.status);
  return r.json();
}
async function moxCardId(env, name) {
  const cache = caches.default;
  const key = new Request("https://grimorio.cache/moxcard/" + encodeURIComponent(name.toLowerCase()));
  const hit = await cache.match(key);
  if (hit) return (await hit.json()).id;
  const d = await moxJson(env, "/v2/cards/search?q=" + encodeURIComponent('!"' + name + '"'));
  const list = d.data || [];
  const low = name.toLowerCase();
  const card = list.find(c => (c.name || "").toLowerCase() === low) ||
               list.find(c => (c.name || "").toLowerCase().split(" // ")[0] === low) || list[0];
  const id = card ? card.id : null;
  if (id) await cache.put(key, new Response(JSON.stringify({ id }), { headers: { "Cache-Control": "public, max-age=2592000" } }));
  return id;
}

// ---- ManaBox: the shared deck page carries the deck as JSON inside an
// <astro-island props="..."> attribute ([type, value] pairs). boardCategory
// 0 = commander, 4 = sideboard, 5 = maybeboard, the rest is the main deck.
async function manaboxDeck(id) {
  const r = await fetch("https://manabox.app/decks/" + id, { headers: { "User-Agent": UA, "Accept": "text/html" }, cf: { cacheTtl: 600 } });
  if (!r.ok) throw new Error("ManaBox respondió " + r.status);
  const html = await r.text();
  let deck = null;
  const re = /<astro-island\b[^>]*\sprops="([^"]*)"/g;
  let mm;
  while ((mm = re.exec(html)) && !deck) {
    try {
      const data = unwrapAstro(JSON.parse(decodeEntities(mm[1])));
      const d = data && (data.deck || data);
      if (d && Array.isArray(d.cards) && d.cards.length) deck = d;
    } catch (e) { /* next island */ }
  }
  let cards = deck ? deck.cards.map(c => ({ n: c.name, q: +c.quantity || 1, b: c.boardCategory })) : [];
  if (!cards.length) { // older pages: loose pattern
    const pat = /"name":\[0,"([^"]+)"\],"quantity":\[0,(\d+)\],"boardCategory":\[0,(\d+)\]/g;
    const flat = decodeEntities(html);
    while ((mm = pat.exec(flat))) cards.push({ n: mm[1], q: +mm[2], b: +mm[3] });
  }
  if (!cards.length) throw new Error("no encontré el mazo en la página de ManaBox (¿es público?)");
  const seen = {}, cmd = [], main = [];
  cards.forEach(c => {
    if (!c.n || c.b === 4 || c.b === 5) return;
    const k = (c.b === 0 ? "C|" : "M|") + c.n;
    if (seen[k]) return; seen[k] = 1;
    (c.b === 0 ? cmd : main).push(c.q + " " + c.n);
  });
  const t = /<title>([^<]*)<\/title>/.exec(html);
  const name = (deck && deck.name) || (t ? decodeEntities(t[1]).replace(/\s*[|–-]\s*ManaBox.*$/i, "").trim() : "");
  return { name, text: (cmd.length ? "Commander\n" + cmd.join("\n") + "\n\n" : "") + "Deck\n" + main.join("\n") };
}
function unwrapAstro(v) {
  if (Array.isArray(v)) {
    if (v.length === 2 && typeof v[0] === "number") return unwrapAstro(v[1]);
    return v.map(unwrapAstro);
  }
  if (v && typeof v === "object") { const o = {}; for (const k in v) o[k] = unwrapAstro(v[k]); return o; }
  return v;
}
function decodeEntities(s) {
  return String(s).replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (a, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
}

// ---- Commander Spellbook: which combos are in a decklist (public data).
async function spellbook(request, ctx) {
  const body = await request.text();
  if (body.length > 60000) throw new Error("lista muy larga");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  const key = new Request("https://grimorio.cache/spellbook/" + hex);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch("https://backend.commanderspellbook.com/find-my-combos", {
    method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA }, body
  });
  if (!r.ok) throw new Error("Spellbook respondió " + r.status);
  const d = await r.json();
  let have = {};
  try {
    const b = JSON.parse(body);
    [...(b.main || []), ...(b.commanders || [])].forEach(c => { const n = String(c.card || "").toLowerCase(); have[n] = 1; have[n.split(" // ")[0]] = 1; });
  } catch (e) { /* keep empty */ }
  const slim = v => {
    const cards = (v.uses || []).map(u => u.card && u.card.name).filter(Boolean);
    return { cards, extra: (v.requires || []).length, tag: v.bracketTag || "",
      makes: (v.produces || []).map(p => p.feature && p.feature.name).filter(Boolean).slice(0, 3),
      steps: String(v.description || "").slice(0, 900),
      miss: cards.filter(n => !have[n.toLowerCase()] && !have[n.split(" // ")[0].toLowerCase()]) };
  };
  const combos = ((d.results && d.results.included) || []).map(v => { const o = slim(v); delete o.miss; return o; });
  const hot = t => /^[RSP]$/.test(t) ? 1 : 0;
  const near = ((d.results && d.results.almostIncluded) || []).map(v => { const o = slim(v); delete o.steps; return o; }).filter(c => c.miss.length === 1)
    .sort((a, b) => hot(b.tag) - hot(a.tag) || a.cards.length - b.cards.length).slice(0, 30);
  const res = json({ combos, near });
  const copy = new Response(res.clone().body, res);
  copy.headers.set("Cache-Control", "public, max-age=" + TTL);
  ctx.waitUntil(cache.put(key, copy));
  return res;
}

// Moxfield primers are Markdown; keep plain text.
function mdToText(md) {
  return String(md || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~`]{1,3}/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Archidekt stores descriptions as Quill "delta" JSON; keep only the text.
function deltaToText(desc) {
  if (!desc) return "";
  try {
    const d = typeof desc === "string" ? JSON.parse(desc) : desc;
    if (d && Array.isArray(d.ops)) return d.ops.map(o => typeof o.insert === "string" ? o.insert : "").join("").trim();
  } catch (e) { /* plain text */ }
  return String(desc);
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, headers || {})
  });
}
function withCors(res, cors) {
  const r = new Response(res.body, res);
  Object.keys(cors).forEach(k => r.headers.set(k, cors[k]));
  return r;
}
