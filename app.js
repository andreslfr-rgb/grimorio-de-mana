/* Grimorio de Maná: the page. Reads decks, runs the sim in a worker, draws
 * the charts and the oracle's tips. */
(function () {
  "use strict";
  var D = window.DeckTools, S = window.CommanderSim;
  var $ = function (id) { return document.getElementById(id); };
  var STORE = "grimorio.decks.v1";
  var TURNS_SHOWN = 10;

  var state = { decks: loadDecks(), cur: null, results: null, sweep: null };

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
  function pct(x, d) { return (x * 100).toFixed(d == null ? 0 : d).replace(".", ",") + "%"; }
  function num(x, d) { return x.toFixed(d == null ? 1 : d).replace(".", ","); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function orbs(colors) {
    if (!colors) return '<i class="orb C" title="Incoloro"></i>';
    var names = { W: "Blanco", U: "Azul", B: "Negro", R: "Rojo", G: "Verde" };
    return colors.split("").map(function (c) { return '<i class="orb ' + c + '" title="' + names[c] + '"></i>'; }).join("");
  }
  function show(view) {
    $("viewImport").classList.toggle("hidden", view !== "import");
    $("viewDeck").classList.toggle("hidden", view !== "deck");
    window.scrollTo(0, 0);
  }

  // ================================================================ import
  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () { setTab(t.dataset.tab); });
  });
  function setTab(name) {
    document.querySelectorAll(".tab").forEach(function (x) {
      var on = x.dataset.tab === name;
      x.classList.toggle("active", on); x.setAttribute("aria-selected", on);
    });
    document.querySelectorAll(".tabpane").forEach(function (p) { p.classList.toggle("hidden", p.dataset.pane !== name); });
  }
  function activeTab() { return document.querySelector(".tab.active").dataset.tab; }
  function setStatus(msg, err) { var s = $("importStatus"); s.textContent = msg || ""; s.classList.toggle("err", !!err); }

  $("importBtn").addEventListener("click", function () {
    var btn = $("importBtn");
    var name = $("deckName").value.trim();
    btn.disabled = true;
    var p;
    if (activeTab() === "link") {
      var url = $("deckLink").value.trim();
      if (!D.moxfieldId(url)) { setStatus("Pega un link como https://moxfield.com/decks/…", true); btn.disabled = false; return; }
      setStatus("Consultando a Moxfield…");
      p = D.fetchMoxfield(url).then(function (r) { return importText(r.text, name || r.name); }, function () {
        setTab("text");
        throw new Error("Moxfield no dejó leer el mazo desde aquí. Copia la lista en Moxfield (Más → Exportar → Copiar texto plano) y pégala en esta pestaña.");
      });
    } else {
      p = importText($("deckText").value, name);
    }
    p.catch(function (e) { setStatus(e.message || String(e), true); })
     .then(function () { btn.disabled = false; });
  });

  function importText(text, name) {
    var parsed = D.parseList(text);
    if (!parsed.entries.length) return Promise.reject(new Error("No encontré cartas en el texto. Una carta por línea, como «1 Sol Ring»."));
    setStatus("Consultando a Scryfall por " + parsed.entries.length + " cartas…");
    return D.lookup(parsed.entries.map(function (e) { return e.name; }), null, function (done, all) {
      setStatus("Consultando a Scryfall… " + done + " de " + all);
    }).then(function (r) {
      var model = D.buildModel(parsed, r.cards, name);
      model.notFound = r.notFound;
      if (!model.cards.length) throw new Error("Scryfall no reconoció las cartas. Revisa el formato de la lista.");
      setStatus("");
      openDeck(newDeck(model));
    }, function (e) {
      throw new Error("No pude consultar a Scryfall (" + e.message + "). ¿Tienes conexión?");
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
    openDeck({
      id: "demo", generic: true,
      model: { name: "Mazo genérico", cards: [], commanderCards: [{ name: "Comandante genérico", cmc: 4, identity: "", art: "" }] },
      base: { lands: 37, tapped: 0, fetches: 0, rampMix: rm, drawMix: dm, curve: curve, ramp: 10, draw: 10,
              commander: 4, colors: "", allColorLands: 0, total: 99, avg: 3.2, spells: 42, nonland: 62 },
      adj: { lands: 37, ramp: 10, draw: 10, tapped: 0, cmd: 4 }, colors: false, precise: false
    });
  });

  $("homeBtn").addEventListener("click", function () { renderSaved(); show("import"); });

  function renderSaved() {
    var ul = $("savedList"); ul.innerHTML = "";
    var decks = state.decks.filter(function (d) { return !d.generic; });
    $("savedEmpty").classList.toggle("hidden", decks.length > 0);
    decks.forEach(function (d) {
      var c = d.model.commanderCards[0] || {};
      var s = D.summarize(d.model);
      var li = el("li");
      li.innerHTML = (c.art ? '<img class="thumb" alt="" loading="lazy" src="' + esc(c.art) + '">' : '<span class="thumb"></span>') +
        '<button class="open"><b>' + esc(d.model.name) + '</b><span>' + s.lands + " tierras · " + s.ramp + " ramp · " + s.draw + " robo</span></button>" +
        '<button class="del" aria-label="Borrar ' + esc(d.model.name) + '">✕</button>';
      li.querySelector(".open").addEventListener("click", function () { openDeck(d); });
      li.querySelector(".del").addEventListener("click", function () {
        if (!confirm("¿Borrar «" + d.model.name + "» de este dispositivo?")) return;
        state.decks = state.decks.filter(function (x) { return x.id !== d.id; });
        try { localStorage.setItem(STORE, JSON.stringify(state.decks)); } catch (e) { /* ignore */ }
        renderSaved();
      });
      ul.appendChild(li);
    });
  }

  // ================================================================ deck view
  function base() { return state.cur.generic ? state.cur.base : D.summarize(state.cur.model); }

  function openDeck(deck) {
    state.cur = deck; state.results = null; state.sweep = null;
    if (!deck.generic) saveSoon();
    renderHero(); renderComposition(); setupSliders(); renderCards();
    $("tColors").checked = !!deck.colors; $("tPrecise").checked = !!deck.precise;
    show("deck");
    simulate();
  }

  function renderHero() {
    var m = state.cur.model, c = m.commanderCards[0] || { name: "Sin comandante", cmc: 4, identity: "" };
    $("heroName").textContent = m.commanderCards.length ? m.commanderCards.map(function (x) { return x.name; }).join(" + ") : m.name;
    var glow = "radial-gradient(circle at 70% 30%, #4b2a7a, #120d1c 70%)";
    $("heroArt").style.backgroundImage = c.art ? 'url("' + c.art.replace(/"/g, "") + '"), ' + glow : glow;
    $("heroCredit").textContent = c.artist ? "Arte: " + c.artist : "";
    var s = base();
    $("heroOrbs").innerHTML = orbs(s.colors);
    var deckName = m.name && m.commanderCards.length && m.name !== m.commanderCards[0].name ? " · " + m.name : "";
    $("heroCmc").textContent = "Coste " + s.commander + deckName;
    var cands = m.cards.filter(function (x) { return x.legendary && x.qty === 1; });
    var wrap = $("cmdrPickWrap"), sel = $("cmdrPick");
    if (!state.cur.generic && (cands.length || !m.commanderCards.length)) {
      wrap.classList.remove("hidden");
      sel.innerHTML = (m.commanderCards[0] ? '<option value="">' + esc(m.commanderCards[0].name) + "</option>" : '<option value="">— elige —</option>') +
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
    var chips = [
      { n: s.lands, l: "Tierras", s: [s.tapped ? s.tapped + " giradas" : "", s.fetches ? s.fetches + " fetch" : ""].filter(Boolean).join(" · ") || "todas entran listas" },
      { n: s.ramp, l: "Ramp", s: rampText(s.rampMix) },
      { n: s.draw, l: "Robo", s: drawText(s.drawMix) },
      { n: num(s.avg, 2), l: "Valor de maná promedio", s: "sin contar tierras" }
    ];
    var html = chips.map(function (c) {
      return '<div class="chip"><div class="n">' + c.n + '</div><div class="l">' + c.l + '</div><div class="s">' + esc(c.s) + "</div></div>";
    }).join("");
    // Curve of every nonland card by mana value.
    var by = {}, max = 1;
    if (state.cur.generic) { Object.keys(s.curve).forEach(function (k) { by[k] = s.curve[k]; }); }
    else state.cur.model.cards.forEach(function (x) {
      if (D.LAND_KINDS.indexOf(x.kind) >= 0) return;
      var k = Math.min(8, Math.max(0, x.cmc)); by[k] = (by[k] || 0) + x.qty;
    });
    for (var k = 0; k <= 8; k++) max = Math.max(max, by[k] || 0);
    var bars = "";
    for (k = 0; k <= 8; k++) {
      var v = by[k] || 0;
      bars += '<div class="b" title="' + v + " cartas de coste " + k + '"><span class="v">' + (v || "") + '</span><div class="bar" style="height:' + (v / max * 70) + '%"></div><span class="k">' + (k === 8 ? "8+" : k) + "</span></div>";
    }
    var total = s.total + (state.cur.model.commanderCards.length || 0);
    html += '<div class="chip curve-chip"><div class="l">Curva de maná (cartas que no son tierra)</div><div class="minicurve">' + bars + "</div>" +
      (state.cur.generic || total === 100 ? "" : '<div class="s">Tu lista tiene ' + total + " cartas con el comandante. La simulación la ajusta a 99 + comandante quitando o repitiendo hechizos.</div>") +
      ((state.cur.model.notFound || []).length ? '<div class="s">No encontré en Scryfall: ' + esc(state.cur.model.notFound.join(", ")) + "</div>" : "") +
      "</div>";
    box.innerHTML = html;
  }
  function rampText(m) {
    var names = { sol: "Sol Ring", rock: "rocas", dork: "criaturas", growth: "busca 1", cultivate: "busca 2" };
    return Object.keys(names).filter(function (k) { return m[k]; }).map(function (k) { return m[k] + " " + names[k]; }).join(" · ") || "ninguno";
  }
  function drawText(m) {
    var names = { cantrip: "baratos", draw2: "roba 2", draw3: "roba 3+", engine: "motores", value: "criaturas" };
    return Object.keys(names).filter(function (k) { return m[k]; }).map(function (k) { return m[k] + " " + names[k]; }).join(" · ") || "ninguno";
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
    // Keep room for at least 10 other spells.
    var room = 89;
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
      $(OUT[k]).innerHTML = "<b>" + a[k] + "</b>" + (d ? '<span class="d ' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "+" : "−") + Math.abs(d) + " vs tu mazo</span>" : "");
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
    while (d > a.draw) { k = largest(drawMix, ["draw2", "engine", "value", "draw3", "cantrip"]); if (!k) break; drawMix[k]--; d--; }
    var lands = a.lands, tapped = Math.min(a.tapped, lands), fetches = Math.min(s.fetches || 0, lands - tapped);
    var colors = state.cur.colors ? s.colors : "";
    var curve = s.curve && Object.keys(s.curve).length ? s.curve : null;
    return {
      lands: lands, tapped: tapped, fetches: fetches, rampMix: rampMix, drawMix: drawMix, curve: curve,
      commander: a.cmd, games: games, seed: 1, turns: 12,
      colors: colors, duals: colors ? Math.min(s.allColorLands || 0, lands - tapped) : 0
    };
  }
  function origAdj(s) { return { lands: s.lands, ramp: s.ramp, draw: s.draw, tapped: s.tapped, cmd: s.commander }; }
  function same(a, b) { return a.lands === b.lands && a.ramp === b.ramp && a.draw === b.draw && a.tapped === b.tapped && a.cmd === b.cmd; }

  var workers = {};
  function runJobs(slot, jobs) {
    if (workers[slot]) workers[slot].terminate();
    var w = new Worker("worker.js?v=1");
    workers[slot] = w;
    return new Promise(function (resolve, reject) {
      w.onmessage = function (e) {
        if (e.data.error) { reject(new Error(e.data.error)); w.terminate(); workers[slot] = null; return; }
        resolve(e.data.results); w.terminate(); if (workers[slot] === w) workers[slot] = null;
      };
      w.onerror = function (e) { reject(new Error(e.message || "error en la simulación")); };
    });
    // (postMessage below)
  }
  function post(slot, jobs) {
    var p = runJobs(slot, jobs);
    workers[slot].postMessage({ jobs: jobs });
    return p;
  }

  var simSeq = 0;
  function simulate() {
    if (!state.cur) return;
    var seq = ++simSeq, s = base(), a = state.cur.adj;
    var colorsOn = state.cur.colors && s.colors;
    var games = state.cur.precise ? 20000 : (colorsOn ? 3000 : 5000);
    var jobs = [optsFor(origAdj(s), s, games)];
    var changed = !same(a, origAdj(s));
    if (changed) jobs.push(optsFor(a, s, games));
    var adjOpts = jobs[jobs.length - 1];
    if (adjOpts.tapped >= 3) jobs.push(Object.assign({}, adjOpts, { tapped: 0 }));
    $("simStatus").textContent = "El oráculo está jugando " + (games * jobs.length).toLocaleString("es") + " partidas…";
    $("kpis").querySelectorAll(".kpi").forEach(function (k) { k.classList.add("busy"); });
    ["chartCurve", "chartCmdr", "chartSweep"].forEach(function (id) { $(id).classList.add("busy"); });
    post("main", jobs).then(function (res) {
      if (seq !== simSeq) return;
      state.results = { orig: res[0], adj: changed ? res[1] : res[0], changed: changed,
                        noTapped: adjOpts.tapped >= 3 ? res[res.length - 1] : null, games: games, opts: adjOpts };
      $("simStatus").textContent = games.toLocaleString("es") + " partidas por mazo · mismas barajadas para comparar";
      $("chartCurve").classList.remove("busy"); $("chartCmdr").classList.remove("busy");
      renderKpis(); renderCharts(); renderTips();
      sweep(seq, adjOpts, colorsOn);
    }, function (e) {
      if (seq === simSeq) $("simStatus").textContent = "Error: " + e.message;
    });
  }

  function sweep(seq, adjOpts, colorsOn) {
    var L = adjOpts.lands, lo = Math.max(28, L - 5), hi = Math.min(46, L + 5);
    var games = state.cur.precise ? 8000 : (colorsOn ? 1500 : 3000), jobs = [];
    for (var l = lo; l <= hi; l++) {
      if (99 - l - sum(adjOpts.rampMix) - sum(adjOpts.drawMix) < 5) break;
      var tapped = Math.round(adjOpts.tapped * l / L);
      jobs.push(Object.assign({}, adjOpts, { lands: l, tapped: Math.min(tapped, l), fetches: Math.min(adjOpts.fetches, l - Math.min(tapped, l)),
        duals: adjOpts.colors ? Math.min(Math.round(adjOpts.duals * l / L), l) : 0, games: games }));
    }
    $("sweepStatus").textContent = "Probando de " + lo + " a " + (lo + jobs.length - 1) + " tierras…";
    $("chartSweep").classList.add("busy");
    post("sweep", jobs).then(function (res) {
      if (seq !== simSeq) return;
      $("chartSweep").classList.remove("busy");
      state.sweep = { rows: res.map(function (r, i) { return { lands: jobs[i].lands, r: r }; }), current: L, games: games };
      $("sweepStatus").textContent = games.toLocaleString("es") + " partidas por cantidad de tierras";
      renderSweep(); renderTips();
    }, function (e) { if (seq === simSeq) $("sweepStatus").textContent = "Error: " + e.message; });
  }
  // "Presión en mesa": each spell adds its cost for every turn it has been
  // out, through turn 10 (sum of mana spent so far, turn by turn, / 10).
  // Casting early counts more, which is what "on curve" is about.
  function pace(r) { var t, a = 0; for (t = 1; t <= 10; t++) a += r["spent_t" + t]; return a / 10; }
  function sum(m) { return Object.keys(m).reduce(function (a, k) { return a + (m[k] || 0); }, 0); }

  // ================================================================ KPIs
  function renderKpis() {
    var R = state.results, o = R.orig, a = R.adj, cmd = state.cur.adj.cmd;
    var items = [
      { v: a.on_curve_by_turn[3], o: o.on_curve_by_turn[3], f: pct, l: "Maná a tiempo en el turno 4", up: true },
      { v: a.cmdr_on_time, o: o.cmdr_on_time, f: pct, l: "Comandante en mesa en el turno " + cmd, up: true },
      { v: a.cmdr_turn, o: o.cmdr_turn, f: function (x) { return num(x, 1); }, l: "Turno promedio del comandante", up: false, abs: true },
      { v: a.stuck_t4, o: o.stuck_t4, f: pct, l: "Atascado con 2 tierras o menos en el turno 4", up: false },
      { v: a.mull_any, o: o.mull_any, f: pct, l: "Partidas con mulligan", up: false },
      { v: pace(a), o: pace(o), f: function (x) { return num(x, 1); }, l: "Presión en mesa, turnos 1 a 10", up: true, abs: true }
    ];
    if (state.cur.colors && a.colors) items.splice(2, 0, { v: a.colors_by_t4, o: o.colors_by_t4, f: pct, l: "Todos tus colores en el turno 4", up: true });
    $("kpis").innerHTML = items.map(function (k) {
      var d = k.v - k.o, txt = "";
      if (R.changed) {
        var small = Math.abs(d) < (k.abs ? 0.05 : 0.002);
        var better = (d > 0) === k.up;
        txt = small ? '<div class="d">igual que tu mazo</div>' :
          '<div class="d ' + (better ? "better" : "worse") + '">' + (d > 0 ? "▲ " : "▼ ") +
          (k.abs ? num(Math.abs(d), 1) : num(Math.abs(d) * 100, 1) + " pts") + " vs tu mazo (" + k.f(k.o) + ")</div>";
      }
      return '<div class="kpi"><div class="v">' + k.f(k.v) + '</div><div class="l">' + k.l + "</div>" + txt + "</div>";
    }).join("");
  }

  // ================================================================ charts
  var tip = $("tooltip");
  function showTip(html, x, y) {
    tip.innerHTML = html; tip.classList.remove("hidden");
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14));
    var top = y - h - 14; if (top < 60) top = y + 18;
    tip.style.left = left + "px"; tip.style.top = top + "px";
  }
  function hideTip() { tip.classList.add("hidden"); }
  document.addEventListener("scroll", hideTip, { passive: true });

  function lineChart(box, series, opts) {
    var W = 640, H = 290, m = { l: 44, r: 92, t: 14, b: 34 };
    var n = series[0].values.length, iw = W - m.l - m.r, ih = H - m.t - m.b;
    var x = function (i) { return m.l + (n === 1 ? 0 : i * iw / (n - 1)); };
    var y = function (v) { return m.t + ih - v * ih; };
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.label) + '">';
    svg += '<g class="grid">';
    [0, .25, .5, .75, 1].forEach(function (g) { svg += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(g) + '" y2="' + y(g) + '"/>'; });
    svg += '</g><g class="axis">';
    [0, .25, .5, .75, 1].forEach(function (g) { svg += '<text x="' + (m.l - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + Math.round(g * 100) + "%</text>"; });
    for (var i = 0; i < n; i++) svg += '<text x="' + x(i) + '" y="' + (H - m.b + 18) + '" text-anchor="middle">' + (i + 1) + "</text>";
    svg += '<text class="axis-title" x="' + (m.l + iw / 2) + '" y="' + (H - 2) + '" text-anchor="middle">Turno</text></g>';
    // End labels, nudged apart when they'd collide.
    var ends = series.map(function (s) { return { s: s, y: y(s.values[n - 1]) }; }).sort(function (a, b) { return a.y - b.y; });
    for (i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    series.forEach(function (s) {
      var d = s.values.map(function (v, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); }).join(" ");
      svg += '<g class="series"><path d="' + d + '" stroke="' + s.color + '"/></g>';
    });
    ends.forEach(function (e) {
      svg += '<text class="endlabel" x="' + (W - m.r + 8) + '" y="' + (e.y + 4) + '">' + esc(e.s.short || e.s.name) + " " + pct(e.s.values[n - 1]) + "</text>";
    });
    svg += '<line class="cross" id="cross" x1="0" x2="0" y1="' + m.t + '" y2="' + (m.t + ih) + '" visibility="hidden"/>';
    svg += '<g class="dots"></g>';
    svg += '<rect x="' + m.l + '" y="' + m.t + '" width="' + iw + '" height="' + ih + '" fill="transparent" class="hit"/>';
    svg += "</svg>";
    box.innerHTML = svg;
    var svgEl = box.querySelector("svg"), hit = box.querySelector(".hit"), cross = box.querySelector(".cross"), dots = box.querySelector(".dots");
    function move(ev) {
      var r = svgEl.getBoundingClientRect(), sx = (ev.clientX - r.left) * W / r.width;
      var i = Math.max(0, Math.min(n - 1, Math.round((sx - m.l) / (iw / (n - 1)))));
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      dots.innerHTML = series.map(function (s) {
        return '<circle cx="' + x(i) + '" cy="' + y(s.values[i]) + '" r="5" fill="' + s.color + '" stroke="#1a1426" stroke-width="2"/>';
      }).join("");
      showTip("<b>Turno " + (i + 1) + "</b>" + series.map(function (s) {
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

  var COL_ORIG = "#9d8fd6", COL_ADJ = "#c9932e";
  function seriesFor(key) {
    var R = state.results;
    var s = [{ name: "Tu mazo", short: "Tu mazo", color: COL_ORIG, values: R.orig[key].slice(0, TURNS_SHOWN) }];
    if (R.changed) s.push({ name: "Ajustado", short: "Ajustado", color: COL_ADJ, values: R.adj[key].slice(0, TURNS_SHOWN) });
    return s;
  }
  function renderCharts() {
    [["on_curve_by_turn", "chartCurve", "legendCurve", "tableCurve", "Maná a tiempo por turno"],
     ["cmdr_by_turn", "chartCmdr", "legendCmdr", "tableCmdr", "Comandante en mesa por turno"]].forEach(function (c) {
      var s = seriesFor(c[0]);
      legend($(c[2]), s);
      lineChart($(c[1]), s, { label: c[4] });
      table($(c[3]), ["Turno"].concat(s.map(function (x) { return x.name; })),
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
    var vals = rows.map(function (r) { return pace(r.r); });
    var vmin = Math.min.apply(null, vals), vmax = br.max;
    var floor = Math.max(0, Math.floor(vmin - Math.max(1, (vmax - vmin) * 0.8))), top = Math.ceil(vmax + 0.3);
    var W = 640, H = 270, m = { l: 44, r: 12, t: 26, b: 40 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    var bw = iw / rows.length, gap = 2;
    var y = function (v) { return m.t + ih - (v - floor) / (top - floor) * ih; };
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Maná gastado según cantidad de tierras"><g class="grid">';
    var step = Math.max(1, Math.ceil((top - floor) / 4));
    for (var g = floor; g <= top; g += step) svg += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(g) + '" y2="' + y(g) + '"/>';
    svg += '</g><g class="axis">';
    for (g = floor; g <= top; g += step) svg += '<text x="' + (m.l - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + "</text>";
    svg += '<text class="axis-title" x="' + (m.l + iw / 2) + '" y="' + (H - 2) + '" text-anchor="middle">Tierras en el mazo</text></g>';
    rows.forEach(function (r, i) {
      var v = pace(r.r), x0 = m.l + i * bw + gap / 2, w = bw - gap, yy = y(v), h = m.t + ih - yy;
      var isBest = r.lands === br.best, inRange = r.lands >= br.lo && r.lands <= br.hi, isCur = r.lands === sw.current;
      var fill = isBest ? COL_ADJ : COL_ORIG, op = isBest ? 1 : inRange ? .85 : .45;
      var rad = Math.min(4, w / 2);
      svg += '<path class="bar" data-i="' + i + '" fill="' + fill + '" fill-opacity="' + op + '" d="M' + x0 + " " + (yy + h) + "V" + (yy + rad) + "Q" + x0 + " " + yy + " " + (x0 + rad) + " " + yy +
        "H" + (x0 + w - rad) + "Q" + (x0 + w) + " " + yy + " " + (x0 + w) + " " + (yy + rad) + "V" + (yy + h) + 'Z"/>';
      if (isCur) svg += '<rect x="' + (x0 - 1) + '" y="' + (yy - 1) + '" width="' + (w + 2) + '" height="' + (h + 1) + '" fill="none" stroke="#eee3cc" stroke-width="1.5" stroke-dasharray="4 3" rx="4"/>';
      svg += '<text class="axis" x="' + (x0 + w / 2) + '" y="' + (H - m.b + 16) + '" text-anchor="middle" fill="' + (isCur ? "#eee3cc" : "#8d8270") + '" font-family="sans-serif" font-size="11"' + (isCur ? ' font-weight="700"' : "") + ">" + r.lands + "</text>";
      if (isBest) svg += '<text class="barlabel best" x="' + (x0 + w / 2) + '" y="' + (yy - 7) + '">Óptimo</text>';
      else if (isCur) svg += '<text class="barlabel" x="' + (x0 + w / 2) + '" y="' + (yy - 7) + '">Actual</text>';
    });
    svg += "</svg>";
    box.innerHTML = svg;
    box.querySelectorAll(".bar").forEach(function (b) {
      function on(ev) {
        var r = rows[+b.dataset.i];
        showTip("<b>" + r.lands + " tierras</b>" +
          '<div class="row">Presión en mesa<span>' + num(pace(r.r), 2) + "</span></div>" +
          '<div class="row">Maná gastado T1–10<span>' + num(r.r.spent_t1_t10, 1) + "</span></div>" +
          '<div class="row">Maná a tiempo T4<span>' + pct(r.r.on_curve_by_turn[3], 1) + "</span></div>" +
          '<div class="row">Comandante a tiempo<span>' + pct(r.r.cmdr_on_time, 1) + "</span></div>" +
          '<div class="row">Mano vacía T8<span>' + pct(r.r.empty_t8, 1) + "</span></div>", ev.clientX, ev.clientY);
      }
      b.addEventListener("pointermove", on); b.addEventListener("pointerdown", on); b.addEventListener("pointerleave", hideTip);
    });
    table($("tableSweep"), ["Tierras", "Presión en mesa", "Maná gastado T1–10", "Maná a tiempo T4", "Comandante a tiempo", "Mano vacía T8"],
      rows.map(function (r) { return [r.lands + (r.lands === br.best ? " ★" : ""), num(pace(r.r), 2), num(r.r.spent_t1_t10, 1), pct(r.r.on_curve_by_turn[3], 1), pct(r.r.cmdr_on_time, 1), pct(r.r.empty_t8, 1)]; }));
  }

  // ================================================================ tips
  function renderTips() {
    var R = state.results; if (!R) return;
    var a = R.adj, o = R.orig, adj = state.cur.adj, s = base(), tips = [];
    function add(level, title, text) { tips.push({ level: level, title: title, text: text }); }
    var icon = { good: "✓", warn: "!", bad: "✕", info: "i" };

    if (state.sweep && state.sweep.rows.length) {
      var br = bestRange(state.sweep.rows);
      var cur = state.sweep.rows.find(function (r) { return r.lands === adj.lands; });
      var best = state.sweep.rows.find(function (r) { return r.lands === br.best; });
      var gain = cur && best ? (pace(best.r) - pace(cur.r)) / pace(cur.r) * 100 : 0;
      var range = br.lo === br.hi ? br.lo + " tierras" : "entre " + br.lo + " y " + br.hi + " tierras";
      if (adj.lands < br.lo) add("bad", "Te faltan tierras",
        "Con este ramp y robo, tu mazo rinde mejor con <b>" + range + "</b>. Subiendo a " + br.best + " ganarías un <b>" + num(gain, 1) + "% de presión en mesa</b> y tendrías maná a tiempo en el turno 4 un <b>" + pct(best.r.on_curve_by_turn[3]) + "</b> de las veces.");
      else if (adj.lands > br.hi) add("warn", "Te sobran tierras",
        "El punto óptimo está " + range + ". Puedes cambiar <b>" + (adj.lands - br.hi) + "</b> tierra" + (adj.lands - br.hi > 1 ? "s" : "") + " por hechizos: con " + br.best + " ganas un <b>" + num(gain, 1) + "% de presión en mesa</b>, porque robas más hechizos para usar tu maná.");
      else add("good", "Tu cantidad de tierras está bien",
        "Con " + adj.lands + " tierras estás en el rango óptimo (" + range + "). Cambiar una o dos tierras arriba o abajo casi no cambia el resultado.");
    }

    var t4 = a.on_curve_by_turn[3];
    if (t4 < 0.8) add("bad", "Maná inestable", "Solo el <b>" + pct(t4) + "</b> de las partidas tiene 4 de maná en el turno 4. Más tierras o ramp barato (rocas de 2, Rampant Growth) lo suben rápido.");
    else if (t4 < 0.9) add("warn", "Maná algo justo", "Tienes 4 de maná en el turno 4 el <b>" + pct(t4) + "</b> de las veces. Los mazos bien afinados suelen pasar el 90%.");
    else add("good", "Buena curva de maná", "Llegas a 4 de maná en el turno 4 el <b>" + pct(t4) + "</b> de las veces.");

    if (adj.ramp < 8) add("warn", "Poco ramp", "Tienes " + adj.ramp + " cartas de ramp. La mayoría de los mazos de Commander juegan entre 8 y 12. Prueba subir el control de Ramp para ver cuánto adelanta a tu comandante.");
    if (adj.cmd >= 5 && adj.ramp < 10) add("info", "Comandante caro", "Tu comandante cuesta " + adj.cmd + " y baja en promedio el turno <b>" + num(a.cmdr_turn, 1) + "</b>. Con un comandante de " + adj.cmd + " o más, 10 o más piezas de ramp suelen valer la pena.");

    if (adj.draw < 6) add("warn", "Poco robo de cartas", "Tienes " + adj.draw + " cartas de robo. Te quedas con la mano vacía al final del turno 8 el <b>" + pct(a.empty_t8) + "</b> de las veces. Entre 8 y 12 fuentes de robo es lo habitual.");
    else if (a.empty_t8 > 0.3) add("warn", "Te quedas sin cartas", "Al final del turno 8 tienes la mano vacía el <b>" + pct(a.empty_t8) + "</b> de las veces. Más robo o una curva más baja ayudan.");

    if (R.noTapped && adj.tapped >= 3) {
      var nt = R.noTapped, d3 = nt.on_curve_by_turn[2] - a.on_curve_by_turn[2], dsp = nt.spent_t1_t6 - a.spent_t1_t6;
      add(adj.tapped >= 8 ? "warn" : "info", "Tierras que entran giradas",
        "Tus <b>" + adj.tapped + "</b> tierras giradas te cuestan <b>" + num(d3 * 100, 1) + " puntos</b> de maná a tiempo en el turno 3 y <b>" + num(dsp, 1) + " de maná</b> en los turnos 1 a 6, comparado con que todas entraran listas.");
    }
    if (s.avg >= 3.6 && adj.lands < 37) add("info", "Curva alta", "Tu valor de maná promedio es <b>" + num(s.avg, 2) + "</b>. Con una curva así, 37 o más tierras (o mucho ramp) suelen rendir mejor.");
    if (a.mull_any > 0.4) add("info", "Muchos mulligans", "Haces mulligan en el <b>" + pct(a.mull_any) + "</b> de las partidas (el primero es gratis). Suele indicar pocas tierras o poco ramp barato.");
    if (state.cur.colors && a.colors) {
      var c4 = a.colors_by_t4;
      if (c4 < 0.85) add("warn", "Colores", "Tienes todos tus colores en el turno 4 solo el <b>" + pct(c4) + "</b> de las veces. Tienes " + (s.allColorLands || 0) + " tierras que dan todos tus colores: más de esas, o ramp que busque tierras, lo arreglan.");
      else add("good", "Colores", "Tienes todos tus colores en el turno 4 el <b>" + pct(c4) + "</b> de las veces.");
    } else if (s.colors && s.colors.length >= 3 && !state.cur.generic) {
      add("info", "Mazo de " + s.colors.length + " colores", "Activa <b>Simular colores</b> para ver qué tan seguido tienes todos tus colores a tiempo.");
    }
    if (R.changed) {
      var dd = (pace(a) - pace(o)) / pace(o) * 100;
      add(dd >= 0 ? "good" : "warn", "Tu ajuste vs tu mazo",
        "Con los cambios tu presión en mesa " + (dd >= 0 ? "sube" : "baja") + " un <b>" + num(Math.abs(dd), 1) + "%</b>, tienes maná a tiempo en el turno 4 el <b>" + pct(a.on_curve_by_turn[3]) + "</b> de las veces (antes " + pct(o.on_curve_by_turn[3]) + ") y tu comandante baja en el turno <b>" + num(a.cmdr_turn, 1) + "</b> en vez de " + num(o.cmdr_turn, 1) + ".");
    }
    $("tips").innerHTML = tips.map(function (t) {
      return '<li><span class="ic ' + t.level + '" aria-hidden="true">' + icon[t.level] + '</span><div><span class="t">' + t.title + "</span>" + t.text + "</div></li>";
    }).join("");
  }

  // ================================================================ library
  var GROUPS = [
    { id: "lands", title: "Tierras", kinds: D.LAND_KINDS },
    { id: "ramp", title: "Ramp", kinds: D.RAMP_KINDS },
    { id: "draw", title: "Robo", kinds: D.DRAW_KINDS },
    { id: "spells", title: "Otros hechizos", kinds: ["spell"] }
  ];
  function renderCards() {
    var box = $("cardGroups"), m = state.cur.model;
    var panel = box.closest(".panel");
    if (state.cur.generic) { panel.classList.add("hidden"); return; }
    panel.classList.remove("hidden");
    var total = m.cards.reduce(function (a, x) { return a + x.qty; }, 0);
    $("libCount").textContent = total + " cartas + comandante";
    var opts = Object.keys(D.KINDS).map(function (k) { return '<option value="' + k + '">' + D.KINDS[k].label + "</option>"; }).join("");
    box.innerHTML = "";
    GROUPS.forEach(function (g) {
      var cards = m.cards.map(function (x, i) { return { x: x, i: i }; }).filter(function (o) { return g.kinds.indexOf(o.x.kind) >= 0; });
      cards.sort(function (a, b) { return a.x.kind === b.x.kind ? a.x.cmc - b.x.cmc || a.x.name.localeCompare(b.x.name) : g.kinds.indexOf(a.x.kind) - g.kinds.indexOf(b.x.kind); });
      var n = cards.reduce(function (a, o) { return a + o.x.qty; }, 0);
      var det = el("details", "group");
      det.innerHTML = "<summary>" + g.title + '<span class="c">' + n + "</span></summary>";
      cards.forEach(function (o) {
        var x = o.x, row = el("div", "cardrow");
        row.innerHTML = '<span class="q">' + x.qty + '</span><span class="nm' + (x.kind !== x.auto ? " changed" : "") + '">' + esc(x.name) +
          "<small>" + (D.LAND_KINDS.indexOf(x.kind) >= 0 ? "" : "MV " + x.cmc) + (x.note ? " · " + esc(x.note) : "") + "</small></span><select aria-label='Tipo de " + esc(x.name) + "'>" + opts + "</select>";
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
  function peek(src) {
    if (!src) return;
    var d = el("div", "cardpeek", '<img alt="" src="' + esc(src) + '">');
    d.addEventListener("click", function () { d.remove(); });
    document.body.appendChild(d);
  }

  // ================================================================ install
  var deferred = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; $("installBtn").classList.remove("hidden"); });
  var isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (isIos && !standalone) $("installBtn").classList.remove("hidden");
  $("installBtn").addEventListener("click", function () {
    if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; $("installBtn").classList.add("hidden"); }); }
    else alert("Para instalar en iPhone o iPad: toca el botón Compartir de Safari y luego «Agregar a pantalla de inicio».");
  });
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // ================================================================ start
  renderSaved();
  show("import");
})();
