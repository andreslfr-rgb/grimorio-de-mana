/* Grimorio de Maná: the page. Reads decks, runs the sim in a worker, draws
 * the charts and the oracle's tips. */
(function () {
  "use strict";
  var L = window.L;
  var D = window.DeckTools, S = window.CommanderSim, A = window.Advisor;
  var $ = function (id) { return document.getElementById(id); };
  var STORE = "grimorio.decks.v1";
  var TURNS_SHOWN = 10;
  var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = { decks: loadDecks(), cur: null, results: null, sweep: null };
  // Address of the app's go-between for primers (Cloudflare Worker).
  var DEFAULT_PROXY = "https://grimorio-primers.cuentasywea3.workers.dev";
  (function () {
    var q = new URLSearchParams(location.search).get("proxy");
    if (q && /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(q)) try { localStorage.setItem("grimorio.proxy", q.replace(/\/+$/, "")); } catch (e) { /* ignore */ }
  })();
  function proxyUrl() { try { return localStorage.getItem("grimorio.proxy") || DEFAULT_PROXY; } catch (e) { return DEFAULT_PROXY; } }

  // ================================================================ storage
  function loadDecks() {
    try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) { return []; }
  }
  var saveTimer = null;
  function saveSoon() {
    if (state.cur && state.cur.generic) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (state.cur) {
        var i = state.decks.findIndex(function (d) { return d.id === state.cur.id; });
        if (i >= 0) state.decks[i] = state.cur; else state.decks.unshift(state.cur);
      }
      try { localStorage.setItem(STORE, JSON.stringify(state.decks.slice(0, 30))); } catch (e) { /* full */ }
    }, 300);
  }

  // ================================================================ helpers
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 0 : d).replace(".", L.dec) + "%"; }
  function num(x, d) { return x.toFixed(d == null ? 1 : d).replace(".", L.dec); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function icon(name, cls) { return '<svg class="ic' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
  function plural(n, one, many) { return n === 1 ? one : many; }
  function orbs(colors) {
    if (!colors) return '<i class="orb C" title="Incoloro"></i>';
    var names = { W: L("Blanco"), U: L("Azul"), B: L("Negro"), R: L("Rojo"), G: L("Verde") };
    return colors.split("").map(function (c) { return '<i class="orb ' + c + '" title="' + names[c] + '"></i>'; }).join("");
  }
  function show(view) {
    $("viewImport").classList.toggle("hidden", view !== "import");
    $("viewDeck").classList.toggle("hidden", view !== "deck");
    $("dock").classList.toggle("hidden", view !== "deck");
    $("topnav").classList.toggle("hidden", view !== "deck");
    window.scrollTo(0, 0);
    if (view === "deck") reveal();
  }
  // Numbers that count up to their new value.
  function countUp(node, to, fmt) {
    var from = parseFloat(node.dataset.v || "NaN");
    node.dataset.v = to;
    if (REDUCED || isNaN(from) || from === to) { node.textContent = fmt(to); return; }
    var t0 = performance.now(), dur = 650;
    function step(now) {
      var k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      node.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  // Panels fade up as they scroll into view.
  var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -8% 0px" }) : null;
  function reveal() {
    document.querySelectorAll("#viewDeck > .panel, #viewDeck > section.panel").forEach(function (p) {
      if (!io || REDUCED) return;
      if (!p.classList.contains("reveal")) { p.classList.add("reveal"); io.observe(p); }
    });
  }

  // ================================================================ import
  // One box: a deck link (Moxfield, ManaBox, Archidekt, Scryfall, Deckbox,
  // TappedOut, MTGGoldfish…) or the pasted list. A link pasted into the list
  // box also works.
  function setStatus(msg, err) { var s = $("importStatus"); s.textContent = msg || ""; s.classList.toggle("err", !!err); }
  function isLink(v) { return /^https?:\/\/\S+$/i.test(String(v).trim()); }
  function siteName(url) {
    var m = /^https?:\/\/(?:www\.)?([^\/]+)/i.exec(url);
    var h = m ? m[1].toLowerCase() : "";
    return /moxfield/.test(h) ? "Moxfield" : /manabox/.test(h) ? "ManaBox" : /archidekt/.test(h) ? "Archidekt" : /scryfall/.test(h) ? "Scryfall" :
      /deckbox/.test(h) ? "Deckbox" : /tappedout/.test(h) ? "TappedOut" : /mtggoldfish/.test(h) ? "MTGGoldfish" : h;
  }
  function deckToText(d) {
    var lines = [];
    if ((d.commanders || []).length) lines.push("Commander", d.commanders.map(function (c) { return (c.quantity || 1) + " " + c.card; }).join("\n"), "");
    lines.push("Deck", (d.main || []).map(function (c) { return (c.quantity || 1) + " " + c.card; }).join("\n"));
    return lines.join("\n");
  }
  // Any other site: Commander Spellbook reads public deck links from many sites.
  function fetchAnyLink(url) {
    var q = "/card-list-from-url?url=" + encodeURIComponent(url);
    function ask(u) { return fetch(u, { headers: { Accept: "application/json" } }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
    return ask("https://backend.commanderspellbook.com" + q).catch(function () { return ask(proxyUrl() + "/spellbook/list?url=" + encodeURIComponent(url)); })
      .then(function (d) { if (!d || !(d.main || []).length) throw new Error("vacío"); return { text: deckToText(d), name: "" }; });
  }
  function fetchArchidekt(url) {
    var id = (/archidekt\.com\/(?:api\/)?decks\/(\d+)/i.exec(url) || [])[1];
    if (!id) return fetchAnyLink(url);
    return fetch(proxyUrl() + "/archidekt/deck/" + id).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var cmd = [], main = [];
      (d.cards || []).forEach(function (c) { ((c.c || []).indexOf("Commander") >= 0 ? cmd : main).push(c.q + " " + c.n); });
      return { text: (cmd.length ? "Commander\n" + cmd.join("\n") + "\n\n" : "") + "Deck\n" + main.join("\n"), name: d.name };
    }).catch(function () { return fetchAnyLink(url); });
  }
  function importLink(url, name) {
    var px = proxyUrl(), site = siteName(url), p;
    setStatus(L("Consultando a ") + site + "…");
    if (D.moxfieldId(url)) p = D.fetchMoxfield(url, function () { return fetch(px + "/moxfield/deck/" + D.moxfieldId(url)); });
    else if (D.manaboxId(url)) p = fetch(px + "/manabox/deck/" + D.manaboxId(url)).then(function (r) { return r.json(); }).then(function (d) { if (!d || !d.text) throw new Error(d && d.error); return d; });
    else if (/archidekt\.com/i.test(url)) p = fetchArchidekt(url);
    else p = fetchAnyLink(url);
    return p.then(function (r) { return importText(r.text, name || r.name || L("Mazo importado de ") + site); }, function () {
      throw new Error(L("No pude leer ese link. Revisa que el mazo sea público, o copia la lista y pégala en el cuadro de abajo."));
    });
  }
  function runImport(useLink) {
    var btn = $("importBtn"), lb = $("linkBtn");
    var name = $("deckName").value.trim();
    var link = $("deckLink").value.trim(), text = $("deckText").value.trim();
    if (!useLink && !text && link) useLink = true;
    if (!useLink && isLink(text)) { link = text; useLink = true; }
    if (useLink && !isLink(link)) { setStatus(L("Pega el link completo de tu mazo, empezando con https://"), true); return; }
    btn.disabled = lb.disabled = true;
    var p = useLink ? importLink(link, name) : importText(text, name);
    p.catch(function (e) { setStatus(e.message || String(e), true); })
     .then(function () { btn.disabled = lb.disabled = false; });
  }
  $("importBtn").addEventListener("click", function () { runImport(false); });
  $("linkBtn").addEventListener("click", function () { runImport(true); });
  $("deckLink").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); runImport(true); } });

  function importText(text, name) {
    var parsed = D.parseList(text);
    if (!parsed.entries.length) return Promise.reject(new Error(L("No encontré cartas en el texto. Una carta por línea, como «1 Sol Ring».")));
    setStatus(L("Consultando a Scryfall por ") + parsed.entries.length + L(" cartas…"));
    return D.lookup(parsed.entries.map(function (e) { return e.name; }), null, function (done, all) {
      setStatus(L("Consultando a Scryfall… ") + done + L(" de ") + all);
    }, parsed.entries).then(function (r) {
      var model = D.buildModel(parsed, r.cards, name);
      model.notFound = r.notFound;
      if (!model.cards.length) throw new Error(L("Scryfall no reconoció las cartas. Revisa el formato de la lista."));
      setStatus("");
      openDeck(newDeck(model));
    }, function (e) {
      throw new Error(L("No pude consultar a Scryfall (") + e.message + L("). ¿Tienes conexión?"));
    });
  }

  function newDeck(model) {
    var s = D.summarize(model);
    return {
      id: "d" + Date.now().toString(36), model: model,
      adj: { lands: s.lands, ramp: s.ramp, draw: s.draw, tapped: s.tapped, cmd: s.commander },
      colors: false, precise: false
    };
  }

  $("demoBtn").addEventListener("click", function () {
    var rm = {}, dm = {};
    S.rampMix(10).forEach(function (p) { rm[["land", "spell", "sol", "rock", "dork", "growth", "cultivate"][p[0]]] = p[1]; });
    S.drawMix(10).forEach(function (p) { dm[["", "", "", "", "", "", "", "cantrip", "draw2", "draw3", "engine", "value"][p[0]]] = p[1]; });
    var curve = S.curveFor(3.2, 37, S.rampMix(10), S.drawMix(10));
    var cheap = 0, top = 0;
    Object.keys(curve).forEach(function (k) { if (+k <= 2) cheap += curve[k]; if (+k >= 6) top += curve[k]; });
    openDeck({
      id: "demo", generic: true,
      model: { name: L("Mazo genérico"), cards: [], commanderCards: [{ name: L("Comandante genérico"), cmc: 4, identity: "", art: "" }] },
      base: { lands: 37, tapped: 0, fetches: 0, rampMix: rm, drawMix: dm, curve: curve, ramp: 10, draw: 10,
              commander: 4, colors: "", allColorLands: 0, total: 99, avg: 3.2, spells: 42, nonland: 62,
              cheap: cheap + 9, top: top },
      adj: { lands: 37, ramp: 10, draw: 10, tapped: 0, cmd: 4 }, colors: false, precise: false
    });
  });

  $("homeBtn").addEventListener("click", function () { renderSaved(); show("import"); });

  function renderSaved() {
    var ul = $("savedList"); ul.innerHTML = "";
    var decks = state.decks.filter(function (d) { return !d.generic; });
    $("savedEmpty").classList.toggle("hidden", decks.length > 0);
    renderPod(decks);
    decks.forEach(function (d) {
      var c = d.model.commanderCards[0] || {};
      var s = D.summarize(d.model);
      var li = el("li");
      li.innerHTML = (c.art ? '<img class="thumb" alt="" loading="lazy" src="' + esc(c.art) + '">' : '<span class="thumb"></span>') +
        '<button class="open"><b>' + esc(d.model.name) + '</b><span>' + s.lands + L(" tierras · ") + s.ramp + " ramp · " + s.draw + L(" robo") +
        (d.pw ? '<em class="pw">B' + d.pw.bracket + " · " + num(d.pw.power, 1) + "</em>" : "") + "</span></button>" +
        L('<button class="del" aria-label="Borrar ') + esc(d.model.name) + '">' + icon("trash") + "</button>";
      li.querySelector(".open").addEventListener("click", function () { openDeck(d); });
      li.querySelector(".del").addEventListener("click", function () {
        if (!confirm(L("¿Borrar «") + d.model.name + L("» de este dispositivo?"))) return;
        state.decks = state.decks.filter(function (x) { return x.id !== d.id; });
        try { localStorage.setItem(STORE, JSON.stringify(state.decks)); } catch (e) { /* ignore */ }
        renderSaved();
      });
      ul.appendChild(li);
    });
  }

  // Pod check, like EDHcheck's: do the saved decks fit at the same table?
  function renderPod(decks) {
    var box = $("podBox"); if (!box) return;
    var rated = decks.filter(function (d) { return d.pw; });
    if (rated.length < 2) { box.classList.add("hidden"); return; }
    var brs = rated.map(function (d) { return d.pw.bracket; }), pws = rated.map(function (d) { return d.pw.power; });
    var bSpread = Math.max.apply(null, brs) - Math.min.apply(null, brs), pSpread = Math.max.apply(null, pws) - Math.min.apply(null, pws);
    var strong = rated.slice().sort(function (a, b) { return b.pw.power - a.pw.power; })[0];
    var verdict = bSpread === 0 && pSpread <= 1.5 ? L("Tus mazos están parejos: pueden jugar en la misma mesa.")
      : bSpread <= 1 && pSpread <= 2.5 ? L("Tus mazos están cerca. El más fuerte es <b>") + esc(strong.model.name) + L("</b>: juégalo con cuidado o bájale un poco.")
      : L("Hay mucha diferencia entre tus mazos. <b>") + esc(strong.model.name) + L("</b> le gana fácil al resto: júntalo con mazos de su nivel.");
    box.innerHTML = '<b>' + L("Tu mesa") + "</b> · " + rated.length + L(" mazos analizados, brackets ") + Math.min.apply(null, brs) + "–" + Math.max.apply(null, brs) +
      L(", poder ") + num(Math.min.apply(null, pws), 1) + "–" + num(Math.max.apply(null, pws), 1) + ". " + verdict;
    box.classList.remove("hidden");
  }

  // ================================================================ deck view
  function base() { return state.cur.generic ? state.cur.base : D.summarize(state.cur.model); }

  function openDeck(deck) {
    state.cur = deck; state.results = null; state.sweep = null;
    state.report = null; state.mb = null; state.tipsMana = null; state.tipsDeck = null; state.brSel = null;
    if (!deck.generic) saveSoon();
    $("secPower").classList.toggle("hidden", !!deck.generic);
    renderPower(null); renderSummary();
    $("manaBase").innerHTML = '<p class="hint">' + L("Esperando la simulación…") + "</p>";
    $("kpis").innerHTML = "";
    renderHero(); renderComposition(); setupSliders(); renderCards();
    $("tColors").checked = !!deck.colors; $("tPrecise").checked = !!deck.precise;
    show("deck");
    ensureTags(deck);
    simulate();
  }

  function renderHero() {
    var m = state.cur.model, c = m.commanderCards[0] || { name: L("Sin comandante"), cmc: 4, identity: "" };
    $("heroName").textContent = m.commanderCards.length ? m.commanderCards.map(function (x) { return x.name; }).join(" + ") : m.name;
    var glow = "radial-gradient(circle at 70% 30%, #1d4f7a, #060a14 70%)";
    $("heroArt").style.backgroundImage = c.art ? 'url("' + c.art.replace(/"/g, "") + '"), ' + glow : glow;
    $("heroCredit").textContent = c.artist ? L("Arte: ") + c.artist : "";
    var s = base();
    $("heroOrbs").innerHTML = orbs(s.colors);
    $("heroCmc").textContent = s.commander;
    var named = m.name && m.commanderCards.length && m.name !== m.commanderCards[0].name;
    $("heroDeck").textContent = (named ? m.name + " · " : "") + (s.total + m.commanderCards.length) + L(" cartas");
    var cands = m.cards.filter(function (x) { return x.legendary && x.qty === 1; });
    var wrap = $("cmdrPickWrap"), sel = $("cmdrPick");
    if (!state.cur.generic && (cands.length || !m.commanderCards.length)) {
      wrap.classList.remove("hidden");
      sel.innerHTML = (m.commanderCards[0] ? '<option value="">' + esc(m.commanderCards[0].name) + "</option>" : L('<option value="">— elige —</option>')) +
        cands.map(function (x) { return '<option value="' + esc(x.name) + '">' + esc(x.name) + "</option>"; }).join("");
    } else wrap.classList.add("hidden");
  }
  $("cmdrPick").addEventListener("change", function () {
    var name = this.value; if (!name) return;
    var m = state.cur.model;
    var idx = m.cards.findIndex(function (x) { return x.name === name; });
    if (idx < 0) return;
    var nc = m.cards.splice(idx, 1)[0];
    if (m.commanderCards[0]) m.cards.push(m.commanderCards[0]);
    m.commanderCards[0] = nc;
    var s = D.summarize(m);
    state.cur.adj = { lands: s.lands, ramp: s.ramp, draw: s.draw, tapped: s.tapped, cmd: s.commander };
    saveSoon(); renderHero(); renderComposition(); setupSliders(); renderCards(); simulate();
  });

  function renderComposition() {
    var s = base(), box = $("composition");
    var stats = [
      { i: "land", tone: "#5fd39a", g: L("Poco común"), n: s.lands, l: L("Tierras"), s: [s.tapped ? s.tapped + L(" giradas") : "", s.fetches ? s.fetches + " fetch" : ""].filter(Boolean).join(" · ") || L("todas entran listas") },
      { i: "ramp", tone: "#4fb4ff", g: L("Raro"), n: s.ramp, l: "Ramp", s: rampText(s.rampMix) },
      { i: "draw", tone: "#b57bff", g: L("Épico"), n: s.draw, l: L("Robo"), s: drawText(s.drawMix) },
      { i: "spell", tone: "#f2c46b", g: L("Legendario"), n: num(s.avg, 2), l: L("Coste promedio"), s: L("sin contar tierras") }
    ];
    var html = stats.map(function (c) {
      return '<div class="stat" style="--tone:' + c.tone + '"><div class="ico">' + icon(c.i) + '</div><div><div class="n">' + c.n +
        '</div><div class="l">' + c.l + '</div><div class="s">' + esc(c.s) + '</div></div><span class="grade">' + c.g + "</span></div>";
    }).join("");
    var by = curveBy(), max = 1, k;
    for (k = 0; k <= 8; k++) max = Math.max(max, by[k] || 0);
    var bars = "";
    for (k = 0; k <= 8; k++) {
      var v = by[k] || 0;
      bars += '<div class="b" title="' + v + L(" cartas de coste ") + k + '"><span class="v">' + (v || "") + '</span><div class="bar' + (k >= 6 ? " top" : "") +
        '" style="--d:' + k + ";height:" + (v / max * 68) + '%"></div><span class="k">' + (k === 8 ? "8+" : k) + "</span></div>";
    }
    var total = s.total + (state.cur.model.commanderCards.length || 0);
    html += L('<div class="curve-card"><div class="l">Curva de maná <span>') + (s.cheap || 0) + L(" de coste ≤2 · ") + (s.top || 0) + L(" de 6+</span></div>") +
      '<div class="minicurve">' + bars + "</div>" +
      (state.cur.generic || total === 100 ? "" : L('<div class="s">Tu lista tiene ') + total + L(" cartas con el comandante. La simulación la ajusta a 99 + comandante quitando o repitiendo hechizos.</div>")) +
      ((state.cur.model.notFound || []).length ? L('<div class="s">No encontré en Scryfall: ') + esc(state.cur.model.notFound.join(", ")) + "</div>" : "") +
      "</div>";
    if (!state.cur.generic) {
      var TY = [["Land", L("Tierras")], ["Creature", L("Criaturas")], ["Planeswalker", "Planeswalkers"], ["Battle", L("Batallas")], ["Instant", L("Instantáneos")], ["Sorcery", L("Conjuros")], ["Artifact", L("Artefactos")], ["Enchantment", L("Encantamientos")]];
      var tc = {}, tmax = 1;
      state.cur.model.cards.forEach(function (x) {
        var t = ["land", "tapland", "fetch"].indexOf(x.kind) >= 0 ? "Land" : (TY.filter(function (y) { return y[0] !== "Land" && new RegExp("\\b" + y[0] + "\\b").test(x.type || ""); })[0] || [null])[0];
        if (t) { tc[t] = (tc[t] || 0) + (x.qty || 1); tmax = Math.max(tmax, tc[t]); }
      });
      html += L('<div class="curve-card types"><div class="l">Tipos de carta</div>') + TY.filter(function (y) { return tc[y[0]]; }).map(function (y) {
        return '<div class="row2"><span>' + y[1] + "</span>" + bar(tc[y[0]] / tmax) + "<b>" + tc[y[0]] + "</b></div>";
      }).join("") + "</div>";
    }
    box.innerHTML = html;
  }
  function curveBy() {
    var s = base(), by = {};
    if (state.cur.generic) { Object.keys(s.curve).forEach(function (k) { by[k] = s.curve[k]; }); return by; }
    state.cur.model.cards.forEach(function (x) {
      if (D.LAND_KINDS.indexOf(x.kind) >= 0) return;
      var k = Math.min(8, Math.max(0, x.cmc)); by[k] = (by[k] || 0) + x.qty;
    });
    return by;
  }
  function rampText(m) {
    var names = { sol: "Sol Ring", rock: L("rocas"), dork: L("criaturas"), growth: L("busca 1"), cultivate: L("busca 2") };
    return Object.keys(names).filter(function (k) { return m[k]; }).map(function (k) { return m[k] + " " + names[k]; }).join(" · ") || L("ninguno");
  }
  function drawText(m) {
    var names = { cantrip: L("baratos"), draw2: L("roba 2"), draw3: L("roba 3+"), engine: L("motores"), value: L("criaturas"), wheel: "wheels" };
    return Object.keys(names).filter(function (k) { return m[k]; }).map(function (k) { return m[k] + " " + names[k]; }).join(" · ") || L("ninguno");
  }

  // ================================================================ sliders
  var SL = { lands: "sLands", ramp: "sRamp", draw: "sDraw", tapped: "sTapped", cmd: "sCmd" };
  var OUT = { lands: "oLands", ramp: "oRamp", draw: "oDraw", tapped: "oTapped", cmd: "oCmd" };
  function setupSliders() {
    var a = state.cur.adj;
    Object.keys(SL).forEach(function (k) { $(SL[k]).value = a[k]; });
    clampSliders(); paintSliders();
  }
  function clampSliders() {
    var a = state.cur.adj;
    $("sTapped").max = a.lands;
    if (a.tapped > a.lands) { a.tapped = a.lands; $("sTapped").value = a.tapped; }
    var room = 89;   // keep room for at least 10 other spells
    $("sRamp").max = Math.min(24, room - a.lands - a.draw);
    $("sDraw").max = Math.min(24, room - a.lands - a.ramp);
    $("sLands").max = Math.min(48, room - a.ramp - a.draw);
  }
  function paintSliders() {
    var a = state.cur.adj, b0 = base();
    var orig = { lands: b0.lands, ramp: b0.ramp, draw: b0.draw, tapped: b0.tapped, cmd: b0.commander };
    Object.keys(SL).forEach(function (k) {
      var inp = $(SL[k]);
      var p = (inp.value - inp.min) / ((inp.max - inp.min) || 1) * 100;
      inp.style.setProperty("--pct", p + "%");
      var d = a[k] - orig[k];
      $(OUT[k]).innerHTML = (d ? '<span class="delta ' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "+" : "−") + Math.abs(d) + "</span>" : "") + "<b>" + a[k] + "</b>";
    });
  }
  var simTimer = null;
  Object.keys(SL).forEach(function (k) {
    $(SL[k]).addEventListener("input", function () {
      state.cur.adj[k] = parseInt(this.value, 10);
      clampSliders(); paintSliders();
      clearTimeout(simTimer); simTimer = setTimeout(simulate, 180);
      saveSoon();
    });
  });
  $("resetBtn").addEventListener("click", function () {
    var s = base();
    state.cur.adj = { lands: s.lands, ramp: s.ramp, draw: s.draw, tapped: s.tapped, cmd: s.commander };
    setupSliders(); simulate(); saveSoon();
  });
  $("tColors").addEventListener("change", function () { state.cur.colors = this.checked; simulate(); saveSoon(); });
  $("tPrecise").addEventListener("change", function () { state.cur.precise = this.checked; simulate(); saveSoon(); });

  // ================================================================ sim jobs
  function largest(mix, order) {
    var best = null;
    order.forEach(function (k) { if ((mix[k] || 0) > 0 && (best === null || mix[k] > mix[best])) best = k; });
    return best;
  }
  function optsFor(a, s, games) {
    var rampMix = Object.assign({}, s.rampMix), drawMix = Object.assign({}, s.drawMix), r = s.ramp, d = s.draw, k;
    while (r < a.ramp) { rampMix.rock = (rampMix.rock || 0) + 1; r++; }
    while (r > a.ramp) { k = largest(rampMix, ["rock", "cultivate", "growth", "dork", "sol"]); if (!k) break; rampMix[k]--; r--; }
    while (d < a.draw) { drawMix.draw2 = (drawMix.draw2 || 0) + 1; d++; }
    while (d > a.draw) { k = largest(drawMix, ["draw2", "engine", "value", "draw3", "cantrip", "wheel"]); if (!k) break; drawMix[k]--; d--; }
    var lands = a.lands, tapped = Math.min(a.tapped, lands), fetches = Math.min(s.fetches || 0, lands - tapped);
    var colors = state.cur.colors ? s.colors : "";
    var curve = s.curve && Object.keys(s.curve).length ? s.curve : null;
    return {
      lands: lands, tapped: tapped, fetches: fetches, rampMix: rampMix, drawMix: drawMix, curve: curve,
      commander: a.cmd, games: games, seed: 1, turns: 12,
      colors: colors, duals: colors ? Math.min(s.allColorLands || 0, lands - tapped) : 0
    };
  }
  // The same deck with its wheels played as ordinary 3-mana spells.
  function withoutWheels(o) {
    var w = o.drawMix.wheel || 0, curve = Object.assign({}, o.curve || {});
    curve[3] = (curve[3] || 0) + w;
    return Object.assign({}, o, { drawMix: Object.assign({}, o.drawMix, { wheel: 0 }), curve: curve });
  }
  function origAdj(s) { return { lands: s.lands, ramp: s.ramp, draw: s.draw, tapped: s.tapped, cmd: s.commander }; }
  function same(a, b) { return a.lands === b.lands && a.ramp === b.ramp && a.draw === b.draw && a.tapped === b.tapped && a.cmd === b.cmd; }

  var workers = {};
  function post(slot, jobs) {
    if (workers[slot]) workers[slot].terminate();
    var w = new Worker("worker.js?v=25");
    workers[slot] = w;
    var p = new Promise(function (resolve, reject) {
      w.onmessage = function (e) {
        w.terminate(); if (workers[slot] === w) workers[slot] = null;
        if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data.results);
      };
      w.onerror = function (e) { reject(new Error(e.message || L("error en la simulación"))); };
    });
    w.postMessage({ jobs: jobs });
    return p;
  }

  var simSeq = 0;
  function setBusy(on, text) {
    $("simBar").classList.toggle("busy", on);
    $("simStatus").textContent = text;
  }
  function simulate() {
    if (!state.cur) return;
    var seq = ++simSeq, s = base(), a = state.cur.adj;
    var colorsOn = state.cur.colors && s.colors;
    var games = state.cur.precise ? 20000 : (colorsOn ? 3000 : 5000);
    var jobs = [optsFor(origAdj(s), s, games)];
    var changed = !same(a, origAdj(s));
    if (changed) jobs.push(optsFor(a, s, games));
    var adjOpts = jobs[jobs.length - 1], extra = {};
    if (adjOpts.tapped >= 3) { extra.noTapped = jobs.length; jobs.push(Object.assign({}, adjOpts, { tapped: 0 })); }
    if (adjOpts.drawMix.wheel) { extra.noWheel = jobs.length; jobs.push(withoutWheels(adjOpts)); }
    setBusy(true, L("El oráculo está jugando ") + (games * jobs.length).toLocaleString(L("es-CL")) + L(" partidas…"));
    $("kpis").querySelectorAll(".kpi").forEach(function (k) { k.classList.add("busy"); });
    ["chartCurve", "chartCmdr", "chartSweep"].forEach(function (id) { $(id).classList.add("busy"); });
    post("main", jobs).then(function (res) {
      if (seq !== simSeq) return;
      state.results = { orig: res[0], adj: changed ? res[1] : res[0], changed: changed, games: games, opts: adjOpts,
                        noTapped: extra.noTapped ? res[extra.noTapped] : null, noWheel: extra.noWheel ? res[extra.noWheel] : null };
      setBusy(false, games.toLocaleString(L("es-CL")) + L(" partidas por mazo · mismas barajadas para comparar"));
      $("chartCurve").classList.remove("busy"); $("chartCmdr").classList.remove("busy");
      renderKpis(); renderCharts(); renderTips();
      sweep(seq, adjOpts, colorsOn);
    }, function (e) {
      if (seq === simSeq) setBusy(false, "Error: " + e.message);
    });
  }

  function sweep(seq, adjOpts, colorsOn) {
    var NL = adjOpts.lands, lo = Math.max(28, NL - 5), hi = Math.min(46, NL + 5);
    var games = state.cur.precise ? 8000 : (colorsOn ? 1500 : 3000), jobs = [];
    for (var l = lo; l <= hi; l++) {
      if (99 - l - sum(adjOpts.rampMix) - sum(adjOpts.drawMix) < 5) break;
      var tapped = Math.min(Math.round(adjOpts.tapped * l / NL), l);
      jobs.push(Object.assign({}, adjOpts, { lands: l, tapped: tapped, fetches: Math.min(adjOpts.fetches, l - tapped),
        duals: adjOpts.colors ? Math.min(Math.round(adjOpts.duals * l / NL), l) : 0, games: games }));
    }
    $("sweepStatus").textContent = L("Probando de ") + lo + L(" a ") + (lo + jobs.length - 1) + L(" tierras…");
    $("chartSweep").classList.add("busy");
    post("sweep", jobs).then(function (res) {
      if (seq !== simSeq) return;
      $("chartSweep").classList.remove("busy");
      state.sweep = { rows: res.map(function (r, i) { return { lands: jobs[i].lands, r: r }; }), current: L, games: games };
      var rc = landRec(advice()), bb = bestRange(state.sweep.rows).best;
      $("sweepStatus").textContent = games.toLocaleString(L("es-CL")) + L(" partidas por cantidad de tierras") +
        (rc && rc !== bb ? L(". La simulación rinde más con ") + bb + L(", pero recomiendo ") + rc + L(": tu mazo necesita maná extra y fallar una tierra cuesta más que tener una de más.") : "");
      renderSweep(); renderTips();
    }, function (e) { if (seq === simSeq) $("sweepStatus").textContent = "Error: " + e.message; });
  }
  function sum(m) { return Object.keys(m).reduce(function (a, k) { return a + (m[k] || 0); }, 0); }
  // "Presión en mesa": each spell adds its cost for every turn it has been
  // out, through turn 10 (sum of mana spent so far, turn by turn, / 10).
  function pace(r) { var t, a = 0; for (t = 1; t <= 10; t++) a += r["spent_t" + t]; return a / 10; }

  // ================================================================ KPIs
  var KPI_DEFS = [
    { id: "t4", i: "land", tone: "#6fd8ff", ring: true, up: true, l: L("Maná a tiempo en el turno 4"), v: function (r) { return r.on_curve_by_turn[3]; } },
    { id: "cmd", i: "crown", tone: "#f2c46b", ring: true, up: true, l: function () { return L("Comandante en mesa en el turno ") + state.cur.adj.cmd; }, v: function (r) { return r.cmdr_on_time; } },
    { id: "colors", i: "prism", tone: "#b57bff", ring: true, up: true, l: L("Todos tus colores en el turno 4"), v: function (r) { return r.colors_by_t4; }, when: function (r) { return state.cur.colors && r.colors; } },
    { id: "cturn", i: "hourglass", tone: "#f2c46b", up: false, abs: 1, l: L("Turno promedio del comandante"), v: function (r) { return r.cmdr_turn; } },
    { id: "pace", i: "flame", tone: "#6fd8ff", up: true, abs: 1, l: L("Presión en mesa, turnos 1 a 10"), v: pace },
    { id: "slow", i: "spell", tone: "#b57bff", ring: true, up: false, l: L("Sin jugar hechizos en los turnos 1 a 4"), v: function (r) { return r.no_spell_t1_t4; } },
    { id: "stuck", i: "lock", tone: "#ff6b7a", ring: true, up: false, l: L("Atascado con 2 tierras o menos en el turno 4"), v: function (r) { return r.stuck_t4; } },
    { id: "mull", i: "cycle", tone: "#a9b8cc", ring: true, up: false, l: L("Partidas con mulligan"), v: function (r) { return r.mull_any; } }
  ];
  var C = 2 * Math.PI * 34;
  function renderKpis() {
    var R = state.results, o = R.orig, a = R.adj, box = $("kpis");
    var defs = KPI_DEFS.filter(function (k) { return !k.when || k.when(a); });
    var ids = defs.map(function (k) { return k.id; }).join(",");
    if (box.dataset.ids !== ids) {
      box.dataset.ids = ids;
      box.innerHTML = defs.map(function (k) {
        var top = k.ring ?
          '<div class="ring"><svg viewBox="0 0 80 80"><circle class="track" cx="40" cy="40" r="34"/><circle class="ghost" cx="40" cy="40" r="34"/>' +
          '<circle class="val" cx="40" cy="40" r="34" stroke-dasharray="' + C + '" stroke-dashoffset="' + C + '"/></svg>' +
          '<div class="num">' + icon(k.i) + '<span class="v"></span></div></div>' :
          '<div class="big">' + icon(k.i) + '<span class="v"></span></div>';
        return '<div class="kpi" data-k="' + k.id + '" style="--tone:' + k.tone + '">' + top + '<div class="l"></div><div class="d"></div></div>';
      }).join("");
    }
    defs.forEach(function (k) {
      var node = box.querySelector('[data-k="' + k.id + '"]');
      node.classList.remove("busy");
      var v = k.v(a), ov = k.v(o), fmt = k.ring ? function (x) { return pct(x); } : function (x) { return num(x, 1); };
      node.querySelector(".l").textContent = typeof k.l === "function" ? k.l() : k.l;
      countUp(node.querySelector(".v"), v, fmt);
      if (k.ring) {
        var val = node.querySelector(".val"), ghost = node.querySelector(".ghost");
        requestAnimationFrame(function () { val.setAttribute("stroke-dashoffset", C * (1 - Math.max(0, Math.min(1, v)))); });
        ghost.style.display = R.changed ? "" : "none";
        ghost.setAttribute("stroke-dasharray", (C * Math.max(0, Math.min(1, ov))).toFixed(1) + " " + C);
      }
      var d = v - ov, dn = node.querySelector(".d");
      if (!R.changed) { dn.className = "d"; dn.textContent = ""; return; }
      var small = Math.abs(d) < (k.abs ? 0.05 : 0.002), better = (d > 0) === k.up;
      dn.className = "d" + (small ? "" : better ? " better" : " worse");
      dn.textContent = small ? L("igual que tu mazo") : (d > 0 ? "▲ " : "▼ ") + (k.abs ? num(Math.abs(d), 1) : num(Math.abs(d) * 100, 1) + " pts") + L(" · antes ") + fmt(ov);
    });
  }

  // ================================================================ charts
  var tip = $("tooltip");
  function showTip(html, x, y) {
    tip.innerHTML = html; tip.classList.remove("hidden");
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14));
    var top = y - h - 14; if (top < 64) top = y + 18;
    tip.style.left = left + "px"; tip.style.top = top + "px";
  }
  function hideTip() { tip.classList.add("hidden"); }
  document.addEventListener("scroll", hideTip, { passive: true });

  var chartId = 0;
  function lineChart(box, series, opts) {
    var W = 640, H = 300, m = { l: 56, r: 132, t: 14, b: 50 };
    var n = series[0].values.length, iw = W - m.l - m.r, ih = H - m.t - m.b, id = "g" + (++chartId);
    var x = function (i) { return m.l + (n === 1 ? 0 : i * iw / (n - 1)); };
    var y = function (v) { return m.t + ih - v * ih; };
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.label) + '"><defs>';
    series.forEach(function (s, k) {
      svg += '<linearGradient id="' + id + k + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s.color + '" stop-opacity=".28"/><stop offset="1" stop-color="' + s.color + '" stop-opacity="0"/></linearGradient>';
    });
    svg += '</defs><g class="grid">';
    [0, .25, .5, .75, 1].forEach(function (g) { svg += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(g) + '" y2="' + y(g) + '"/>'; });
    svg += '</g><g class="axis">';
    [0, .25, .5, .75, 1].forEach(function (g) { svg += '<text x="' + (m.l - 8) + '" y="' + (y(g) + 6) + '" text-anchor="end">' + Math.round(g * 100) + "%</text>"; });
    for (var i = 0; i < n; i++) svg += '<text x="' + x(i) + '" y="' + (H - m.b + 24) + '" text-anchor="middle">' + (i + 1) + "</text>";
    svg += '<text class="axis-title" x="' + (m.l + iw / 2) + '" y="' + (H - 2) + L('" text-anchor="middle">Turno</text></g>');
    var ends = series.map(function (s) { return { s: s, y: y(s.values[n - 1]) }; }).sort(function (a, b) { return a.y - b.y; });
    for (i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 22) ends[i].y = ends[i - 1].y + 22;
    series.forEach(function (s, k) {
      var d = s.values.map(function (v, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); }).join(" ");
      var area = d + " L" + x(n - 1).toFixed(1) + " " + y(0) + " L" + x(0).toFixed(1) + " " + y(0) + " Z";
      svg += '<g class="series">' + (k === series.length - 1 ? '<path class="area" d="' + area + '" fill="url(#' + id + k + ')"/>' : "") +
        '<path class="line" pathLength="1" d="' + d + '" stroke="' + s.color + '"/></g>';
    });
    ends.forEach(function (e) {
      svg += '<text class="endlabel" x="' + (W - m.r + 8) + '" y="' + (e.y + 6) + '">' + esc(e.s.name) + " " + pct(e.s.values[n - 1]) + "</text>";
    });
    svg += '<line class="cross" x1="0" x2="0" y1="' + m.t + '" y2="' + (m.t + ih) + '" visibility="hidden"/><g class="dots"></g>';
    svg += '<rect x="' + m.l + '" y="' + m.t + '" width="' + iw + '" height="' + ih + '" fill="transparent" class="hit"/></svg>';
    box.innerHTML = svg;
    var svgEl = box.querySelector("svg"), hit = box.querySelector(".hit"), cross = box.querySelector(".cross"), dots = box.querySelector(".dots");
    function move(ev) {
      var r = svgEl.getBoundingClientRect(), sx = (ev.clientX - r.left) * W / r.width;
      var i = Math.max(0, Math.min(n - 1, Math.round((sx - m.l) / (iw / (n - 1)))));
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      dots.innerHTML = series.map(function (s) {
        return '<circle cx="' + x(i) + '" cy="' + y(s.values[i]) + '" r="5.5" fill="' + s.color + '" stroke="#0d1524" stroke-width="2.5"/>';
      }).join("");
      showTip(L("<b>Turno ") + (i + 1) + "</b>" + series.map(function (s) {
        return '<div class="row"><i style="background:' + s.color + '"></i>' + esc(s.name) + "<span>" + pct(s.values[i], 1) + "</span></div>";
      }).join(""), ev.clientX, ev.clientY);
    }
    function leave() { cross.setAttribute("visibility", "hidden"); dots.innerHTML = ""; hideTip(); }
    hit.addEventListener("pointermove", move);
    hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", leave);
  }
  function legend(box, series) {
    box.innerHTML = series.length < 2 ? "" : series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + "</span>"; }).join("");
  }
  function table(box, header, rows) {
    box.innerHTML = '<table class="data"><thead><tr>' + header.map(function (h) { return "<th>" + h + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table>";
  }

  var COL_ORIG = "#e0a53a", COL_ADJ = "#3cb8ee", COL_OTHER = "#4f6382";
  function seriesFor(key) {
    var R = state.results;
    var s = [{ name: L("Tu mazo"), color: COL_ORIG, values: R.orig[key].slice(0, TURNS_SHOWN) }];
    if (R.changed) s.push({ name: L("Ajustado"), color: COL_ADJ, values: R.adj[key].slice(0, TURNS_SHOWN) });
    return s;
  }
  function renderCharts() {
    [["on_curve_by_turn", "chartCurve", "legendCurve", "tableCurve", L("Maná a tiempo por turno")],
     ["cmdr_by_turn", "chartCmdr", "legendCmdr", "tableCmdr", L("Comandante en mesa por turno")]].forEach(function (c) {
      var s = seriesFor(c[0]);
      legend($(c[2]), s);
      lineChart($(c[1]), s, { label: c[4] });
      table($(c[3]), [L("Turno")].concat(s.map(function (x) { return x.name; })),
        s[0].values.map(function (_, i) { return [i + 1].concat(s.map(function (x) { return pct(x.values[i], 1); })); }));
    });
  }

  function bestRange(rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return pace(r.r); }));
    var best = rows.find(function (r) { return pace(r.r) === max; });
    var ok = rows.filter(function (r) { return pace(r.r) >= max * 0.995; });
    return { best: best.lands, lo: ok[0].lands, hi: ok[ok.length - 1].lands, max: max };
  }

  function renderSweep() {
    var sw = state.sweep, rows = sw.rows, box = $("chartSweep");
    if (!rows.length) { box.innerHTML = ""; return; }
    var br = bestRange(rows);
    var rec = landRec(advice()) || br.best;
    if (!rows.some(function (r) { return r.lands === rec; })) rec = br.best;
    var vals = rows.map(function (r) { return pace(r.r); });
    var vmin = Math.min.apply(null, vals), vmax = br.max;
    var floor = Math.max(0, Math.floor(vmin - Math.max(1, (vmax - vmin) * 0.8))), top = Math.ceil(vmax + 0.3);
    var W = 640, H = 290, m = { l: 50, r: 12, t: 30, b: 52 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    var bw = iw / rows.length, gap = 4;
    var y = function (v) { return m.t + ih - (v - floor) / (top - floor) * ih; };
    var svg = '<svg viewBox="0 0 ' + W + " " + H + L('" role="img" aria-label="Presión en mesa según cantidad de tierras"><defs>') +
      '</defs><g class="grid">';
    var step = Math.max(1, Math.ceil((top - floor) / 4)), g;
    for (g = floor; g <= top; g += step) svg += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(g) + '" y2="' + y(g) + '"/>';
    svg += '</g><g class="axis">';
    for (g = floor; g <= top; g += step) svg += '<text x="' + (m.l - 8) + '" y="' + (y(g) + 6) + '" text-anchor="end">' + g + "</text>";
    svg += '<text class="axis-title" x="' + (m.l + iw / 2) + '" y="' + (H - 2) + L('" text-anchor="middle">Tierras en el mazo</text></g>');
    rows.forEach(function (r, i) {
      var v = pace(r.r), x0 = m.l + i * bw + gap / 2, w = bw - gap, yy = y(v), h = m.t + ih - yy;
      var isBest = r.lands === rec, inRange = r.lands >= br.lo && r.lands <= br.hi, isCur = r.lands === sw.current;
      var isSim = r.lands === br.best && !isBest;
      var fill = isBest ? COL_ADJ : isSim ? COL_ORIG : COL_OTHER, op = 1;
      var rad = Math.min(5, w / 2);
      svg += '<path class="bar" data-i="' + i + '" style="animation-delay:' + (i * 35) + 'ms" fill="' + fill + '" fill-opacity="' + op + '" d="M' + x0 + " " + (yy + h) + "V" + (yy + rad) + "Q" + x0 + " " + yy + " " + (x0 + rad) + " " + yy +
        "H" + (x0 + w - rad) + "Q" + (x0 + w) + " " + yy + " " + (x0 + w) + " " + (yy + rad) + "V" + (yy + h) + 'Z"/>';
      if (isCur) svg += '<rect x="' + (x0 - 1.5) + '" y="' + (yy - 1.5) + '" width="' + (w + 3) + '" height="' + (h + 1.5) + '" fill="none" stroke="#e6eef8" stroke-width="1.5" stroke-dasharray="4 3" rx="3"/>';
      svg += '<text x="' + (x0 + w / 2) + '" y="' + (H - m.b + 22) + '" text-anchor="middle" fill="' + (isCur ? "#e6eef8" : "#8fa0b8") + '" font-family="Inter, sans-serif" font-size="16"' + (isCur ? ' font-weight="700"' : "") + ">" + r.lands + "</text>";
      if (isBest) svg += '<text class="barlabel best" x="' + (x0 + w / 2) + '" y="' + (yy - 8) + (rec === br.best ? L('">★ Óptimo</text>') : L('">★ Recomendado</text>'));
      else if (isCur) svg += '<text class="barlabel" x="' + (x0 + w / 2) + '" y="' + (yy - 8) + L('">Actual</text>');
    });
    svg += "</svg>";
    var key = '<div class="ckey"><span><i style="background:' + COL_ADJ + '"></i>' + (rec === br.best ? L("Recomendado (también el mejor de la simulación)") : L("Recomendado")) + "</span>" +
      (rec !== br.best ? '<span><i style="background:' + COL_ORIG + '"></i>' + L("Mejor resultado de la simulación") + "</span>" : "") +
      '<span><i style="background:' + COL_OTHER + '"></i>' + L("Otras cantidades") + "</span>" +
      (rows.some(function (r) { return r.lands === sw.current; }) ? '<span><i class="cur"></i>' + L("Tu mazo hoy") + "</span>" : "") + "</div>";
    box.innerHTML = svg + key;
    box.querySelectorAll(".bar").forEach(function (b) {
      function on(ev) {
        var r = rows[+b.dataset.i];
        showTip("<b>" + r.lands + L(" tierras</b>") +
          L('<div class="row">Presión en mesa<span>') + num(pace(r.r), 2) + "</span></div>" +
          L('<div class="row">Maná a tiempo T4<span>') + pct(r.r.on_curve_by_turn[3], 1) + "</span></div>" +
          L('<div class="row">Comandante a tiempo<span>') + pct(r.r.cmdr_on_time, 1) + "</span></div>" +
          L('<div class="row">Sin hechizos T1–4<span>') + pct(r.r.no_spell_t1_t4, 1) + "</span></div>" +
          L('<div class="row">Mano vacía T8<span>') + pct(r.r.empty_t8, 1) + "</span></div>", ev.clientX, ev.clientY);
      }
      b.addEventListener("pointermove", on); b.addEventListener("pointerdown", on); b.addEventListener("pointerleave", hideTip);
    });
    table($("tableSweep"), [L("Tierras"), L("Presión"), L("Maná T4"), L("Comandante"), L("Sin hechizos T1–4"), L("Mano vacía T8")],
      rows.map(function (r) { return [r.lands + (r.lands === br.best ? " ★" : ""), num(pace(r.r), 2), pct(r.r.on_curve_by_turn[3], 1), pct(r.r.cmdr_on_time, 1), pct(r.r.no_spell_t1_t4, 1), pct(r.r.empty_t8, 1)]; }));
  }

  // ================================================================ tips
  var LEVEL = {
    good: { tone: "#59d6a0", tag: L("Bien") },
    warn: { tone: "#f2b84b", tag: L("Ojo") },
    bad: { tone: "#ff6b7a", tag: L("Clave") },
    info: { tone: "#6fd8ff", tag: L("Dato") }
  };
  function renderTips() {
    var R = state.results; if (!R) return;
    var a = R.adj, o = R.orig, adj = state.cur.adj, s = base(), tips = [];
    function add(level, ic, title, text) { tips.push({ level: level, ic: ic, title: title, text: text }); }
    var avg = num(s.avg, 2);

    var an = advice();
    // --- lands, judged with this deck's own curve and how hungry it is
    if (state.sweep && state.sweep.rows.length) {
      var br = bestRange(state.sweep.rows);
      var cur = state.sweep.rows.find(function (r) { return r.lands === adj.lands; });
      var best = state.sweep.rows.find(function (r) { return r.lands === br.best; });
      var gain = cur && best ? (pace(best.r) - pace(cur.r)) / pace(cur.r) * 100 : 0;
      var range = br.lo === br.hi ? br.lo + L(" tierras") : L("entre ") + br.lo + L(" y ") + br.hi + L(" tierras");
      var rec = landRec(an) || br.best, recRow = state.sweep.rows.find(function (r) { return r.lands === rec; }) || best;
      var gainR = cur && recRow ? (pace(recRow.r) - pace(cur.r)) / pace(cur.r) * 100 : 0;
      var recWhy = rec !== br.best ? (br.lo === br.hi ? L(" (la simulación rinde mejor con ") + br.best : L(" (la simulación rinde parejo ") + range) + L(", y sumo margen por la necesidad de maná de tu mazo)") : "";
      if (adj.lands < rec - 1) add("bad", "land", L("Te faltan tierras"),
        L("Te recomiendo <b>") + rec + L(" tierras</b>") + recWhy + L(". Hoy tienes ") + adj.lands + L(". Con ") + rec + L(" tendrías maná a tiempo en el turno 4 el <b>") + pct(recRow.r.on_curve_by_turn[3]) + L("</b> de las veces") + (gainR > 0.2 ? L(" y un <b>") + num(gainR, 1) + L("%</b> más de presión en mesa") : "") + ".");
      else if (adj.lands > Math.max(rec + 1, br.hi)) add("warn", "land", L("Te sobran tierras"),
        L("Te recomiendo <b>") + rec + L(" tierras</b>") + recWhy + L(". Hoy tienes ") + adj.lands + L(": cambia ") + (adj.lands - rec) + " " + plural(adj.lands - rec, L("tierra"), L("tierras")) + L(" por hechizos."));
      else add("good", "land", L("Cantidad de tierras justa"),
        L("Con ") + adj.lands + L(" tierras estás en lo recomendado (") + rec + recWhy + L("). Una tierra más o menos casi no cambia el resultado."));
    }

    renderManaBase(a, s, adj, an);

    // --- mana on curve
    var t4 = a.on_curve_by_turn[3];
    if (t4 < 0.8) add("bad", "alert", L("Maná inestable"), L("Solo el <b>") + pct(t4) + L("</b> de las partidas tiene 4 de maná en el turno 4. Más tierras o ramp barato (rocas de 2, Rampant Growth) lo suben rápido."));
    else if (t4 < 0.9) add("warn", "alert", L("Maná algo justo"), L("Tienes 4 de maná en el turno 4 el <b>") + pct(t4) + L("</b> de las veces. Los mazos afinados suelen pasar el 90%."));
    else add("good", "check", L("Buena base de maná"), L("Llegas a 4 de maná en el turno 4 el <b>") + pct(t4) + L("</b> de las veces."));

    // --- the curve itself
    var cheap = s.cheap || 0, topEnd = s.top || 0, dead6 = a.dead_t6 || 0, slow = a.no_spell_t1_t4;
    if (slow > 0.25) add("warn", "spell", L("Arranque lento"),
      L("En el <b>") + pct(slow) + L("</b> de las partidas no lanzas ningún hechizo (sin contar ramp ni robo) en los turnos 1 a 4. Tienes ") + cheap + L(" cartas de coste 2 o menos: subir a 15 o más, o bajar el coste promedio (") + avg + L("), te da jugadas tempranas."));
    if (topEnd >= 10 || dead6 >= 1.2) add(dead6 >= 1.2 ? "warn" : "info", "crown", L("Curva pesada"),
      L("Tienes <b>") + topEnd + L("</b> cartas de coste 6 o más. En el turno 6 tienes en promedio <b>") + num(dead6, 1) + "</b> " + plural(Math.round(dead6), L("carta"), L("cartas")) + L(" en la mano que todavía no puedes pagar. Más ramp o cortar algo del tope de la curva lo alivia."));
    if (slow <= 0.25 && topEnd < 10 && dead6 < 1.2) add("good", "chart", L("Curva equilibrada"),
      L("Coste promedio ") + avg + ", " + cheap + L(" cartas de coste 2 o menos y ") + topEnd + L(" de 6 o más. Casi siempre tienes algo que jugar temprano y pocas cartas atascadas en la mano."));
    if (s.avg >= 3.6 && adj.lands < 37 && adj.ramp < 12) add("info", "spell", L("Curva alta, pocas fuentes"),
      L("Con un coste promedio de <b>") + avg + L("</b>, 37 o más tierras o 12 o más piezas de ramp suelen rendir mejor. Mira el gráfico de tierras para tu caso exacto."));

    // --- ramp, judged against what the deck's plan needs
    if (an) smartTips(an, adj, a, add);
    else {
      if (adj.ramp < 8) add("warn", "ramp", L("Poco ramp"), L("Tienes ") + adj.ramp + L(" cartas de ramp. La mayoría de los mazos de Commander juega entre 10 y 12. Sube el control de Ramp para ver cuánto adelanta a tu comandante."));
      if (adj.cmd >= 5 && adj.ramp < 10) add("info", "crown", L("Comandante caro"), L("Tu comandante cuesta ") + adj.cmd + L(" y baja en promedio el turno <b>") + num(a.cmdr_turn, 1) + L("</b>. Con un comandante de ") + adj.cmd + L(" o más, 10 o más piezas de ramp suelen valer la pena."));
    }

    // --- card draw and wheels
    var wheels = (R.opts.drawMix && R.opts.drawMix.wheel) || 0;
    if (wheels && R.noWheel) {
      var nw = R.noWheel, dp = (pace(a) - pace(nw)) / pace(nw) * 100;
      add(dp >= 0 ? "good" : "info", "wheel", L("Tus wheels"),
        L("Tienes <b>") + wheels + "</b> " + plural(wheels, "wheel", "wheels") + L(". El oráculo lanza en promedio <b>") + num(a.wheels, 2) + L("</b> por partida, y tu mano vacía al final del turno 8 baja de ") + pct(nw.empty_t8) + " a <b>" + pct(a.empty_t8) + L("</b>. Comparado con jugarlos como hechizos normales, tu presión en mesa ") + (dp >= 0 ? L("sube") : L("baja")) + L(" un <b>") + num(Math.abs(dp), 1) + "%</b>." +
        (a.wheels < 0.3 ? L(" Se lanzan poco porque tu mano rara vez se vacía: rinden más en mazos que juegan rápido sus cartas.") : ""));
    }
    if (adj.draw < 8) add("warn", "draw", L("Poco robo de cartas"), L("Tienes ") + adj.draw + L(" fuentes de robo y te quedas con la mano vacía al final del turno 8 el <b>") + pct(a.empty_t8) + L("</b> de las veces. Lo recomendado son 10 a 12 cartas que roben más de una.") + (wheels ? "" : L(" Un wheel (Wheel of Fortune, Windfall) también recarga la mano de golpe.")));
    else if (a.empty_t8 > 0.3) add("warn", "hand", L("Te quedas sin cartas"), L("Al final del turno 8 tienes la mano vacía el <b>") + pct(a.empty_t8) + L("</b> de las veces. Más robo") + (wheels ? L(", otro wheel") : L(", un wheel")) + L(" o una curva más baja ayudan."));

    // --- tapped lands, colors, mulligans
    if (R.noTapped && adj.tapped >= 3) {
      var nt = R.noTapped, d3 = nt.on_curve_by_turn[2] - a.on_curve_by_turn[2];
      add(adj.tapped >= 8 ? "warn" : "info", "tapped", L("Tierras que entran giradas"),
        L("Tus <b>") + adj.tapped + L("</b> tierras giradas te cuestan <b>") + num(d3 * 100, 1) + L(" puntos</b> de maná a tiempo en el turno 3, comparado con que todas entraran listas."));
    }
    if (state.cur.colors && a.colors) {
      var c4 = a.colors_by_t4;
      if (c4 < 0.85) add("warn", "prism", L("Colores"), L("Tienes todos tus colores en el turno 4 solo el <b>") + pct(c4) + L("</b> de las veces. Tienes ") + (s.allColorLands || 0) + L(" tierras que dan todos tus colores: más de esas, o ramp que busque tierras, lo arreglan."));
      else add("good", "prism", L("Colores"), L("Tienes todos tus colores en el turno 4 el <b>") + pct(c4) + L("</b> de las veces."));
    }
    if (a.mull_any > 0.4) add("info", "cycle", L("Muchos mulligans"), L("Haces mulligan en el <b>") + pct(a.mull_any) + L("</b> de las partidas (el primero es gratis). Suele indicar pocas tierras o poco ramp barato."));

    if (R.changed) {
      var dd = (pace(a) - pace(o)) / pace(o) * 100;
      add(dd >= 0 ? "good" : "warn", "sliders", L("Tu ajuste vs tu mazo"),
        L("Con los cambios tu presión en mesa ") + (dd >= 0 ? L("sube") : L("baja")) + L(" un <b>") + num(Math.abs(dd), 1) + L("%</b>, tienes maná a tiempo en el turno 4 el <b>") + pct(a.on_curve_by_turn[3]) + L("</b> de las veces (antes ") + pct(o.on_curve_by_turn[3]) + L(") y tu comandante baja en el turno <b>") + num(a.cmdr_turn, 1) + L("</b> en vez de ") + num(o.cmdr_turn, 1) + ".");
    }
    var order = { bad: 0, warn: 1, info: 2, good: 3 };
    tips.sort(function (x, y) { return order[x.level] - order[y.level]; });
    renderReading(an);
    renderDeckAdvice(an);
    $("tips").innerHTML = tips.map(function (t, i) {
      var LV = LEVEL[t.level];
      return '<li style="--tone:' + LV.tone + ";--d:" + i + '"><span class="tic">' + icon(t.ic) + '</span><div><span class="tt">' + t.title +
        '<span class="tag">' + LV.tag + "</span></span><p>" + t.text + "</p></div></li>";
    }).join("");
    state.tipsMana = tips;
    renderSummary();
  }

  // ================================================================ mana base (EDHcheck-style, with our own simulation)
  var CNAME = { W: L("Blanco"), U: L("Azul"), B: L("Negro"), R: L("Rojo"), G: L("Verde") };
  var CHEX = { W: "#f3ead2", U: "#5ab4f0", B: "#a58bc9", R: "#f0795a", G: "#5fc48a" };
  function bar(v, tone) { return '<i class="bar2"><b style="width:' + Math.max(0, Math.min(100, v * 100)).toFixed(1) + "%" + (tone ? ";background:" + tone : "") + '"></b></i>'; }
  function renderManaBase(a, s, adj, an) {
    var box = $("manaBase"), MCk = window.ManaCheck;
    if (!box) return;
    if (!MCk || state.cur.generic) { $("secManaBase").classList.add("hidden"); state.mb = null; return; }
    $("secManaBase").classList.remove("hidden");
    var m = state.cur.model, ids = s.colors || "", N = s.total || 99;
    var oc = a.on_curve_by_turn || [];
    // "your curve on time": on turn t you have the mana for the cards your
    // deck plays, up to the cost that covers 90% of them (min(t, cap)).
    var costs = m.cards.filter(function (x) { return ["land", "tapland", "fetch"].indexOf(x.kind) < 0; }).map(function (x) { return x.cmc || 0; }).sort(function (p, q) { return p - q; });
    var cap = Math.max(2, Math.min(7, costs.length ? costs[Math.floor(costs.length * 0.9) - 1] || costs[costs.length - 1] : 4));
    var rb = a.reach_by_turn;
    var sup = [];
    for (var t0 = 1; t0 <= 8; t0++) {
      var need = Math.min(t0, cap);
      sup.push(rb && rb[need - 1] ? rb[need - 1][t0 - 1] : oc[t0 - 1]);
    }
    var tip = null;
    for (var t = 1; t <= 8; t++) {
      var ok = true;
      for (var u = t; u <= 8; u++) if (sup[u - 1] < 0.8) { ok = false; break; }
      if (ok) { tip = t; break; }
    }
    var r3 = a.reach3_by_turn || [];
    function firstAt(p) { for (var i = 0; i < r3.length; i++) if (r3[i] >= p) return i + 1; return null; }
    var cc = MCk.colorCheck(m, ids), short = cc.filter(function (x) { return x.card && x.sources < x.need; });
    var missing = short.reduce(function (z, x) { return z + (x.need - x.sources); }, 0);
    var rates = MCk.castRates(m, ids, oc);
    var castAvg = rates.length ? rates.reduce(function (z, x) { return z + x.p; }, 0) / rates.length : 1;
    var simRec = landRec(an), kl = MCk.karstenLands(s.avg || 0, s);
    var landGap = simRec ? Math.abs(adj.lands - simRec) : 0;
    var rampShort = an && an.ramp ? Math.max(0, an.ramp.target - (adj.ramp + Math.round(an.ramp.hiddenN * 0.5))) : 0;
    var g = MCk.grade({ missing: missing, cast: castAvg, tip: tip, landGap: landGap, mull: a.mull_any || 0, rampShort: rampShort });
    state.mb = { grade: g, tip: tip, cast: castAvg, missing: missing };
    var DED = {
      missing: function (d) { return L("faltan ") + d.n + L(" fuentes de color"); },
      cast: function (d) { return L("lanzas a tiempo el ") + pct(d.n, 1) + L(" de tus cartas"); },
      tip: function (d) { return d.n ? L("el maná deja de ser problema recién en el turno ") + d.n : L("el maná nunca llega al 80% a tiempo"); },
      lands: function (d) { return L("estás a ") + d.n + L(" tierras de lo ideal"); },
      mull: function (d) { return L("mulligan en el ") + pct(d.n) + L(" de las partidas"); },
      ramp: function (d) { return L("te faltan ") + d.n + " " + plural(d.n, L("pieza de ramp"), L("piezas de ramp")); }
    };
    var gTone = g.score >= 80 ? "#59d6a0" : g.score >= 62 ? "#6fd8ff" : g.score >= 48 ? "#f2b84b" : "#ff6b7a";
    var html = '<div class="mb-grade" style="--tone:' + gTone + '"><div class="mb-letter">' + g.letter + "</div><div><b>" + L("Nota de tu base de maná: ") + g.score + "/100</b>" +
      (g.ded.filter(function (d) { return d.pts > 0; }).length ? '<div class="chips2">' + g.ded.filter(function (d) { return d.pts > 0; }).map(function (d) { return "<span>" + DED[d.k](d) + " (−" + d.pts + ")</span>"; }).join("") + "</div>" : '<p class="hint">' + L("Sin descuentos: tu maná está muy bien armado.") + "</p>") + "</div></div>";
    // three quick facts
    var ol = a.open_lands || [], avgL = 0, two = 0;
    ol.forEach(function (p, i) { avgL += p * i; if (i >= 2) two += p; });
    html += '<div class="mb-facts">' +
      '<div><span class="k">' + L("Punto de quiebre") + "</span><b>" + (tip ? L("Turno ") + tip : "—") + "</b><span>" + (tip ? L("desde ahí tienes el maná para tu curva en al menos el ") + pct(Math.min.apply(null, sup.slice(tip - 1, 8))) + L(" de las partidas") : L("nunca llegas al 80% de partidas con maná a tiempo")) + "</span></div>" +
      '<div><span class="k">' + L("Llegas a 3 de maná") + "</span><b>" + ["0.5", "0.8", "0.95"].map(function (p) { var f = firstAt(+p); return f ? "T" + f : "—"; }).join(" · ") + "</b><span>" + L("en el 50%, 80% y 95% de las partidas") + "</span></div>" +
      '<div><span class="k">' + L("Mano inicial") + "</span><b>" + num(avgL, 2) + L(" tierras") + "</b><span>" + pct(two) + L(" de las manos con 2 o más · mulligan en el ") + pct(a.mull_any || 0) + "</span></div></div>";
    // on-curve by turn + opening hand histogram
    html += '<div class="mb-two"><div><p class="sub">' + L("Maná para tu curva, turno a turno") + "</p>" + '<p class="hint">' + L("Tener el maná que piden tus cartas (hasta coste ") + cap + L(") en cada turno.") + "</p>" + sup.map(function (p, i) {
      return '<div class="row2' + (tip && i + 1 >= tip ? " ok" : "") + '"><span>T' + (i + 1) + "</span>" + bar(p, p >= 0.8 ? "" : "#f2b84b") + "<b>" + pct(p) + "</b></div>";
    }).join("") + '</div><div><p class="sub">' + L("Tierras en tu mano inicial (después del mulligan)") + '</p><div class="hist">' + ol.map(function (p, i) {
      var mx = Math.max.apply(null, ol) || 1;
      return '<div><b>' + pct(p) + '</b><i style="height:' + Math.max(2, p / mx * 90).toFixed(0) + 'px"></i><span>' + (i === 7 ? "7+" : i) + "</span></div>";
    }).join("") + "</div></div></div>";
    // colours: demand vs supply, then the hardest card per colour
    if (ids.length >= 2) {
      var idn = MCk.identity(m, ids);
      var idMax = Math.max.apply(null, idn.map(function (x) { return Math.max(x.demand, x.supply); }).concat([0.01]));
      html += '<p class="sub">' + L("Colores: lo que piden tus cartas y lo que dan tus tierras") + '</p><div class="ident">' + idn.map(function (x) {
        var off = x.demand - x.supply;
        return '<div class="idc" style="--c:' + CHEX[x.color] + '"><span class="pip">' + x.color + "</span><b>" + CNAME[x.color] + "</b>" +
          '<div class="row2"><span>' + L("Piden") + "</span>" + bar(x.demand / idMax, "#8fa0b8") + "<b>" + pct(x.demand) + "</b></div>" +
          '<div class="row2"><span>' + L("Dan") + "</span>" + bar(x.supply / idMax, CHEX[x.color]) + "<b>" + pct(x.supply) + "</b></div>" +
          '<span class="hint">' + x.pips + L(" símbolos · ") + x.lands + L(" tierras") + (off > 0.08 ? L(" · te faltan tierras de este color") : "") + "</span></div>";
      }).join("") + "</div>";
      var lines = cc.map(function (x) {
        if (!x.card) return "<li><b>" + CNAME[x.color] + "</b>: " + x.sources + L(" fuentes. Ninguna carta lo pide con urgencia.") + "</li>";
        var pipTxt = new Array(x.pips + 1).join(x.color);
        return "<li" + (x.sources < x.need ? ' class="bad"' : "") + "><b>" + CNAME[x.color] + "</b>: " + x.sources + L(" fuentes. Tu carta más exigente es ") + esc(x.card) + " (" + pipTxt + L(", la quieres en el turno ") + x.turn +
          L("): para lanzarla a tiempo el 90% de las veces necesitas <b>") + x.need + L("</b> fuentes. Hoy la lanzas a tiempo el <b>") + pct(x.p) + "</b>.</li>";
      }).join("");
      html += '<p class="sub">' + L("Fuentes de color (método de Karsten)") + '</p><ul class="cats">' + lines + "</ul>" +
        (short.length ? '<span class="landup" data-def="' + short.map(function (x) { return x.color; }).join("") + '" data-spare="' +
          cc.filter(function (x) { return x.sources - x.need >= 2; }).map(function (x) { return x.color; }).join("") + '"></span>' : "");
    }
    // cast rates, worst first
    html += '<p class="sub">' + L("Probabilidad de lanzar cada carta a tiempo · promedio ") + pct(castAvg, 1) + "</p>" +
      '<p class="hint">' + L("Tener el maná y los colores en el turno de su coste (los hechizos X, dos turnos después con 2 para X). Primero las peores.") + "</p>";
    function rateRow(x) { return '<div class="row2 rate"><span>' + esc(x.name) + "</span><em>T" + x.turn + "</em>" + bar(x.p, x.p >= 0.8 ? "" : x.p >= 0.5 ? "#f2b84b" : "#ff6b7a") + "<b>" + pct(x.p, 1) + "</b></div>"; }
    html += rates.slice(0, 10).map(rateRow).join("") +
      (rates.length > 10 ? '<details class="grp"><summary><b>' + L("Ver todas") + "</b><span>" + rates.length + "</span></summary>" + rates.slice(10).map(rateRow).join("") + "</details>" : "");
    // Karsten as a second opinion
    var ktxt = L("La fórmula de Frank Karsten para mazos de 99 cartas (la que usa EDHcheck) pide <b>") + kl + L("</b> tierras para tu coste promedio (") + num(s.avg || 0, 2) + L(") y tu ramp.");
    if (simRec) ktxt += Math.abs(kl - simRec) <= 1 ? L(" Nuestra simulación pide <b>") + simRec + L("</b>: las dos coinciden.")
      : L(" Nuestra simulación pide <b>") + simRec + L("</b>. Quédate con la simulación: juega tu mazo completo (tu robo, tus wheels y tu comandante), mientras que la fórmula es un promedio general.");
    html += '<p class="sub">' + L("Segunda opinión: fórmula de Karsten") + "</p><p>" + ktxt + "</p>";
    // ramp package
    var RK = { sol: L("Maná rápido"), rock: L("Rocas"), dork: L("Criaturas de maná"), growth: L("Buscan tierras"), cultivate: L("Buscan tierras") };
    var pk = {};
    m.cards.forEach(function (x) {
      var k = RK[x.kind] || ((x.tags || []).indexOf("treasure") >= 0 ? L("Tesoros") : (x.tags || []).indexOf("ritual") >= 0 ? L("Rituales") : (x.tags || []).indexOf("reducer") >= 0 && !/Instant|Sorcery/.test(x.type || "") ? L("Reducen costes") : (x.tags || []).indexOf("doubler") >= 0 ? L("Duplican maná") : null);
      if (k) (pk[k] = pk[k] || []).push(x.name);
    });
    var pkeys = Object.keys(pk);
    html += '<p class="sub">' + L("Tu paquete de ramp") + "</p>" + (pkeys.length ? '<ul class="cats">' + pkeys.map(function (k) { return "<li><b>" + k + " · " + pk[k].length + "</b> " + pk[k].map(esc).join(", ") + "</li>"; }).join("") + "</ul>" : '<p class="hint">' + L("No encontré ramp.") + "</p>");
    box.innerHTML = html;
    fillLandUp();
  }

  // ================================================================ power and bracket panel
  function renderPower(rep, extraTips) {
    var box = $("power"); if (!box) return;
    if (!rep) { box.innerHTML = '<p class="hint">' + L("Leyendo tu mazo…") + "</p>"; return; }
    var bTone = { 1: "#59d6a0", 2: "#6fd8ff", 3: "#b58bff", 4: "#f2b84b", 5: "#ff6b7a" };
    var sel = state.brSel || rep.bracket;
    var ex = rep.explorer.filter(function (e) { return e.b === sel; })[0];
    var html = '<div class="pw-head"><div class="pw-num" style="--tone:' + bTone[rep.bracket] + '"><span class="k">' + L("Poder") + "</span><b>" + num(rep.power, 1) + "</b><span>" + rep.label + "</span></div>" +
      '<div class="pw-br"><span class="k">' + L("Bracket · toca uno para ver cómo llegar") + '</span><div class="brbar">' + rep.explorer.map(function (e) {
        return '<button type="button" data-b="' + e.b + '" class="' + (e.here ? "here " : "") + (e.b === sel ? "sel" : "") + '" style="--tone:' + bTone[e.b] + '"><b>' + e.b + "</b><span>" + e.name + "</span>" + (e.here ? "<em>" + L("Actual") + "</em>" : "") + "</button>";
      }).join("") + '</div><p class="brx">' + (ex ? "<b>" + L("Bracket ") + ex.b + " · " + ex.name + ":</b> " + ex.text : "") + "</p></div></div>";
    html += '<p class="verdict">' + rep.verdict + "</p>";
    html += '<p class="sub">' + L("Combos en tu lista") + "</p>" + rep.combos;
    if (rep.near) html += '<p class="sub">' + L("Te falta una sola carta para estos combos") + "</p>" + rep.near;
    (extraTips || []).forEach(function (t) { html += '<p class="sub">' + esc(t.title) + "</p><p>" + t.text + "</p>"; });
    html += '<p class="sub">' + L("Las listas detrás de los números") + "</p>" + rep.lists;
    html += '<div class="pw-two"><div><p class="sub">' + L("Perfil del mazo") + "</p>" + rep.profile.map(function (p) {
      return '<div class="row2" title="' + esc(p.hint) + '"><span>' + p.label + "</span>" + bar(p.v / 10) + "<b>" + num(p.v, 1) + "</b></div>";
    }).join("") + '<p class="hint">' + rep.interaction.n + L(" cartas de interacción (") + rep.interaction.removal + L(" remociones · ") + rep.interaction.counters + L(" contrahechizos · ") + rep.interaction.wipes + L(" barridos): ") +
      pct(rep.interaction.pct, 1) + L(" de tus cartas que no son tierra, ") + pct(rep.interaction.inst) + L(" a velocidad de instantáneo.") + "</p></div>" +
      '<div><p class="sub">' + L("Poder ") + num(rep.power, 1) + L("/10, por partes") + "</p>" + rep.parts.map(function (p) {
        return '<div class="row2"><span>' + p.label + ' <em>' + p.w + "%</em></span>" + bar(p.v / 10) + "<b>" + num(p.v, 1) + "</b></div>";
      }).join("") + "</div></div>";
    html += '<p class="sub">' + L("Lo que sube tu poder") + "</p><p>" + (rep.up.length ? rep.up.slice(0, 14).map(esc).join(", ") + (rep.up.length > 14 ? "…" : "") : L("nada en especial: sin Game Changers, tutores ni combos.")) + "</p>";
    if (rep.down.length) html += '<p class="sub">' + L("Lo que lo frena") + "</p><p>" + L("cartas de coste 6 o más: ") + rep.down.map(esc).join(", ") + "</p>";
    if (rep.salt != null) html += '<p class="sub">' + L("Sal: ") + num(rep.salt, 1) + "/10</p><p>" + (rep.salty.length ? rep.salty.slice(0, 10).map(function (x) { return esc(x.name) + " (" + num(x.salt, 1) + ")"; }).join(", ") : L("Ninguna carta de la lista de sal.")) + '</p><p class="hint">' + L("Según la lista de EDHREC de las cartas que más molestan a la mesa.") + "</p>";
    html += '<button class="btn ghost edhc" type="button"><svg class="ic"><use href="#i-link"/></svg>' + L("Comparar en EDHcheck") + "</button>" +
      '<p class="hint edhc-note hidden">' + L("Copié tu lista. En EDHcheck, pégala en el cuadro y toca Analyze Deck.") + "</p>";
    box.innerHTML = html;
    box.querySelectorAll(".brbar button").forEach(function (b) {
      b.addEventListener("click", function () { state.brSel = +b.dataset.b; renderPower(rep, extraTips); });
    });
    var eb = box.querySelector(".edhc");
    if (eb) eb.addEventListener("click", function () {
      var mm = state.cur.model;
      var txt = (mm.commanderCards || []).map(function (c) { return "1 " + c.name; }).concat([""], mm.cards.map(function (x) { return (x.qty || 1) + " " + x.name; })).join("\n");
      window.open("https://edhcheck.com/", "_blank", "noopener");
      var note = eb.nextElementSibling;
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { if (note) note.classList.remove("hidden"); }, function () { /* no clipboard */ });
    });
  }

  // ================================================================ summary at the top
  function firstSentence(h) {
    var t = String(h).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    var i = t.search(/\.\s/);
    return i > 0 ? t.slice(0, i + 1) : t;
  }
  function renderSummary() {
    var box = $("summary"); if (!box || !state.cur) return;
    if (state.cur.generic) { $("secSummary").classList.add("hidden"); return; }
    $("secSummary").classList.remove("hidden");
    var rep = state.report, mb = state.mb, s = base();
    var bTone = { 1: "#59d6a0", 2: "#6fd8ff", 3: "#b58bff", 4: "#f2b84b", 5: "#ff6b7a" };
    var html = "";
    if (rep) {
      var nm = state.cur.model.commanderCards.length ? state.cur.model.commanderCards.map(function (c) { return c.name.split(",")[0]; }).join(" + ") : state.cur.model.name;
      var wt = rep.winTitles || [];
      var head = "<b>" + esc(nm) + "</b>" + L(" es un ") + rep.label.toLowerCase() + L(" de bracket ") + rep.bracket + " (" + rep.name + ")" +
        (wt.length ? L(" que gana con ") + wt.slice(0, 2).join(L(" y ")) : "") + ".";
      if (mb) head += L(" Su base de maná saca ") + "<b>" + mb.grade.letter + "</b>" + (mb.grade.score >= 80 ? L(": está muy bien.") : mb.grade.score >= 62 ? L(": está bien, con detalles por pulir.") : L(": es lo primero que conviene arreglar."));
      html += '<p class="sum-head">' + head + "</p>";
    }
    html += '<div class="sum-top">';
    html += rep ? '<div class="sum-pw" style="--tone:' + bTone[rep.bracket] + '"><span class="k">' + L("Poder") + "</span><b>" + num(rep.power, 1) + "</b><span>" + rep.label + "</span></div>" +
      '<div class="sum-br"><span class="k">' + L("Bracket") + '</span><div class="brbar mini">' + [1, 2, 3, 4, 5].map(function (b) {
        return '<i class="' + (b === rep.bracket ? "here" : "") + '" style="--tone:' + bTone[b] + '">' + b + "</i>";
      }).join("") + "</div><b>" + rep.bracket + " · " + rep.name + "</b></div>"
      : '<div class="sum-pw"><span class="k">' + L("Poder") + "</span><b>…</b><span>" + L("calculando") + "</span></div>";
    html += mb ? '<div class="sum-mb"><span class="k">' + L("Base de maná") + "</span><b>" + mb.grade.letter + "</b><span>" + mb.grade.score + "/100</span></div>"
      : '<div class="sum-mb"><span class="k">' + L("Base de maná") + "</span><b>…</b><span>" + L("simulando") + "</span></div>";
    html += '<div class="sum-mb"><span class="k">' + L("Precio") + "</span><b>" + (rep && rep.price ? "US$" + Math.round(rep.price) : "—") + "</b><span>" + (s.total + state.cur.model.commanderCards.length) + L(" cartas") + "</span></div></div>";
    if (rep) {
      var it = rep.interaction;
      var tiles = [[L("Coste promedio"), num(rep.avgMv, 2)], [L("Tutores"), rep.tutors], ["Ramp", pct(rep.rampPct)], [L("Robo"), pct(rep.drawPct)], [L("Interacción"), pct(it.pct)], [L("Combos que ganan"), rep.combosN == null ? "…" : rep.combosN], ["Game Changers", rep.gcN]];
      if (rep.salt != null) tiles.push([L("Sal"), num(rep.salt, 1)]);
      html += '<div class="sum-tiles">' + tiles.map(function (t) { return "<div><b>" + t[1] + "</b><span>" + t[0] + "</span></div>"; }).join("") + "</div>";
      html += '<div class="sum-meters">' + [[L("Velocidad"), rep.speed], [L("Consistencia"), rep.consistency]].concat(rep.salt != null ? [[L("Sal"), rep.salt]] : []).map(function (x) {
        return '<div class="row2"><span>' + x[0] + "</span>" + bar(x[1] / 10) + "<b>" + num(x[1], 1) + "</b></div>";
      }).join("") + "</div>";
      var lg = rep.legal, warns = [];
      if (lg.banned.length) warns.push(L("Cartas prohibidas o no legales en Commander: ") + lg.banned.map(esc).join(", "));
      if (lg.offId.length) warns.push(L("Cartas fuera de los colores de tu comandante: ") + lg.offId.map(esc).join(", "));
      var nf = (state.cur.model.notFound || []).length;
      if (lg.size !== 100) warns.push(L("Tu lista tiene ") + lg.size + L(" cartas (Commander pide 100 contando al comandante).") + (nf && lg.size + nf === 100 ? L(" Falta porque no encontré en Scryfall: ") + state.cur.model.notFound.map(esc).join(", ") + "." : ""));
      html += warns.length ? '<div class="sum-warn">' + warns.map(function (w) { return "<p>⚠ " + w + "</p>"; }).join("") + "</div>"
        : '<p class="sum-ok">✓ ' + L("Mazo legal en Commander: 100 cartas, sin prohibidas y todo en los colores de tu comandante.") + "</p>";
    }
    // the most important things to fix, from both oracles (problems, not suggestion lists)
    var all = (state.tipsMana || []).concat(state.tipsDeck || []).filter(function (t) { return !t.swaps && !t.pin; });
    var fix = all.filter(function (t) { return t.level === "bad"; }).concat(all.filter(function (t) { return t.level === "warn"; })).slice(0, 3);
    if (fix.length) html += '<p class="sub">' + L("Lo primero que mejoraría") + '</p><ol class="sum-fix">' + fix.map(function (t) {
      return '<li style="--tone:' + LEVEL[t.level].tone + '"><b>' + esc(t.title) + "</b><span>" + firstSentence(t.text) + "</span></li>";
    }).join("") + "</ol>";
    box.innerHTML = html;
  }

  // ---- dual lands that fix the colours that are short, by budget (Scryfall search)
  var luMem = {};
  function fillLandUp() {
    var box = document.querySelector("#manaBase .landup");
    if (!box || !state.cur) return;
    if (!ck) { ckGet(fillLandUp); if (ckBusy) return; }
    var m = state.cur.model, ids = base().colors || "", def = box.dataset.def, spare = box.dataset.spare;
    var key = ids + "|" + def + "|" + m.cards.length;
    function draw(list) {
      if (!list || !list.length) { box.innerHTML = ""; return; }
      var have = {};
      m.cards.forEach(function (x) { have[x.name] = 1; });
      var cand = list.filter(function (c) { return !have[c.name]; }).map(function (c) {
        var prod = (c.produced_mana || []).filter(function (x) { return ids.indexOf(x) >= 0; });
        var any = /any color/i.test(c.oracle_text || "");
        var hit = def.split("").filter(function (x) { return any || prod.indexOf(x) >= 0; }).length;
        return { c: c, hit: hit, ok: any || prod.length >= 2, usd: ckPrice(c.name) != null ? ckPrice(c.name) : parseFloat((c.prices || {}).usd || "999") };
      }).filter(function (x) { return x.ok && x.hit; });
      var tiers = [[0, 5, L("Menos de US$5")], [5, 20, L("Entre US$5 y US$20")], [20, 40, L("Entre US$20 y US$40")]];
      var BASIC = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" };
      var cutTxt = spare ? L(" Para hacerles espacio, corta básicas de los colores que te sobran: ") + spare.split("").map(function (x) { return BASIC[x]; }).join(", ") + "." : "";
      var html = '<span class="sub">' + L("Tierras que arreglan tus colores, por presupuesto:") + "</span>";
      tiers.forEach(function (t) {
        var row = cand.filter(function (x) { return x.usd >= t[0] && x.usd < t[1]; }).sort(function (a, b) { return b.hit - a.hit; }).slice(0, 3);
        if (row.length) html += '<span class="lu"><i>' + t[2] + "</i> " + row.map(function (x) {
          return '<a href="' + esc(x.c.scryfall_uri || "#") + '" target="_blank" rel="noopener">' + esc(x.c.name) + "</a> (US$" + x.usd.toFixed(2).replace(".", L.dec) + ")";
        }).join(", ") + "</span>";
      });
      box.innerHTML = html + (cutTxt ? '<span class="lu">' + cutTxt + "</span>" : "");
    }
    if (luMem[key]) return draw(luMem[key]);
    box.innerHTML = '<span class="sub">' + L("Buscando tierras que arreglen tus colores…") + "</span>";
    var q = "t:land -t:basic f:commander usd<60 id<=" + ids + " (" + def.split("").map(function (x) { return "produces:" + x; }).join(" or ") + ")";
    fetch("https://api.scryfall.com/cards/search?order=edhrec&q=" + encodeURIComponent(q), { headers: { Accept: "application/json" } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { luMem[key] = d.data || []; }, function () { luMem[key] = []; })
      .then(function () { var b2 = document.querySelector("#manaBase .landup"); if (b2 && b2 === box) draw(luMem[key]); });
  }


  // ================================================================ deck reading (advisor)
  function advice() {
    if (!A || !state.cur || state.cur.generic) return null;
    var m = state.cur.model;
    if (!m.cards.length || !m.cards.every(function (x) { return x.tv === D.TAG_VERSION; })) return null;
    return A.analyze(m, base(), D);
  }
  function landRec(an) {
    if (!state.sweep || !state.sweep.rows.length) return null;
    var br = bestRange(state.sweep.rows);
    var r = !an ? br.best : an.level === "high" || an.level === "max" ? br.hi : br.best;
    // The build guide rarely goes under 35 lands: missed land drops lose games.
    var floor = !an ? 35 : { low: 35, mid: 36, high: 37, max: 38 }[an.level];
    return Math.max(floor, Math.min(42, r));
  }
  function rampRec(an) { return Math.max(0, an.ramp.target - Math.round(an.ramp.hiddenN * 0.5)); }
  var THEME_RAMP = {
    landfall: L("Para landfall, el mejor ramp pone tierras en juego o te deja jugar tierras extra: cada una dispara tus efectos."),
    spells: L("En un mazo de hechizos rinden los reductores de coste y el ramp barato que también es instantáneo o conjuro."),
    artifacts: L("Las rocas de maná también cuentan como artefactos para tu tema."),
    enchant: L("Las auras de tierra (Wild Growth, Utopia Sprawl) dan maná y cuentan como encantamientos."),
    voltron: L("Busca ramp de coste 1 y 2 para bajar a tu comandante en el turno 3 y tener maná para equiparlo."),
    tokens: L("Los tesoros son fichas: dan maná y alimentan tu plan."),
    dice: L("Los tesoros dan maná y además suman dados extra a tu comandante."),
    sacrifice: L("El ramp que se sacrifica (Sakura-Tribe Elder, tesoros) también alimenta tus efectos de sacrificio."),
    blink: L("Las criaturas que buscan tierras al entrar (Wood Elves, Solemn Simulacrum) se repiten con cada parpadeo."),
    bigmana: L("Tu mazo quiere mucho maná: combina ramp barato al inicio con piezas que dupliquen maná para cerrar."),
    gotall: L("Ramp barato para activar tu motor en el turno 3 o 4 y guardar maná para proteger tu amenaza."),
    tribal: L("Los reductores tribales (Herald's Horn, Urza's Incubator) bajan el coste de todo tu mazo.")
  };
  function smartTips(an, adj, a, add) {
    var hiddenEff = Math.round(an.ramp.hiddenN * 0.5);
    var eff = adj.ramp + hiddenEff, T = an.ramp.target;
    var planBit = an.themes.length ? L("Tu plan (") + an.themeNames.join(" + ") + ")" : L("Tu mazo");
    var hid = an.ramp.hidden.length ? L(" Además cuento <b>") + an.ramp.hiddenN + "</b> " + plural(an.ramp.hiddenN, L("carta"), L("cartas")) + L(" que también dan maná (") + an.ramp.hidden.slice(0, 3).join(", ") + (an.ramp.hiddenN > 3 ? "…" : "") + L("), que valen como media pieza cada una.") : "";
    var base = planBit + L(", con coste promedio <b>") + num(base0().avg, 2) + L("</b> y necesidad de maná <b>") + an.levelName.toLowerCase() + L("</b>, pide unas <b>") + T + L("</b> piezas de ramp. Tienes <b>") + adj.ramp + "</b>." + hid;
    if (eff < T - 2) add("bad", "ramp", L("Te falta ramp para tu plan"), base + L(" Sube el control de Ramp a ") + rampRec(an) + L(" o prueba la recomendación de arriba."));
    else if (eff < T) add("warn", "ramp", L("Ramp algo justo"), base + L(" Una o dos piezas más te acercan a lo ideal."));
    else if (eff > T + 3 && an.level === "low") add("info", "ramp", L("Ramp de sobra"), base + L(" Tu mazo es barato y casi no gasta maná extra: podrías cambiar ") + (eff - T - 1) + L(" piezas de ramp por robo o interacción."));
    else add("good", "ramp", L("Ramp a la medida de tu plan"), base);
    if (adj.cmd >= 5 && eff < T) add("info", "crown", L("Comandante caro"), L("Tu comandante cuesta ") + adj.cmd + L(" y baja en promedio el turno <b>") + num(a.cmdr_turn, 1) + L("</b>. Cada pieza de ramp de coste 1 o 2 lo adelanta."));
    if (an.keyMana.length && (an.level === "high" || an.level === "max"))
      add("info", "flame", L("Cartas que piden maná"),
        L("Estas cartas rinden más mientras más maná tengas: <b>") + an.keyMana.map(esc).join(", ") + "</b>. " +
        (an.cmdSink ? L("Tu comandante gasta maná cada turno, así que el maná sobrante nunca se pierde. ") : "") +
        L("Por eso conviene ir al extremo alto de tierras y ramp."));
  }
  function base0() { return base(); }
  function renderReading(an) {
    var box = $("reading");
    if (!box) return;
    if (!an) {
      var needs = state.cur && !state.cur.generic && state.cur.model.cards.length;
      box.innerHTML = needs ? L('<p class="hint">Estoy leyendo las cartas de tu mazo para el análisis completo…</p>') : "";
      return;
    }
    var adj = state.cur.adj, lr = landRec(an), rr = rampRec(an);
    var chips = (an.themes.length ? an.themeNames : ["Midrange"]).map(function (n) { return '<span class="chip">' + esc(n) + "</span>"; }).join("");
    var tone = { low: "#59d6a0", mid: "#6fd8ff", high: "#f2b84b", max: "#ff6b7a" }[an.level];
    function cell(label, now, rec, ok) {
      return '<div class="tgt' + (ok ? " ok" : "") + '"><span class="tl">' + label + '</span><b>' + now + '</b><span class="tr">ideal ' + rec + "</span></div>";
    }
    var lands = adj.lands, effR = adj.ramp + Math.round(an.ramp.hiddenN * 0.5);
    var html =
      L('<div class="rd-head"><span class="rd-k">Lectura del mazo</span><div class="chips">') + chips + "</div></div>" +
      L('<p class="rd-plan">Tu mazo busca <b>') + esc(an.plan) + "</b>.</p>" +
      '<div class="meter" style="--tone:' + tone + ";--v:" + an.hunger + L('%"><div class="mt"><span>Necesidad de maná</span><b>') + an.levelName + '</b></div><div class="bar"><i></i></div>' +
      (an.why.length ? '<p class="why">' + an.why.map(esc).join(" · ") + "</p>" : "") + "</div>" +
      '<div class="tgts">' +
        cell(L("Tierras"), lands, lr == null ? "…" : lr, lr != null && Math.abs(lands - lr) <= 1) +
        cell("Ramp", adj.ramp + (an.ramp.hiddenN ? '<small>+' + an.ramp.hiddenN + "</small>" : ""), an.ramp.target, effR >= an.ramp.target - 1) +
        cell(L("Robo"), adj.draw, "10-12", adj.draw >= 10) +
        cell(L("Interacción"), an.interaction, "~10", an.interaction >= 8) +
      "</div>" +
      (lr != null && (lr !== adj.lands || rr > adj.ramp) ? '<button class="btn ghost" id="applyRec">' + icon("sparkle") + L("Probar ") + lr + L(" tierras y ") + Math.max(rr, adj.ramp) + L(" de ramp</button>") : "") +
      (an.sugg.length ? L('<div class="sugg"><span class="rd-k">Ramp que encaja con tu mazo</span>') +
        (an.themes[0] && THEME_RAMP[an.themes[0]] ? '<p class="hint">' + THEME_RAMP[an.themes[0]] + "</p>" : "") +
        '<ul>' + an.sugg.map(function (g) {
          return '<li><a href="https://scryfall.com/search?q=' + encodeURIComponent('!"' + g.name + '"') + '" target="_blank" rel="noopener"><b>' + esc(g.name) + '</b><span>MV ' + g.mv + " · " + esc(g.kind) + (g.fit.length ? L(" · encaja con ") + esc(g.fit.join(L(" y "))) : "") + "</span></a></li>";
        }).join("") + "</ul></div>" : "");
    box.innerHTML = html;
    var ap = $("applyRec");
    if (ap) ap.addEventListener("click", function () {
      state.cur.adj.lands = lr;
      state.cur.adj.ramp = Math.max(rr, state.cur.adj.ramp);
      setupSliders(); simulate(); saveSoon();
      var t = $("secAdjust"); if (t) t.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
    });
  }
  // Decks saved before the advisor existed have no tags: read the cards again.
  function ensureTags(deck) {
    if (deck.generic || !A) return;
    var m = deck.model, all = m.cards.concat(m.commanderCards || []);
    if (all.every(function (x) { return x.tv === D.TAG_VERSION; })) return;
    D.lookup(all.map(function (x) { return x.name; })).then(function (r) {
      all.forEach(function (x) {
        var c = r.cards[x.name]; if (!c) return;
        var e = D.cardEntry(c, x.qty);
        ["tags", "sub", "gc", "tv", "legend", "pow", "rank", "cost", "usd", "inst", "produced", "legal"].forEach(function (k) { x[k] = e[k]; });
        if (e.text) x.text = e.text;
      });
      saveSoon();
      if (state.cur === deck && state.results) renderTips();
    }, function () { /* offline: keep the basic tips */ });
  }


  // ================================================================ deck advice (EDHREC + build guide)
  var EDH_TTL = 7 * 24 * 3600 * 1000, edhMem = {}, edhBusy = {};
  // ---- combos in the deck, from Commander Spellbook (free public data).
  // Asked straight from the browser; if that is refused, through the proxy.
  var cbMem = {}, cbBusy = {}, CB_TTL = 7 * 24 * 3600 * 1000;
  function cbKey(m) {
    var names = m.cards.map(function (x) { return x.name; }).concat((m.commanderCards || []).map(function (c) { return "*" + c.name; })).sort().join("|");
    var h = 0; for (var i = 0; i < names.length; i++) h = (h * 31 + names.charCodeAt(i)) | 0;
    return "grimorio.cb4." + (h >>> 0).toString(36) + "." + names.length;
  }
  function cbLoad(m) {
    var k = cbKey(m);
    if (cbMem[k]) return cbMem[k];
    try { var o = JSON.parse(localStorage.getItem(k)); if (o && Date.now() - o.at < CB_TTL) return (cbMem[k] = o); } catch (e) { /* ignore */ }
    return null;
  }
  function cbPending(m) { return !!cbBusy[cbKey(m)]; }
  function slimOne(v, have) {
    var cards = (v.uses || []).map(function (u) { return u.card && u.card.name; }).filter(Boolean);
    var o = { cards: cards, extra: (v.requires || []).length, tag: v.bracketTag || "",
              makes: (v.produces || []).map(function (p) { return p.feature && p.feature.name; }).filter(Boolean).slice(0, 8),
              steps: String(v.description || "").slice(0, 900) };
    if (have) o.miss = cards.filter(function (n) { return !have[n.toLowerCase()] && !have[n.split(" // ")[0].toLowerCase()]; });
    return o;
  }
  // Combos in the list, and combos that miss a single card (like EDHcheck's
  // "pieces needed to assemble them").
  function slimCombos(d, have) {
    var r = (d && d.results) || {};
    var near = (r.almostIncluded || []).map(function (v) { return slimOne(v, have); })
      .filter(function (c) { return c.miss.length === 1; });
    near.sort(function (a, b) { return (/^[RSP]$/.test(b.tag) ? 1 : 0) - (/^[RSP]$/.test(a.tag) ? 1 : 0) || a.cards.length - b.cards.length; });
    return { combos: (r.included || []).map(function (v) { return slimOne(v); }), near: near.slice(0, 30) };
  }
  function cbGet(m, done) {
    var k = cbKey(m);
    if (cbBusy[k]) return;
    cbBusy[k] = true;
    var body = JSON.stringify({
      main: m.cards.map(function (x) { return { card: x.name, quantity: x.qty || 1 }; }),
      commanders: (m.commanderCards || []).map(function (c) { return { card: c.name, quantity: 1 }; })
    });
    function ask(url) {
      return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: body })
        .then(function (r) { if (!r.ok) throw new Error("Spellbook " + r.status); return r.json(); });
    }
    var have = {};
    m.cards.concat(m.commanderCards || []).forEach(function (x) { have[x.name.toLowerCase()] = 1; have[x.name.split(" // ")[0].toLowerCase()] = 1; });
    ask("https://backend.commanderspellbook.com/find-my-combos").then(function (d) { return slimCombos(d, have); }, function () {
      return ask(proxyUrl() + "/spellbook/combos").then(function (d) { return d.combos ? { combos: d.combos, near: d.near || [] } : slimCombos(d, have); });
    }).then(function (r) {
      var o = { at: Date.now(), combos: r.combos, near: r.near };
      cbMem[k] = o;
      try { localStorage.setItem(k, JSON.stringify(o)); } catch (e) { /* full */ }
    }, function () {
      cbMem[k] = { at: Date.now(), failed: true, combos: [], near: [] };
    }).then(function () { cbBusy[k] = false; done(); });
  }

  // ---- EDHREC's salt list (the cards players find most annoying), public JSON.
  var saltMem = null, saltBusy = false;
  function saltLoad() {
    if (saltMem) return saltMem;
    try { var o = JSON.parse(localStorage.getItem("grimorio.salt1")); if (o && Date.now() - o.at < EDH_TTL) return (saltMem = o); } catch (e) { /* ignore */ }
    return null;
  }
  function saltGet(done) {
    if (saltBusy) return;
    saltBusy = true;
    fetch("https://json.edhrec.com/pages/top/salt.json", { headers: { Accept: "application/json" } })
      .then(function (r) { if (!r.ok) throw new Error("EDHREC " + r.status); return r.json(); })
      .then(function (d) {
        var map = {};
        (((d.container || {}).json_dict || {}).cardlists || []).forEach(function (cl) {
          (cl.cardviews || []).forEach(function (c) { if (c.name && c.salt) map[c.name] = Math.round(c.salt * 100) / 100; });
        });
        saltMem = { at: Date.now(), map: map };
        try { localStorage.setItem("grimorio.salt1", JSON.stringify(saltMem)); } catch (e) { /* full */ }
      }, function () { saltMem = { at: Date.now(), map: null, failed: true }; })
      .then(function () { saltBusy = false; done(); });
  }

  function edhKey(m) { return (m.commanderCards || []).map(function (c) { return c.name; }).join("|"); }
  function edhLoad(key) {
    if (edhMem[key]) return edhMem[key];
    try {
      var o = JSON.parse(localStorage.getItem("grimorio.edh4." + key));
      if (o && Date.now() - o.at < EDH_TTL) return (edhMem[key] = o);
    } catch (e) { /* ignore */ }
    return null;
  }
  function edhGet(m, done) {
    var key = edhKey(m);
    if (!key || edhBusy[key]) return;
    edhBusy[key] = true;
    var cn = m.commanderCards.map(function (c) { return c.name; });
    A.fetchEdhrec(cn).then(function (edh) {
      // Also read the commander's theme pages (e.g. Polymorph, Tokens) to
      // see which kind of deck this list looks like.
      edh.pages = [];
      return edh.themes.slice(0, 4).reduce(function (p, t) {
        return p.then(function () { return A.fetchTheme(cn, t).then(function (pg) { edh.pages.push(pg); }, function () { /* skip */ }); });
      }, Promise.resolve()).then(function () { return edh; });
    }).then(function (edh) {
      var set = {};
      Object.keys(edh.cards).forEach(function (k) { set[edh.cards[k].name] = 1; });
      edh.pages.forEach(function (pg) { Object.keys(pg.cards).forEach(function (k) { set[pg.cards[k].name] = 1; }); });
      var names = Object.keys(set);
      return D.lookup(names).then(function (r) {
        var pool = {};
        names.forEach(function (n) {
          var c = r.cards[n]; if (!c) return;
          var e = D.cardEntry(c, 1);
          pool[n.toLowerCase()] = { name: e.name, kind: e.kind, tags: e.tags, sub: e.sub, cmc: e.cmc, gc: e.gc, img: e.img, legend: e.legend, pow: e.pow, usd: e.usd };
        });
        var o = { at: Date.now(), edh: edh, pool: pool };
        edhMem[key] = o;
        try { localStorage.setItem("grimorio.edh4." + key, JSON.stringify(o)); } catch (e) { /* full */ }
        edhBusy[key] = false; done();
      });
    }).catch(function () { edhMem[key] = { at: Date.now(), edh: null, pool: {}, failed: true }; edhBusy[key] = false; done(); });
  }
  function cardLink(name, img, note) {
    return '<button class="cchip" data-img="' + esc(img || "") + '" data-name="' + esc(name) + '"><b>' + esc(name) + "</b>" + (note ? "<span>" + esc(note) + "</span>" : "") + "</button>";
  }
  // ---- prices: Card Kingdom retail (cheapest non-foil copy), rebuilt daily by
  // a GitHub Action into data/ck.json. Scryfall's price is only the fallback.
  var ck = null, ckBusy = false;
  function ckGet(done) {
    if (ck || ckBusy) return;
    ckBusy = true;
    fetch("data/ck.json?d=" + new Date().toISOString().slice(0, 10)).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { ck = d && d.p ? d : { p: {} }; }, function () { ck = { p: {}, failed: true }; })
      .then(function () { ckBusy = false; done(); });
  }
  function ckPrice(name) {
    if (!ck || !name) return null;
    var n = String(name).toLowerCase(), v = ck.p[n];
    if (v == null && n.indexOf(" // ") > 0) v = ck.p[n.split(" // ")[0]];
    return v == null ? null : v;
  }
  function ckApply(list) {
    (list || []).forEach(function (x) {
      if (!x) return;
      var v = ckPrice(x.name);
      if (v != null) { x.usd = v; x.ck = 1; } else x.ck = 0;
    });
  }
  function renderDeckAdvice(an) {
    var ul = $("deckTips"), sec = $("secDeck");
    if (!ul) return;
    if (!an) { renderPower(null); sec.classList.toggle("hidden", !!(state.cur && state.cur.generic)); ul.innerHTML = state.cur && state.cur.generic ? "" : L('<li class="loading"><p>Leyendo tu mazo…</p></li>'); return; }
    sec.classList.remove("hidden");
    var m = state.cur.model, key = edhKey(m), got = edhLoad(key);
    if (!got) {
      ul.innerHTML = L('<li class="loading"><p>Comparando tu mazo con los de EDHREC…</p></li>');
      edhGet(m, function () { if (state.cur && state.cur.model === m) renderDeckAdvice(advice()); });
      return;
    }
    var cb = cbLoad(m);
    if (!cb) cbGet(m, function () { if (state.cur && state.cur.model === m) renderDeckAdvice(advice()); });
    var salt = saltLoad();
    if (!salt) saltGet(function () { if (state.cur && state.cur.model === m) renderDeckAdvice(advice()); });
    if (!ck) ckGet(function () { if (state.cur && state.cur.model === m) renderDeckAdvice(advice()); });
    else {
      ckApply(m.cards); ckApply(m.commanderCards);
      ckApply(Object.keys(got.pool).map(function (k) { return got.pool[k]; }));
    }
    var tips0 = A.deckAdvice(m, an, got.edh, got.pool, cb, { salt: salt && salt.map, rampN: state.cur.adj.ramp });
    var rp = tips0.report;
    var tips = tips0.filter(function (t) { return t.sec !== "power"; });
    state.report = rp; state.tipsDeck = tips;
    renderPower(rp, tips0.filter(function (t) { return t.sec === "power"; }));
    renderSummary();
    if (rp && (!state.cur.pw || state.cur.pw.power !== Math.round(rp.power * 10) / 10 || state.cur.pw.bracket !== rp.bracket)) {
      state.cur.pw = { bracket: rp.bracket, power: Math.round(rp.power * 10) / 10, salt: rp.salt };
      saveSoon();
    }
    var prim = primerBlock(m);
    var img = {};
    m.cards.forEach(function (x) { img[x.name] = x.img; });
    var html = prim + (got.failed ? '<li style="--tone:#a9b8cc;--d:0"><span class="tic">' + icon("info") + L('</span><div><span class="tt">Sin datos de EDHREC</span><p>No pude consultar EDHREC (¿sin conexión?). Te muestro solo lo que sale de tu lista.</p></div></li>') : "");
    html += tips.map(function (t, i) {
      var LV = LEVEL[t.level];
      var extra = "";
      if (t.swaps) extra = '<div class="swaps">' + t.swaps.map(function (w) {
        return '<div class="swap">' + cardLink(w.out, img[w.out], w.outNote) + '<span class="arrow" aria-label="' + L("cambiar por") + '">' + icon("cycle") + "</span>" + cardLink(w.inn, w.img, w.inNote + (w.role ? " · " + w.role : "")) + "</div>";
      }).join("") + "</div>";
      if (t.cards && t.cards.length) extra += '<div class="cchips">' + t.cards.map(function (c) { return cardLink(c.name, c.img, c.note); }).join("") + "</div>";
      return '<li style="--tone:' + LV.tone + ";--d:" + i + '"><span class="tic">' + icon(t.ic) + '</span><div><span class="tt">' + esc(t.title) +
        '<span class="tag">' + LV.tag + "</span></span><p>" + t.text + "</p>" + extra + "</div></li>";
    }).join("");
    ul.innerHTML = html;
    var pc = $("proxyConnect");
    if (pc) pc.addEventListener("click", function () {
      var v = ($("proxyInput").value || "").trim().replace(/\/+$/, "");
      if (!/^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(v)) { $("proxyInput").focus(); return; }
      try { localStorage.setItem("grimorio.proxy", v); } catch (e) { /* ignore */ }
      renderDeckAdvice(advice());
    });
    ul.querySelectorAll(".cchip").forEach(function (b) {
      b.addEventListener("click", function () {
        peek(b.dataset.img || cardImg(b.dataset.name), b.dataset.name);
      });
    });
  }


  // ================================================================ primers (Archidekt via the go-between)
  var PR_TTL = 3 * 24 * 3600 * 1000, prMem = {}, prBusy = {};
  function primerBlock(m) {
    var c = (m.commanderCards || [])[0];
    if (!c) return "";
    var px = proxyUrl();
    var head = '<li class="primer" style="--tone:#6fd8ff;--d:0"><span class="tic">' + icon("book") + L('</span><div><span class="tt">Primers y mazos parecidos<span class="tag">Dato</span></span>');
    if (!px) return head + L('<p>Para leer primers de Moxfield y Archidekt la app necesita su intermediario. Pega aquí su dirección (termina en <i>workers.dev</i>):</p>') +
      L('<div class="pxrow"><input id="proxyInput" type="url" inputmode="url" placeholder="https://grimorio-primers.….workers.dev"><button class="btn ghost" id="proxyConnect">Conectar</button></div></div></li>');
    var key = c.name, got = prMem[key];
    if (!got) try { var o = JSON.parse(localStorage.getItem("grimorio.pr3." + key)); if (o && Date.now() - o.at < PR_TTL) got = prMem[key] = o; } catch (e) { /* ignore */ }
    if (!got) {
      if (!prBusy[key]) {
        prBusy[key] = true;
        A.fetchPrimers(px, c.name).then(function (d) {
          prMem[key] = d;
          try { localStorage.setItem("grimorio.pr3." + key, JSON.stringify(d)); } catch (e) { /* full */ }
        }, function (e) { prMem[key] = { at: Date.now(), decks: [], error: e.message }; })
          .then(function () { prBusy[key] = false; if (state.cur && state.cur.model === m) renderDeckAdvice(advice()); });
      }
      return head + L('<p class="loadingp">Leyendo primers y mazos de ') + esc(c.name.split(",")[0]) + L(' en Moxfield y Archidekt…</p></div></li>');
    }
    if (got.error) return head + L("<p>No pude leer Moxfield ni Archidekt (") + esc(got.error) + L("). Revisa que la dirección del intermediario esté bien.</p></div></li>");
    var P = A.primerInsights(m, got);
    if (!P) return head + L("<p>No encontré mazos públicos de tu comandante en Moxfield ni en Archidekt.</p></div></li>");
    var h = head + L("<p>Leí <b>") + P.decksRead + L("</b> mazos públicos de tu comandante en Moxfield y Archidekt y los comparé con tu lista.</p>");
    if (P.unrelated) h += L("<p>Ninguno se parece a tu lista (comparten menos del 12% de las cartas), así que no saco conclusiones de ellos. Te dejo los más cercanos por si quieres mirarlos.</p>");
    if (P.plan) h += L('<div class="quote"><span class="rd-k">Plan según el primer de <a href="') + esc(P.plan.url) + '" target="_blank" rel="noopener">' + esc(P.plan.deck) + "</a> (" + Math.round(P.plan.overlap * 100) + L('% de cartas en común, en inglés)</span><p>') + esc(P.plan.text) + "</p></div>";
    h += '<div class="simlist">' + P.similar.map(function (d) {
      return '<a href="' + esc(d.url) + '" target="_blank" rel="noopener"><b>' + esc(d.name) + "</b><span>" + d.shared + L(" cartas en común · ") + Math.round(d.overlap * 100) + "% · " + d.views.toLocaleString(L("es-CL")) + L(" visitas") + (d.primer ? L(" · con primer") : "") + "</span></a>";
    }).join("") + "</div>";
    if (P.wins.length) h += L('<p class="sub">Otros jugadores marcan como cartas para ganar:</p><div class="cchips">') + P.wins.map(function (w) { return cardLink(w.name, imgOf(m, w.name), "«" + w.cat + "»"); }).join("") + "</div>";
    if (P.mentioned.length) h += L('<p class="sub">Cartas tuyas que los primers nombran como clave:</p><div class="cchips">') + P.mentioned.map(function (n) { return cardLink(n, imgOf(m, n), ""); }).join("") + "</div>";
    if (P.cats.length) h += L('<p class="sub">Cómo clasifican otros jugadores tus cartas:</p><ul class="cats">') + P.cats.map(function (c) {
      return "<li><b>" + esc(c.name) + "</b> " + c.cards.slice(0, 6).map(esc).join(", ") + (c.cards.length > 6 ? "…" : "") + "</li>";
    }).join("") + "</ul>";
    if (P.common.length) h += L('<p class="sub">Lo que juegan los mazos parecidos y tú no:</p><div class="cchips">') + P.common.map(function (c) { return cardLink(c.name, "", L("en ") + c.count + L(" de 4 mazos parecidos")); }).join("") + "</div>";
    if (P.ideas.length) h += L('<p class="sub">Otras cartas que los primers mencionan:</p><div class="cchips">') + P.ideas.map(function (n) { return cardLink(n, "", ""); }).join("") + "</div>";
    return h + "</div></li>";
  }
  function imgOf(m, name) { var x = m.cards.find(function (c) { return c.name === name; }); return x ? x.img : ""; }

  // ================================================================ library
  var GROUPS = [
    { id: "lands", title: L("Tierras"), i: "land", kinds: D.LAND_KINDS },
    { id: "ramp", title: "Ramp", i: "ramp", kinds: D.RAMP_KINDS },
    { id: "draw", title: L("Robo y wheels"), i: "draw", kinds: D.DRAW_KINDS },
    { id: "spells", title: L("Otros hechizos"), i: "spell", kinds: ["spell"] }
  ];
  function renderCards() {
    var box = $("cardGroups"), m = state.cur.model;
    var panel = $("secLibrary");
    if (state.cur.generic) { panel.classList.add("hidden"); return; }
    panel.classList.remove("hidden");
    var total = m.cards.reduce(function (a, x) { return a + x.qty; }, 0);
    $("libCount").textContent = total + L(" cartas + comandante");
    var opts = Object.keys(D.KINDS).map(function (k) { return '<option value="' + k + '">' + D.KINDS[k].label + "</option>"; }).join("");
    var open = {};
    box.querySelectorAll("details[open]").forEach(function (d) { open[d.dataset.g] = true; });
    box.innerHTML = "";
    GROUPS.forEach(function (g) {
      var cards = m.cards.map(function (x, i) { return { x: x, i: i }; }).filter(function (o) { return g.kinds.indexOf(o.x.kind) >= 0; });
      cards.sort(function (a, b) { return a.x.kind === b.x.kind ? a.x.cmc - b.x.cmc || a.x.name.localeCompare(b.x.name) : g.kinds.indexOf(a.x.kind) - g.kinds.indexOf(b.x.kind); });
      var n = cards.reduce(function (a, o) { return a + o.x.qty; }, 0);
      var det = el("details", "group");
      det.dataset.g = g.id;
      if (open[g.id]) det.open = true;
      det.innerHTML = "<summary>" + icon(g.i) + g.title + '<span class="c">' + n + "</span></summary>";
      cards.forEach(function (o) {
        var x = o.x, row = el("div", "cardrow");
        row.innerHTML = '<span class="q">' + x.qty + '</span><button class="nm' + (x.kind !== x.auto ? " changed" : "") + '">' + esc(x.name) +
          "<small>" + (D.LAND_KINDS.indexOf(x.kind) >= 0 ? "" : "MV " + x.cmc) + (x.note ? " · " + esc(x.note) : "") + L("</small></button><select aria-label='Tipo de ") + esc(x.name) + "'>" + opts + "</select>";
        var sel = row.querySelector("select");
        sel.value = x.kind;
        sel.addEventListener("change", function () {
          x.kind = sel.value;
          x.mv = x.kind === "spell" ? Math.max(1, Math.min(8, x.cmc || 1)) : 0;
          var s = D.summarize(m);
          state.cur.adj = { lands: s.lands, ramp: s.ramp, draw: s.draw, tapped: s.tapped, cmd: state.cur.adj.cmd };
          saveSoon(); renderComposition(); setupSliders(); renderCards(); simulate();
        });
        row.querySelector(".nm").addEventListener("click", function () { peek(x.img); });
        det.appendChild(row);
      });
      box.appendChild(det);
    });
  }
  function scryUrl(name) { return "https://scryfall.com/search?q=" + encodeURIComponent('!"' + name + '"'); }
  function cardImg(name) { return "https://api.scryfall.com/cards/named?format=image&version=normal&exact=" + encodeURIComponent(name); }
  function peek(src, name) {
    if (!src && !name) return;
    hideHover();
    var d = el("div", "cardpeek", '<img alt="' + esc(name || "") + '" src="' + esc(src || cardImg(name)) + '">' +
      (name ? '<a class="btn ghost" href="' + esc(scryUrl(name)) + '" target="_blank" rel="noopener">' + L("Ver en Scryfall") + "</a>" : ""));
    d.addEventListener("click", function (e) { if (!e.target.closest("a")) d.remove(); });
    document.body.appendChild(d);
  }

  // ---- every card name in the grimoire shows the card: hover on a computer,
  // one tap on a phone (with a link to Scryfall).
  var crefRe = null, crefKey = "", crefImg = {};
  function knownCards() {
    var names = {}, m = state.cur && state.cur.model;
    if (!m) return names;
    function add(n, img) { if (n && n.length >= 3 && !names[n]) names[n] = img || ""; }
    m.cards.concat(m.commanderCards || []).forEach(function (x) {
      add(x.name, x.img);
      if (x.name.indexOf(" // ") > 0) add(x.name.split(" // ")[0], x.img);
    });
    (m.commanderCards || []).forEach(function (c) { var short = c.name.split(",")[0]; if (short !== c.name && short.length >= 4) add(short, c.img); });
    var got = edhLoad(edhKey(m));
    if (got && got.pool) Object.keys(got.pool).forEach(function (k) { add(got.pool[k].name, got.pool[k].img); });
    var cb = cbLoad(m);
    if (cb) (cb.combos || []).concat(cb.near || []).forEach(function (c) { (c.cards || []).forEach(function (n) { add(n); }); });
    return names;
  }
  function linkCards(root) {
    if (!root || !state.cur || state.cur.generic) return;
    var names = knownCards(), list = Object.keys(names);
    if (!list.length) return;
    var key = list.length + "|" + list[0] + "|" + list[list.length - 1];
    if (key !== crefKey) {
      crefKey = key; crefImg = names;
      list.sort(function (a, b) { return b.length - a.length; });
      crefRe = new RegExp("(^|[^A-Za-z0-9'])(" + list.map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|") + ")(?![A-Za-z0-9])", "g");
    }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (!n.nodeValue || n.nodeValue.length < 3) return NodeFilter.FILTER_REJECT;
        if (p.closest("button, a, input, textarea, select, svg, .cref, .cchip, #cardGroups, .slider, .hero, script, style, option, label")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (t) {
      var txt = t.nodeValue;
      crefRe.lastIndex = 0;
      if (!crefRe.test(txt)) return;
      crefRe.lastIndex = 0;
      var frag = document.createDocumentFragment(), last = 0, mm;
      while ((mm = crefRe.exec(txt))) {
        var start = mm.index + mm[1].length;
        if (start > last) frag.appendChild(document.createTextNode(txt.slice(last, start)));
        var sp = document.createElement("span");
        sp.className = "cref"; sp.tabIndex = 0; sp.setAttribute("role", "button");
        sp.textContent = mm[2];
        frag.appendChild(sp);
        last = start + mm[2].length;
      }
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      t.parentNode.replaceChild(frag, t);
    });
  }
  function crefName(elx) {
    var n = elx.textContent;
    var m = state.cur && state.cur.model;
    if (m) (m.commanderCards || []).forEach(function (c) { if (c.name.split(",")[0] === n) n = c.name; });
    return n;
  }
  var hoverBox = null, HOVER = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  function hideHover() { if (hoverBox) hoverBox.classList.add("hidden"); }
  document.addEventListener("click", function (e) {
    var c = e.target.closest && e.target.closest(".cref");
    if (!c) return;
    var n = crefName(c);
    peek(crefImg[n] || cardImg(n), n);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var c = e.target.closest && e.target.closest(".cref");
    if (c) { var n = crefName(c); peek(crefImg[n] || cardImg(n), n); }
  });
  if (HOVER) {
    document.addEventListener("mouseover", function (e) {
      var c = e.target.closest && e.target.closest(".cref, .cchip");
      if (!c) return;
      var n = c.classList.contains("cchip") ? c.dataset.name : crefName(c);
      var src = (c.dataset && c.dataset.img) || crefImg[n] || cardImg(n);
      if (!hoverBox) { hoverBox = el("div", "hoverpeek hidden", "<img alt=\"\">"); document.body.appendChild(hoverBox); }
      var img = hoverBox.querySelector("img");
      if (img.getAttribute("src") !== src) img.setAttribute("src", src);
      var r = c.getBoundingClientRect(), W = 240, H = 335;
      var x = r.right + 12 + W > window.innerWidth ? Math.max(8, r.left - W - 12) : r.right + 12;
      var y = Math.min(window.innerHeight - H - 8, Math.max(8, r.top - 40));
      hoverBox.style.left = x + "px"; hoverBox.style.top = y + "px";
      hoverBox.classList.remove("hidden");
    });
    document.addEventListener("mouseout", function (e) {
      var c = e.target.closest && e.target.closest(".cref, .cchip");
      if (c && !(e.relatedTarget && c.contains(e.relatedTarget))) hideHover();
    });
    document.addEventListener("scroll", hideHover, { passive: true });
  }
  var linkTimer = null, linkObs = null;
  function watchCardNames() {
    var root = $("viewDeck");
    if (!root || !window.MutationObserver) return;
    linkObs = new MutationObserver(function () {
      clearTimeout(linkTimer);
      linkTimer = setTimeout(function () {
        linkObs.disconnect();
        try { linkCards(root); } catch (e) { /* never break the page for this */ }
        linkObs.observe(root, { childList: true, subtree: true });
      }, 120);
    });
    linkObs.observe(root, { childList: true, subtree: true });
  }
  watchCardNames();

  // ================================================================ dock
  var dockLinks = Array.prototype.slice.call(document.querySelectorAll("#dock a, #topnav a"));
  dockLinks.forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      var t = $(a.dataset.sec); if (t) t.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
    });
  });
  function spy() {
    if ($("viewDeck").classList.contains("hidden")) return;
    var y = window.innerHeight * 0.35, on = null;
    dockLinks.forEach(function (a) {
      var t = $(a.dataset.sec);
      if (t && !t.classList.contains("hidden") && t.getBoundingClientRect().top < y) on = a;
    });
    dockLinks.forEach(function (a) { a.classList.toggle("on", a === on); });
  }
  document.addEventListener("scroll", spy, { passive: true });

  // ================================================================ PDF
  // The PDF is made on the phone: each block of the page becomes a picture
  // (html-to-image) and they are stacked on one long page (jsPDF), so there
  // are no page breaks. The button waits until the simulation, the land
  // chart and the deck advice have all finished.
  function pdfReady() {
    if ($("viewDeck").classList.contains("hidden")) return false;
    if ($("simBar").classList.contains("busy")) return false;
    if (document.querySelector("#viewDeck .chart.busy")) return false;
    if (!$("chartSweep").innerHTML) return false;
    var adv = state.cur && !state.cur.generic;
    if (adv && (document.querySelector("#deckTips .loading, #deckTips .loadingp") || !$("deckTips").children.length)) return false;
    if (adv && state.cur.model && (cbPending(state.cur.model) || saltBusy)) return false;
    return true;
  }
  setInterval(function () {
    var ok = pdfReady(), b = $("pdfBtn");
    if (pdfBusy || b.disabled === !ok) return;
    b.disabled = !ok;
    $("pdfLabel").textContent = ok ? L("Descargar grimorio en PDF") : L("Preparando el PDF…");
  }, 700);
  function loadScript(src) {
    return new Promise(function (ok, bad) {
      var sc = document.createElement("script");
      sc.src = src; sc.onload = ok; sc.onerror = function () { bad(new Error("no pude cargar " + src)); };
      document.head.appendChild(sc);
    });
  }
  var pdfLibs = null;
  function loadPdfLibs() {
    if (!pdfLibs) pdfLibs = Promise.all([loadScript("vendor/html-to-image.js?v=25"), loadScript("vendor/jspdf.umd.min.js?v=25")])
      .catch(function (e) { pdfLibs = null; throw e; });
    return pdfLibs;
  }
  // html-to-image copies the page into a separate picture where the site's
  // CSS and the icon sheet are not available to SVG drawings. Before taking
  // the pictures, write each SVG part's look into its own style and copy the
  // icons in; afterwards put everything back.
  var SVG_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset",
    "stroke-linecap", "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight", "letter-spacing", "text-anchor",
    "dominant-baseline", "transform", "transform-origin", "filter", "display", "visibility"];
  function freezeSvgs(root) {
    var undo = [];
    root.querySelectorAll("svg use").forEach(function (u) {
      var ref = (u.getAttribute("href") || u.getAttribute("xlink:href") || "").replace(/^#/, "");
      var sym = ref && document.getElementById(ref);
      if (!sym) return;
      var svg = u.ownerSVGElement, g = document.createElementNS("http://www.w3.org/2000/svg", "g");
      Array.prototype.forEach.call(sym.childNodes, function (c) { g.appendChild(c.cloneNode(true)); });
      var hadVB = svg.hasAttribute("viewBox");
      if (!hadVB && sym.getAttribute("viewBox")) svg.setAttribute("viewBox", sym.getAttribute("viewBox"));
      u.parentNode.replaceChild(g, u);
      undo.push(function () { g.parentNode.replaceChild(u, g); if (!hadVB) svg.removeAttribute("viewBox"); });
    });
    root.querySelectorAll("svg, svg *").forEach(function (el) {
      if (el.tagName === "defs" || el.closest("defs")) return;
      var cs = getComputedStyle(el), old = el.getAttribute("style");
      var css = SVG_PROPS.map(function (k) {
        var v = cs.getPropertyValue(k);
        if (!v) return "";
        v = v.replace(/url\("?[^#"]*#([^")]+)"?\)/g, "url(#$1)");
        return k + ":" + v;
      }).filter(Boolean).join(";");
      el.setAttribute("style", css + (old ? ";" + old : ""));
      undo.push(function () { if (old == null) el.removeAttribute("style"); else el.setAttribute("style", old); });
    });
    return function () { undo.reverse().forEach(function (f) { f(); }); };
  }
  var pdfBusy = false;
  $("pdfBtn").addEventListener("click", function () {
    if (!pdfReady() || pdfBusy) return;
    pdfBusy = true;
    var b = $("pdfBtn");
    b.disabled = true;
    $("pdfLabel").textContent = L("Creando el PDF…");
    var who = $("heroName").textContent.trim();
    $("printFoot").textContent = "Grimorio de Maná · " + new Date().toLocaleDateString(L("es-CL")) + " · andreslfr-rgb.github.io/grimorio-de-mana";
    var opened = [];
    document.querySelectorAll("#viewDeck details.about:not([open]), #cardGroups details:not([open]), #viewDeck details.grp:not([open])").forEach(function (x) { x.open = true; opened.push(x); });
    document.documentElement.classList.add("exporting");
    var BG = "#060a14", GAP = 14, PAD = 14;
    var thaw = function () {};
    loadPdfLibs().then(function () {
      thaw = freezeSvgs($("viewDeck"));
      // One picture per block, so a phone never has to hold one giant image.
      var blocks = Array.prototype.filter.call($("viewDeck").children, function (el) {
        return el.offsetHeight > 0 && getComputedStyle(el).display !== "none";
      });
      var shots = [], width = 0;
      return blocks.reduce(function (pr, el) {
        return pr.then(function () {
          // Sharp text: 3x, but keep each picture under ~16 million pixels
          // (the canvas limit on iPhone and some Android phones).
          var area = Math.max(1, el.offsetWidth * el.offsetHeight);
          var ratio = Math.max(1, Math.min(3, Math.sqrt(16e6 / area)));
          return window.htmlToImage.toJpeg(el, { quality: 0.95, pixelRatio: ratio, backgroundColor: BG, cacheBust: false,
            filter: function (n) { return !(n.classList && (n.classList.contains("pdfrow"))); } })
            .then(function (url) { var w = el.offsetWidth, h = el.offsetHeight; width = Math.max(width, w); shots.push({ url: url, w: w, h: h }); });
        });
      }, Promise.resolve()).then(function () {
        var J = window.jspdf.jsPDF;
        var pt = 0.75; // CSS px -> PDF points
        var total = PAD * 2 + shots.reduce(function (a, x) { return a + x.h; }, 0) + GAP * (shots.length - 1);
        var pageW = (width + PAD * 2) * pt;
        var MAX = 14000; // PDF page size limit is 14400 pt
        // Split into as few pages as possible, never cutting a block.
        var pages = [[]], hNow = PAD;
        shots.forEach(function (x) {
          if (pages[pages.length - 1].length && (hNow + x.h + PAD) * pt > MAX) { pages.push([]); hNow = PAD; }
          pages[pages.length - 1].push(x); hNow += x.h + GAP;
        });
        var doc = null;
        pages.forEach(function (list) {
          var h = PAD * 2 + list.reduce(function (a, x) { return a + x.h; }, 0) + GAP * (list.length - 1);
          var size = [pageW, h * pt];
          if (!doc) doc = new J({ unit: "pt", format: size, orientation: "portrait", compress: true });
          else doc.addPage(size, "portrait");
          doc.setFillColor(BG); doc.rect(0, 0, size[0], size[1], "F");
          var y = PAD;
          list.forEach(function (x) {
            doc.addImage(x.url, "JPEG", (PAD + (width - x.w) / 2) * pt, y * pt, x.w * pt, x.h * pt, undefined, "FAST");
            y += x.h + GAP;
          });
        });
        doc.setProperties({ title: L("Grimorio") + " - " + who });
        var file = (L("Grimorio") + " - " + who).replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "") + ".pdf";
        var blob = doc.output("blob"), href = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = href; a.download = file; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(href); }, 60000);
      });
    }).catch(function (e) {
      alert(L("No pude crear el PDF: ") + (e && e.message || e));
    }).then(function () {
      thaw();
      opened.forEach(function (x) { x.open = false; });
      document.documentElement.classList.remove("exporting");
      pdfBusy = false;
      b.disabled = !pdfReady();
      $("pdfLabel").textContent = L("Descargar grimorio en PDF");
    });
  });

  // ================================================================ install
  var deferred = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; $("installBtn").classList.remove("hidden"); });
  var isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (isIos && !standalone) $("installBtn").classList.remove("hidden");
  $("installBtn").addEventListener("click", function () {
    if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; $("installBtn").classList.add("hidden"); }); }
    else alert(L("Para instalar en iPhone o iPad: toca el botón Compartir de Safari y luego «Agregar a pantalla de inicio»."));
  });
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // ================================================================ start
  renderSaved();
  show("import");
})();
