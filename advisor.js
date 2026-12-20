/* Grimorio de Maná: deck advisor. Reads the role and theme tags that
 * deck.js puts on each card and works out what the deck is trying to do,
 * how much mana that plan needs, and which ramp fits it. Numbers follow the
 * usual Commander build guide: 37-38 lands, 10-11 ramp, 12+ card draw,
 * about 10 interaction plus 2-4 board wipes, 3-4 ways to win. */
(function (root) {
  "use strict";

  var THEMES = {
    tokens:    { name: "Fichas", plan: "llenar la mesa de fichas y ganar a lo ancho", hunger: 0 },
    counters:  { name: "Contadores +1/+1", plan: "hacer crecer tus criaturas con contadores", hunger: 0 },
    spells:    { name: "Hechizos", plan: "encadenar instantáneos y conjuros baratos", hunger: -1 },
    artifacts: { name: "Artefactos", plan: "acumular artefactos y sacarles valor", hunger: 0 },
    enchant:   { name: "Encantamientos", plan: "jugar encantamientos y robar con ellos", hunger: 0 },
    voltron:   { name: "Voltron", plan: "equipar y encantar a una criatura (casi siempre tu comandante) hasta ganar por daño de comandante", hunger: 1 },
    sacrifice: { name: "Aristócratas", plan: "sacrificar criaturas para drenar y sacar valor", hunger: 0 },
    graveyard: { name: "Cementerio", plan: "llenar el cementerio y reutilizar lo que muere", hunger: 0 },
    lifegain:  { name: "Ganar vida", plan: "ganar vida y convertirla en ventaja", hunger: 0 },
    blink:     { name: "Parpadeo", plan: "sacar y devolver criaturas para repetir sus efectos al entrar", hunger: 0 },
    landfall:  { name: "Landfall", plan: "jugar muchas tierras por turno y disparar efectos de landfall", hunger: 1 },
    dice:      { name: "Dados", plan: "tirar dados para generar fichas y valor", hunger: 1 },
    bigmana:   { name: "Maná grande", plan: "llegar a mucho maná para hechizos X y amenazas caras", hunger: 2 },
    wheels:    { name: "Robo y wheels", plan: "vaciar la mano rápido y recargarla con robo masivo", hunger: 0 },
    tribal:    { name: "Tribal", plan: "", hunger: 0 }
  };

  // Ramp the advisor can suggest. c = colors needed, k = kind, f = themes it fits.
  // No Game Changers, so suggestions keep a deck in Bracket 3 or below.
  var POOL = [
    { n: "Sol Ring", c: "", mv: 1, k: "rock", f: ["artifacts", "voltron", "bigmana", "dice"] },
    { n: "Arcane Signet", c: "", mv: 2, k: "rock", f: ["artifacts", "voltron"] },
    { n: "Fellwar Stone", c: "", mv: 2, k: "rock", f: ["artifacts"] },
    { n: "Mind Stone", c: "", mv: 2, k: "rock", f: ["artifacts", "spells"] },
    { n: "Thought Vessel", c: "", mv: 2, k: "rock", f: ["artifacts", "wheels"] },
    { n: "Wayfarer's Bauble", c: "", mv: 1, k: "growth", f: ["landfall", "artifacts"] },
    { n: "Everflowing Chalice", c: "", mv: 2, k: "rock", f: ["artifacts", "counters"] },
    { n: "Commander's Sphere", c: "", mv: 3, k: "rock", f: ["artifacts", "sacrifice"] },
    { n: "Burnished Hart", c: "", mv: 3, k: "growth", f: ["blink", "landfall", "sacrifice"] },
    { n: "Solemn Simulacrum", c: "", mv: 4, k: "growth", f: ["blink", "sacrifice", "graveyard"] },
    { n: "Thran Dynamo", c: "", mv: 4, k: "rock", f: ["bigmana", "artifacts"] },
    { n: "Gilded Lotus", c: "", mv: 5, k: "rock", f: ["bigmana"] },
    { n: "Ashnod's Altar", c: "", mv: 3, k: "rock", f: ["sacrifice", "tokens"] },
    { n: "Herald's Horn", c: "", mv: 3, k: "reducer", f: ["tribal"] },
    { n: "Urza's Incubator", c: "", mv: 3, k: "reducer", f: ["tribal"] },
    { n: "Llanowar Elves", c: "G", mv: 1, k: "dork", f: ["tribal:Elf", "counters", "tokens"] },
    { n: "Elvish Mystic", c: "G", mv: 1, k: "dork", f: ["tribal:Elf", "counters"] },
    { n: "Birds of Paradise", c: "G", mv: 1, k: "dork", f: ["counters", "voltron"] },
    { n: "Utopia Sprawl", c: "G", mv: 1, k: "aura", f: ["enchant", "voltron"] },
    { n: "Wild Growth", c: "G", mv: 1, k: "aura", f: ["enchant", "voltron"] },
    { n: "Exploration", c: "G", mv: 1, k: "extraland", f: ["landfall", "enchant"] },
    { n: "Nature's Lore", c: "G", mv: 2, k: "growth", f: ["landfall", "spells"] },
    { n: "Three Visits", c: "G", mv: 2, k: "growth", f: ["landfall", "spells"] },
    { n: "Farseek", c: "G", mv: 2, k: "growth", f: ["landfall"] },
    { n: "Rampant Growth", c: "G", mv: 2, k: "growth", f: ["landfall"] },
    { n: "Sakura-Tribe Elder", c: "G", mv: 2, k: "growth", f: ["sacrifice", "landfall", "graveyard"] },
    { n: "Fertile Ground", c: "G", mv: 2, k: "aura", f: ["enchant"] },
    { n: "Dryad of the Ilysian Grove", c: "G", mv: 3, k: "extraland", f: ["landfall", "enchant"] },
    { n: "Azusa, Lost but Seeking", c: "G", mv: 3, k: "extraland", f: ["landfall"] },
    { n: "Tireless Provisioner", c: "G", mv: 3, k: "treasure", f: ["dice", "landfall", "tokens", "sacrifice"] },
    { n: "Wood Elves", c: "G", mv: 3, k: "growth", f: ["blink", "tribal:Elf", "landfall"] },
    { n: "Cultivate", c: "G", mv: 3, k: "cultivate", f: ["landfall"] },
    { n: "Kodama's Reach", c: "G", mv: 3, k: "cultivate", f: ["landfall"] },
    { n: "Skyshroud Claim", c: "G", mv: 4, k: "cultivate", f: ["landfall", "bigmana"] },
    { n: "Zendikar Resurgent", c: "G", mv: 7, k: "doubler", f: ["bigmana", "spells"] },
    { n: "Knight of the White Orchid", c: "W", mv: 2, k: "growth", f: ["landfall", "blink"] },
    { n: "Archaeomancer's Map", c: "W", mv: 3, k: "growth", f: ["landfall", "artifacts"] },
    { n: "Pearl Medallion", c: "W", mv: 2, k: "reducer", f: ["spells", "artifacts", "enchant"] },
    { n: "Sapphire Medallion", c: "U", mv: 2, k: "reducer", f: ["spells", "artifacts"] },
    { n: "Jet Medallion", c: "B", mv: 2, k: "reducer", f: ["spells", "artifacts"] },
    { n: "Dark Ritual", c: "B", mv: 1, k: "ritual", f: ["spells", "voltron"] },
    { n: "Black Market Connections", c: "B", mv: 3, k: "treasure", f: ["dice", "tokens", "sacrifice"] },
    { n: "Pitiless Plunderer", c: "B", mv: 4, k: "treasure", f: ["dice", "sacrifice", "tokens"] },
    { n: "Crypt Ghast", c: "B", mv: 4, k: "doubler", f: ["bigmana"] },
    { n: "Ruby Medallion", c: "R", mv: 2, k: "reducer", f: ["spells", "artifacts"] },
    { n: "Professional Face-Breaker", c: "R", mv: 3, k: "treasure", f: ["dice", "tokens", "voltron"] },
    { n: "Storm-Kiln Artist", c: "R", mv: 4, k: "treasure", f: ["dice", "spells"] },
    { n: "Big Score", c: "R", mv: 4, k: "treasure", f: ["dice", "spells", "wheels", "artifacts"] },
    { n: "Unexpected Windfall", c: "R", mv: 4, k: "treasure", f: ["dice", "spells", "wheels", "artifacts"] },
    { n: "Goldspan Dragon", c: "R", mv: 5, k: "treasure", f: ["dice", "bigmana", "spells"] },
    { n: "Emerald Medallion", c: "G", mv: 2, k: "reducer", f: ["spells", "artifacts"] }
  ];
  var PAIRS = {
    WU: ["Azorius Signet", "Talisman of Progress"], UB: ["Dimir Signet", "Talisman of Dominance"],
    BR: ["Rakdos Signet", "Talisman of Indulgence"], RG: ["Gruul Signet", "Talisman of Impulse"],
    WG: ["Selesnya Signet", "Talisman of Unity"], WB: ["Orzhov Signet", "Talisman of Hierarchy"],
    UR: ["Izzet Signet", "Talisman of Creativity"], BG: ["Golgari Signet", "Talisman of Resilience"],
    WR: ["Boros Signet", "Talisman of Conviction"], UG: ["Simic Signet", "Talisman of Curiosity"]
  };
  var KIND_ES = { rock: "roca", dork: "criatura de maná", growth: "busca tierra", cultivate: "busca 2 tierras", aura: "aura de tierra",
                  extraland: "tierra extra por turno", treasure: "tesoros", reducer: "reduce costes", ritual: "ritual", doubler: "duplica maná" };

  var LANDS = ["land", "tapland", "fetch"], RAMP = ["sol", "dork", "rock", "growth", "cultivate"];
  function has(x, t) { return (x.tags || []).indexOf(t) >= 0; }
  function q(x) { return x.qty || 1; }
  function names(list, n) { return list.slice(0, n || 4).map(function (x) { return x.name; }); }

  // Tags for the commander, read again from its stored text when possible.
  function cmdTags(c, D) {
    if (!c) return [];
    if (c.tags) return c.tags;
    if (c.text && D && D.tagCard) return D.tagCard({ oracle_text: c.text, type_line: c.type || "", mana_cost: "", cmc: c.cmc });
    return [];
  }

  function analyze(model, s, D) {
    var cmd = (model.commanderCards || [])[0];
    var cmdText = (model.commanderCards || []).map(function (c) { return c.text || ""; }).join("\n");
    var ct = [];
    (model.commanderCards || []).forEach(function (c) { ct = ct.concat(cmdTags(c, D)); });
    var nonland = model.cards.filter(function (x) { return LANDS.indexOf(x.kind) < 0; });
    var tagged = nonland.length && nonland.every(function (x) { return x.tags; });
    function count(t) { return nonland.reduce(function (a, x) { return a + (has(x, t) ? q(x) : 0); }, 0); }
    function withTag(t) { return nonland.filter(function (x) { return has(x, t); }).sort(function (a, b) { return b.cmc - a.cmc; }); }
    function typeCount(re) { return nonland.reduce(function (a, x) { return a + (re.test(x.type || "") ? q(x) : 0); }, 0); }

    // ---------------------------------------------------- themes
    var score = {};
    ["tokens", "counters", "spells", "artifacts", "enchant", "voltron", "sacrifice", "graveyard", "lifegain", "blink", "landfall"].forEach(function (t) {
      score[t] = count(t) + (ct.indexOf(t) >= 0 ? 8 : 0);
    });
    score.spells += Math.round(typeCount(/\b(Instant|Sorcery)\b/) * 0.4) - 4;
    score.artifacts += Math.round(typeCount(/\bArtifact\b/) * 0.4) - 3;
    score.enchant += Math.round(typeCount(/\bEnchantment\b/) * 0.3) - 2;
    score.voltron += /equipped|enchanted|Aura|Equipment|commander damage/i.test(cmdText) ? 6 : 0;
    score.landfall += count("extraland") * 2;
    score.dice = count("dice") + (ct.indexOf("dice") >= 0 ? 10 : 0);
    var wheels = nonland.reduce(function (a, x) { return a + (x.kind === "wheel" ? q(x) : 0); }, 0);
    score.wheels = wheels * 3 + (/draws? (?:a|that many|cards?)|discard/i.test(cmdText) ? 5 : 0);
    var xs = count("xspell"), topEnd = s.top || 0;
    score.bigmana = xs * 2 + Math.max(0, topEnd - 6) + (ct.indexOf("xspell") >= 0 || ct.indexOf("sink") >= 0 ? 4 : 0);
    // Tribal: the most common creature type, if there are a lot of them.
    var sub = {};
    nonland.forEach(function (x) { (x.sub || []).forEach(function (t) { sub[t] = (sub[t] || 0) + q(x); }); });
    var tribe = Object.keys(sub).sort(function (a, b) { return sub[b] - sub[a]; })[0];
    var tribeN = tribe ? sub[tribe] : 0;
    var cmdTribe = tribe && (new RegExp("\\b" + tribe + "s?\\b", "i").test(cmdText));
    score.tribal = tribeN >= 10 ? tribeN + (cmdTribe ? 10 : 0) : 0;

    if (typeof process !== "undefined" && process.env.ADV_DEBUG) console.log(JSON.stringify(score));
    var ranked = Object.keys(score).filter(function (t) { return score[t] >= 10; }).sort(function (a, b) { return score[b] - score[a]; });
    var themes = ranked.slice(0, 1);
    if (ranked[1] && score[ranked[1]] >= 14 && score[ranked[1]] >= score[ranked[0]] * 0.45) themes.push(ranked[1]);
    var themeNames = themes.map(function (t) { return t === "tribal" ? "Tribal " + tribe : THEMES[t].name; });
    var planText = themes.length ? themes.map(function (t) {
      return t === "tribal" ? "jugar muchas criaturas de tipo " + tribe + " que se potencian entre sí" : THEMES[t].plan;
    }).join(", y ") : "jugar cartas de valor y adaptarte a la mesa (midrange)";

    // ---------------------------------------------------- mana hunger
    var sinks = withTag("sink"), xspells = withTag("xspell"), equips = withTag("equip");
    var cmdSink = ct.indexOf("sink") >= 0 || ct.indexOf("xspell") >= 0;
    var cmdMv = s.commander || 4;
    var avg = s.avg || 0;
    var h = 0, why = [];
    h += Math.max(0, (avg - 2.4) * 22);
    if (avg >= 3.4) why.push("coste promedio alto (" + avg.toFixed(2).replace(".", ",") + ")");
    else if (avg <= 2.8) why.push("coste promedio bajo (" + avg.toFixed(2).replace(".", ",") + ")");
    if (cmdSink) { h += 18; why.push("tu comandante tiene una habilidad que gasta maná"); }
    if (cmdMv >= 5) { h += (cmdMv - 4) * 6; why.push("tu comandante cuesta " + cmdMv); }
    var sinkN = sinks.length + xspells.length;
    h += Math.min(30, sinks.length * 3 + xspells.length * 4);
    if (sinkN >= 5) why.push(sinkN + " cartas que piden maná extra (habilidades activadas o X)");
    h += Math.min(10, equips.length * 2);
    if (equips.length >= 4) why.push(equips.length + " equipos que hay que pagar para equipar");
    h += Math.min(14, Math.max(0, topEnd - 4) * 2);
    if (topEnd >= 8) why.push(topEnd + " cartas de coste 6 o más");
    themes.forEach(function (t) { h += THEMES[t].hunger * 8; });
    h = Math.max(0, Math.min(100, Math.round(h)));
    var level = h < 30 ? "low" : h < 55 ? "mid" : h < 75 ? "high" : "max";
    var LEVEL_ES = { low: "Baja", mid: "Media", high: "Alta", max: "Muy alta" };

    // ---------------------------------------------------- ramp
    var dedicated = s.ramp || 0;
    var hidden = nonland.filter(function (x) {
      return RAMP.indexOf(x.kind) < 0 && (has(x, "treasure") || has(x, "reducer") || has(x, "extraland") || has(x, "doubler") || has(x, "ritual"));
    });
    var hiddenN = hidden.reduce(function (a, x) { return a + q(x); }, 0);
    var target = 10;
    if (avg >= 3.4) target++;
    if (avg >= 3.8) target++;
    if (avg && avg <= 2.6) target--;
    if (cmdMv >= 5) target++;
    if (cmdMv >= 6) target++;
    if (level === "high") target++;
    if (level === "max") target += 2;
    if (level === "low" && avg < 3) target--;
    if (themes.indexOf("landfall") >= 0) target++;
    target = Math.max(7, Math.min(14, target));
    var effective = dedicated + Math.round(hiddenN * 0.5);

    // ---------------------------------------------------- suggestions
    var colors = s.colors || "";
    var inDeck = {};
    model.cards.concat(model.commanderCards || []).forEach(function (x) { inDeck[(x.name || "").toLowerCase().split(" // ")[0]] = 1; });
    var pool = POOL.slice();
    for (var i = 0; i < colors.length; i++) for (var j = i + 1; j < colors.length; j++) {
      var key = colors[i] + colors[j], pr = PAIRS[key];
      if (pr) pr.forEach(function (n) { pool.push({ n: n, c: key, mv: 2, k: "rock", f: ["artifacts"] }); });
    }
    var wantLand = themes.indexOf("landfall") >= 0;
    var sugg = pool.filter(function (p) {
      if (inDeck[p.n.toLowerCase()]) return false;
      for (var k = 0; k < p.c.length; k++) if (colors.indexOf(p.c[k]) < 0) return false;
      if (p.n === "Herald's Horn" || p.n === "Urza's Incubator") return themes.indexOf("tribal") >= 0;
      if (p.k === "doubler" || p.n === "Gilded Lotus" || p.n === "Thran Dynamo") return level === "high" || level === "max" || themes.indexOf("bigmana") >= 0;
      if (p.k === "reducer" && /Medallion/.test(p.n)) return themes.indexOf("spells") >= 0 || themes.indexOf("artifacts") >= 0;
      if (p.k === "ritual") return themes.indexOf("spells") >= 0;
      return true;
    }).map(function (p) {
      var sc = 0, fit = [];
      p.f.forEach(function (f) {
        var t = f.split(":")[0], need = f.split(":")[1];
        if (themes.indexOf(t) >= 0 && (!need || need === tribe)) { sc += 4; fit.push(t === "tribal" ? "Tribal " + tribe : THEMES[t].name); }
      });
      sc += 4 - Math.min(4, p.mv);
      if (wantLand && /growth|cultivate|extraland/.test(p.k)) sc += 2;
      if (level === "low" && p.mv >= 4) sc -= 3;
      if (p.c.length) sc += 0.5;
      return { name: p.n, mv: p.mv, kind: KIND_ES[p.k] || p.k, fit: fit, score: sc };
    }).sort(function (a, b) { return b.score - a.score || a.mv - b.mv; });
    var perKind = {}, medal = 0;
    sugg = sugg.filter(function (p) {
      if (/Medallion/.test(p.name) && medal++ >= 1) return false;
      perKind[p.kind] = (perKind[p.kind] || 0) + 1;
      return perKind[p.kind] <= 2;
    }).slice(0, 6);

    // ---------------------------------------------------- deck health
    var removal = count("removal"), counter = count("counter"), wipe = count("wipe");
    var interaction = nonland.reduce(function (a, x) { return a + (has(x, "removal") || has(x, "counter") || has(x, "wipe") ? q(x) : 0); }, 0);
    var finishers = withTag("finisher");
    var protect = count("protect");
    var keyMana = [];
    if (cmdSink && cmd) keyMana.push(cmd.name);
    xspells.concat(sinks).forEach(function (x) { if (keyMana.indexOf(x.name) < 0 && keyMana.length < 5) keyMana.push(x.name); });

    return {
      tagged: tagged, themes: themes, themeNames: themeNames, plan: planText, tribe: tribe,
      hunger: h, level: level, levelName: LEVEL_ES[level], why: why, keyMana: keyMana, cmdSink: cmdSink,
      ramp: { dedicated: dedicated, hidden: names(hidden, 5), hiddenN: hiddenN, effective: effective, target: target },
      sugg: sugg,
      interaction: interaction, removal: removal, counter: counter, wipe: wipe, protect: protect,
      finishers: names(finishers, 4), finisherN: finishers.length, wheels: wheels,
      combatPlan: themes.some(function (t) { return ["tokens", "voltron", "counters", "tribal", "landfall"].indexOf(t) >= 0; })
    };
  }

  var api = { analyze: analyze, THEMES: THEMES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Advisor = api;
})(typeof self !== "undefined" ? self : this);

/* ---------------------------------------------------------------- deck advice
 * Card-level suggestions that are not about mana: swaps, engine, interaction,
 * protection, card draw, curve and bracket. Uses EDHREC's public data for
 * the commander (what thousands of real decks play) when it is available. */
(function (root) {
  "use strict";
  var A = root.Advisor || (typeof module !== "undefined" && module.exports);

  function slug(name) {
    return name.split(" // ")[0].toLowerCase().replace(/[',.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }
  function edhUrl(names) {
    var s = names.map(slug);
    return "https://json.edhrec.com/pages/commanders/" + (s.length > 1 ? s.slice().sort().join("-") : s[0]) + ".json";
  }
  /* Returns {decks, themes:[{name,count}], cards:{lowername:{name,incl,syn,list}}} */
  function fetchEdhrec(names, fetchFn) {
    var f = fetchFn || (typeof fetch !== "undefined" ? fetch.bind(root) : null);
    function get(url) {
      return f(url, { headers: { Accept: "application/json" } }).then(function (r) {
        if (!r.ok) throw new Error("EDHREC " + r.status); return r.json();
      });
    }
    var p = get(edhUrl(names));
    if (names.length > 1) p = p.catch(function () { return get(edhUrl([names[0]])); });
    return p.then(function (d) {
      var j = (d.container || {}).json_dict || {};
      var total = (j.card && j.card.num_decks) || 0;
      var out = { decks: total, themes: [], cards: {} };
      (Array.isArray(d.tag_counts) ? d.tag_counts : []).slice(0, 5).forEach(function (t) { out.themes.push({ name: t.value, count: t.count }); });
      (j.cardlists || []).forEach(function (l) {
        if (/^(newcards|topcards|highliftcards|lands|basics?)$/.test(l.tag || "")) return;
        (l.cardviews || []).forEach(function (c) {
          var k = c.name.toLowerCase();
          if (out.cards[k]) return;
          var incl = c.potential_decks ? c.num_decks / c.potential_decks : 0;
          out.cards[k] = { name: c.name, incl: incl, syn: c.synergy || 0, list: l.header || "" };
        });
      });
      return out;
    });
  }

  var LANDS = ["land", "tapland", "fetch"], RAMP = ["sol", "dork", "rock", "growth", "cultivate"],
      DRAW = ["cantrip", "draw2", "draw3", "engine", "value", "wheel"];
  function role(x, themes) {
    if (LANDS.indexOf(x.kind) >= 0) return "land";
    if (RAMP.indexOf(x.kind) >= 0) return "ramp";
    var t = x.tags || [];
    if (t.indexOf("wipe") >= 0) return "wipe";
    if (t.indexOf("removal") >= 0 || t.indexOf("counter") >= 0) return "interaction";
    if (DRAW.indexOf(x.kind) >= 0) return "draw";
    if (t.indexOf("protect") >= 0) return "protect";
    for (var i = 0; i < themes.length; i++) if (t.indexOf(themes[i]) >= 0) return "engine";
    if (themes.indexOf("tribal") >= 0) return "engine";
    return "other";
  }
  var ROLE_ES = { ramp: "ramp", draw: "robo", interaction: "interacción", wipe: "barrido", protect: "protección", engine: "motor del mazo", other: "otra función", land: "tierra" };
  function pctS(x) { return Math.round(x * 100) + "%"; }

  /* model: deck, an: Advisor.analyze result, edh: fetchEdhrec result or null,
   * pool: {lowername: cardEntry} for EDHREC cards looked up on Scryfall. */
  function deckAdvice(model, an, edh, pool) {
    pool = pool || {};
    var themes = an.themes || [];
    var cmd = (model.commanderCards || []).map(function (c) { return c.name; });
    var cards = model.cards.filter(function (x) { return LANDS.indexOf(x.kind) < 0; });
    var inDeck = {};
    model.cards.concat(model.commanderCards || []).forEach(function (x) { inDeck[x.name.toLowerCase()] = 1; inDeck[x.name.split(" // ")[0].toLowerCase()] = 1; });
    var gcN = model.cards.concat(model.commanderCards || []).filter(function (x) { return x.gc; }).length;
    var tutors = cards.filter(function (x) { return (x.tags || []).indexOf("tutor") >= 0; }).length;
    var tips = [];
    function add(level, ic, title, text, list) { tips.push({ level: level, ic: ic, title: title, text: text, cards: list || [] }); }

    // EDHREC rating of each card in the deck
    function rate(x) {
      var e = edh && (edh.cards[x.name.toLowerCase()] || edh.cards[x.name.split(" // ")[0].toLowerCase()]);
      var themed = (x.tags || []).some(function (t) { return themes.indexOf(t) >= 0; });
      return { x: x, e: e, incl: e ? e.incl : 0, syn: e ? e.syn : 0, themed: themed, role: role(x, themes),
               score: (e ? e.incl + Math.max(0, e.syn) : 0) + (themed ? 0.12 : 0) };
    }
    var rated = cards.map(rate);

    // candidates EDHREC likes that the deck does not play
    var cands = [];
    if (edh) Object.keys(edh.cards).forEach(function (k) {
      var e = edh.cards[k];
      if (inDeck[k] || inDeck[k.split(" // ")[0]]) return;
      var c = pool[k];
      if (!c || LANDS.indexOf(c.kind) >= 0) return;
      if (c.gc && gcN >= 3) return;
      if ((c.tags || []).indexOf("tutor") >= 0 && tutors >= 4) return;
      cands.push({ e: e, c: c, role: role(c, themes), score: e.incl + Math.max(0, e.syn) });
    });
    cands.sort(function (a, b) { return b.score - a.score; });
    var used = {};
    function best(r, n, filter) {
      return cands.filter(function (o) { return !used[o.c.name] && (!r || o.role === r) && (!filter || filter(o)); }).slice(0, n || 3);
    }
    function chip(o) { used[o.c.name] = 1; return { name: o.c.name, note: "en " + pctS(o.e.incl) + " de los mazos" + (o.e.syn > 0.1 ? " · sinergia alta" : ""), img: o.c.img }; }

    // ---- reading: how the community plays this commander
    if (edh && edh.themes.length) add("info", "eye", "Cómo se juega " + cmd[0],
      "En " + edh.decks.toLocaleString("es-CL") + " mazos de EDHREC, los temas más comunes con tu comandante son <b>" + edh.themes.slice(0, 3).map(function (t) { return t.name; }).join(", ") + "</b>. " +
      "Leí tu lista como <b>" + (an.themeNames.length ? an.themeNames.join(" + ") : "midrange") + "</b>.");

    // ---- swaps: weakest cards for the deck vs. proven cards with the same job
    var solid = edh && edh.decks >= 300;
    if (edh && !solid) add("info", "eye", "Pocos datos de tu comandante",
      "EDHREC tiene solo " + edh.decks + " mazos con tu comandante, así que sus recomendaciones son menos confiables. No te sugiero cambios carta por carta; las cartas de abajo son ideas para revisar.");
    if (solid) {
      var weak = rated.filter(function (r) { return r.role !== "ramp" && r.score < 0.12 && !r.x.gc; })
                      .sort(function (a, b) { return a.score - b.score || b.x.cmc - a.x.cmc; });
      var swaps = [];
      weak.forEach(function (w) {
        if (swaps.length >= 6) return;
        var o = best(w.role === "other" ? "engine" : w.role, 1, function (o) { return o.score > w.score + 0.15 && o.c.cmc <= w.x.cmc + 1; })[0] ||
                (w.role === "other" ? best(null, 1, function (o) { return o.score > w.score + 0.2 && o.c.cmc <= w.x.cmc + 1 && o.role !== "ramp"; })[0] : null);
        if (!o) return;
        used[o.c.name] = 1;
        swaps.push({ out: w.x.name, outNote: (w.e ? "en " + pctS(w.incl) + " de los mazos" : "casi nadie la juega con tu comandante"),
                     inn: o.c.name, inNote: "en " + pctS(o.e.incl) + " de los mazos" + (o.e.syn > 0.1 ? ", sinergia alta" : ""), role: ROLE_ES[o.role] || "", img: o.c.img });
      });
      if (swaps.length) tips.push({ level: "warn", ic: "cycle", title: "Cambios sugeridos",
        text: "Estas cartas aportan poco a tu plan comparadas con lo que juegan los mazos de tu comandante. Cada cambio mantiene la función (y un coste parecido).", swaps: swaps });
    }

    // ---- engine: enough pieces of the main theme
    if (themes.length) {
      var th = themes[0], name = an.themeNames[0];
      var pieces = cards.filter(function (x) {
        var t = x.tags || [];
        if (th === "tribal") return (x.sub || []).indexOf(an.tribe) >= 0;
        if (th === "bigmana") return t.indexOf("xspell") >= 0 || t.indexOf("sink") >= 0 || x.cmc >= 6 || t.indexOf("doubler") >= 0;
        if (th === "wheels") return x.kind === "wheel" || t.indexOf("draw") >= 0;
        return t.indexOf(th) >= 0;
      }).length;
      var eng = best("engine", 4);
      if (pieces < 18) add(pieces < 12 ? "warn" : "info", "sparkle", "Refuerza el motor: " + name,
        "Tienes <b>" + pieces + "</b> cartas que empujan tu plan principal. Un mazo enfocado suele tener entre 20 y 30: más piezas del motor hacen que el mazo haga lo mismo casi todas las partidas.", eng.map(chip));
      else add("good", "sparkle", "Motor sólido: " + name, "Tienes <b>" + pieces + "</b> cartas que empujan tu plan principal. Buen nivel de foco." + (eng.length ? " Si quieres más, estas son las más jugadas que te faltan:" : ""), eng.slice(0, 3).map(chip));
    } else {
      add("info", "sparkle", "Sin un plan claro", "No encontré un tema dominante en tu lista. Los mazos con un motor claro (20 o más cartas que se potencian entre sí) ganan más seguido." +
        (edh && edh.themes.length ? " Con tu comandante, lo más común es <b>" + edh.themes[0].name + "</b>." : ""), best("engine", 4).map(chip));
    }

    // ---- card draw
    var drawN = cards.filter(function (x) { return DRAW.indexOf(x.kind) >= 0; }).length;
    if (drawN < 10) add(drawN < 7 ? "warn" : "info", "draw", "Más ventaja de cartas",
      "Tienes <b>" + drawN + "</b> " + (drawN === 1 ? "carta" : "cartas") + " de robo. La guía recomienda 12 o más que roben más de una carta (unas 8 baratas y 4 caras). Es lo que más ayuda a que el mazo no se quede sin gasolina.", best("draw", 4).map(chip));

    // ---- interaction and wipes
    var inter = an.interaction;
    if (inter < 8) add(inter < 6 ? "bad" : "warn", "alert", "Poca interacción",
      "Detecté <b>" + inter + "</b> cartas para responder (" + an.removal + " de remoción, " + an.counter + " contrahechizos, " + an.wipe + " barridos). Lo recomendado son unas 10. Prefiere las baratas e instantáneas.", best("interaction", 4).map(chip));
    if (!an.wipe) add("info", "alert", "Sin barridos de mesa",
      "No tienes barridos. Uno a tres te salvan cuando otro jugador se escapa." + (themes.indexOf("tokens") >= 0 || themes.indexOf("voltron") >= 0 ? " Como tu mazo depende de su mesa, elige barridos que no te dañen tanto (o que dejen vivo a tu comandante)." : ""), best("wipe", 3).map(chip));
    else if (an.wipe > 4) add("info", "alert", "Muchos barridos", "Tienes " + an.wipe + " barridos. Con más de 4 sueles destruir tu propio plan; considera cambiar alguno por remoción puntual.");

    // ---- protection when the commander is the plan
    var protN = cards.filter(function (x) { return (x.tags || []).indexOf("protect") >= 0 || /Boots|Greaves|Shroud|Hexproof|Heroic Intervention|Teferi's Protection/i.test(x.name); }).length;
    if ((themes.indexOf("voltron") >= 0 || an.cmdSink) && protN < 4) add("warn", "lock", "Protege a tu comandante",
      "Tu plan pasa por tu comandante y solo tienes <b>" + protN + "</b> " + (protN === 1 ? "carta" : "cartas") + " para protegerlo. Lo habitual en estos mazos son 4 a 6 (botas, escudos, contrahechizos o hechizos que den indestructible).", best("protect", 3).map(chip));

    // ---- ways to win
    if (!an.combatPlan && an.finisherN < 2) add("info", "crown", "¿Cómo cierras la partida?",
      "Encontré " + (an.finisherN ? "solo <b>" + an.finishers.join(", ") + "</b>" : "pocas cartas") + " que cierren la partida. Lo ideal son 3 o 4 formas claras de ganar con tu mesa normal.");

    // ---- curve
    var heavy = rated.filter(function (r) { return r.x.cmc >= 6; }).sort(function (a, b) { return a.score - b.score; });
    if (heavy.length > 8) add("warn", "chart", "Recorta el tope de la curva",
      "Tienes <b>" + heavy.length + "</b> cartas de coste 6 o más. La guía sugiere quedarte con 3 o 4 realmente decisivas. Las que menos aportan" + (edh ? " según los mazos de tu comandante" : "") + ": <b>" + heavy.slice(0, 4).map(function (r) { return r.x.name; }).join(", ") + "</b>.");

    // ---- bracket
    var br = gcN > 3 ? 4 : gcN > 0 ? 3 : 2;
    add(gcN > 3 || tutors > 5 ? "warn" : "info", "book", "Nivel de poder (bracket)",
      "Tienes <b>" + gcN + "</b> " + (gcN === 1 ? "Game Changer" : "Game Changers") + " y <b>" + tutors + "</b> " + (tutors === 1 ? "tutor" : "tutores") + ". Eso te ubica en <b>bracket " + br + "</b>" + (br === 2 ? " o menos" : " o más") +
      (gcN > 3 ? ". Para jugar en bracket 3, deja máximo 3 Game Changers." : gcN === 0 ? ". Si tu mesa juega bracket 3, puedes sumar hasta 3 Game Changers." : ".") +
      (tutors > 5 ? " Más de 5 tutores hace el mazo muy repetitivo para una mesa casual." : "") + " (Los combos y la destrucción masiva de tierras también suben el nivel; eso no lo reviso.)");

    var order = { bad: 0, warn: 1, info: 2, good: 3 };
    var first = tips.filter(function (t) { return t.title.indexOf("Cómo se juega") === 0; });
    var rest = tips.filter(function (t) { return first.indexOf(t) < 0; }).sort(function (x, y) { return order[x.level] - order[y.level]; });
    return first.concat(rest);
  }

  A.fetchEdhrec = fetchEdhrec;
  A.deckAdvice = deckAdvice;
  A.edhUrl = edhUrl;
})(typeof self !== "undefined" ? self : this);
