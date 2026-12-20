/* Grimorio de Maná: small go-between so the app can read public decks and
 * primers from Archidekt (and try Moxfield). Runs free on Cloudflare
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
 *       -> Moxfield's deck JSON as is (Moxfield may refuse; then 502)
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
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Accept",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return json({ error: "solo GET" }, 405, cors);

    const url = new URL(request.url);
    const cache = caches.default;
    const key = new Request(url.toString(), { method: "GET" });
    const hit = await cache.match(key);
    if (hit) return withCors(hit, cors);

    let res;
    try {
      res = await route(url);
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

async function route(url) {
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
    const d = await getJson("https://api2.moxfield.com/v3/decks/all/" + m[1]);
    return json(d);
  }

  return json({ error: "ruta desconocida" }, 404);
}

async function getJson(u) {
  const r = await fetch(u, { headers: { "User-Agent": UA, "Accept": "application/json" }, cf: { cacheTtl: TTL } });
  if (!r.ok) throw new Error("el sitio respondió " + r.status);
  return r.json();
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
