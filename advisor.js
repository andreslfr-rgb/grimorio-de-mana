var L = (typeof self !== "undefined" && self.L) || (function () { var f = function (s) { return s; }; f.dec = ","; f.lang = "es"; return f; })();
/* Grimorio de Maná: deck advisor. Reads the role and theme tags that
 * deck.js puts on each card and works out what the deck is trying to do,
 * how much mana that plan needs, and which ramp fits it. Numbers follow the
 * usual Commander build guide: 37-38 lands, 10-11 ramp, 12+ card draw,
 * about 10 interaction plus 2-4 board wipes, 3-4 ways to win. */
(function (root) {
  "use strict";

  var THEMES = {
    tokens:    { name: L("Fichas"), plan: L("llenar la mesa de fichas y ganar a lo ancho"), hunger: 0 },
    counters:  { name: L("Contadores +1/+1"), plan: L("hacer crecer tus criaturas con contadores"), hunger: 0 },
    spells:    { name: L("Hechizos"), plan: L("encadenar instantáneos y conjuros baratos"), hunger: -1 },
    artifacts: { name: L("Artefactos"), plan: L("acumular artefactos y sacarles valor"), hunger: 0 },
    enchant:   { name: L("Encantamientos"), plan: L("jugar encantamientos y robar con ellos"), hunger: 0 },
    voltron:   { name: "Voltron", plan: L("equipar y encantar a una criatura (casi siempre tu comandante) hasta ganar por daño de comandante"), hunger: 1 },
    sacrifice: { name: L("Aristócratas"), plan: L("sacrificar criaturas para drenar y sacar valor"), hunger: 0 },
    graveyard: { name: L("Cementerio"), plan: L("llenar el cementerio y reutilizar lo que muere"), hunger: 0 },
    lifegain:  { name: L("Ganar vida"), plan: L("ganar vida y convertirla en ventaja"), hunger: 0 },
    blink:     { name: L("Parpadeo"), plan: L("sacar y devolver criaturas para repetir sus efectos al entrar"), hunger: 0 },
    landfall:  { name: "Landfall", plan: L("jugar muchas tierras por turno y disparar efectos de landfall"), hunger: 1 },
    dice:      { name: L("Dados"), plan: L("tirar dados para generar fichas y valor"), hunger: 1 },
    bigmana:   { name: L("Maná grande"), plan: L("llegar a mucho maná para hechizos X y amenazas caras"), hunger: 2 },
    wheels:    { name: L("Robo y wheels"), plan: L("vaciar la mano rápido y recargarla con robo masivo"), hunger: 0 },
    tribal:    { name: "Tribal", plan: "", hunger: 0 },
    gotall:    { name: L("Ir a lo grande"), plan: "", hunger: 1 }
  };

  // Ramp the advisor can suggest. c = colors needed, k = kind, f = themes it fits.
  // No Game Changers, so suggestions keep a deck in Bracket 3 or below.
  var POOL = [
    { n: "Sol Ring", c: "", mv: 1, k: "rock", f: ["artifacts", "voltron", "bigmana", "dice", "gotall"] },
    { n: "Arcane Signet", c: "", mv: 2, k: "rock", f: ["artifacts", "voltron", "gotall"] },
    { n: "Talisman of Dominance", c: "UB", mv: 2, k: "rock", f: ["gotall"] },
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
  var KIND_ES = { rock: L("roca"), dork: L("criatura de maná"), growth: L("busca tierra"), cultivate: L("busca 2 tierras"), aura: L("aura de tierra"),
                  extraland: L("tierra extra por turno"), treasure: L("tesoros"), reducer: L("reduce costes"), ritual: "ritual", doubler: L("duplica maná") };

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
      return t === "tribal" ? L("jugar muchas criaturas de tipo ") + tribe + L(" que se potencian entre sí") : THEMES[t].plan;
    }).join(L(", y ")) : L("jugar cartas de valor y adaptarte a la mesa (midrange)");

    // ---------------------------------------------------- the commander's engine and the deck's real target
    // Some commanders exist to put one specific kind of card into play
    // (Jalira finds a nonlegendary creature, Kaalia drops one from hand).
    // When the deck plays only a handful of those cards, the whole list is
    // built around them: that is the plan, not "tokens" or "spells".
    var creatures = nonland.filter(function (x) { return /\bCreature\b/.test(x.type || ""); });
    var engine = null, m1;
    if ((m1 = /reveal cards from the top of your library until you reveal an? (nonlegendary )?(creature|artifact|permanent) card[^.]*\.\s*put (?:that card|it) onto the battlefield/i.exec(cmdText)))
      engine = { id: "reveal", nonleg: !!m1[1], what: m1[2] };
    else if ((m1 = /search your library for an? (nonlegendary )?creature card[^.]*put (?:it|that card) onto the battlefield/i.exec(cmdText)))
      engine = { id: "search", nonleg: !!m1[1], what: "creature" };
    else if ((m1 = /put an? (nonlegendary )?creature card from your hand onto the battlefield/i.exec(cmdText)))
      engine = { id: "hand", nonleg: !!m1[1], what: "creature", big: true };
    var payload = [];
    if (engine) {
      payload = creatures.filter(function (x) { return (!engine.nonleg || !x.legend) && (!engine.big || x.cmc >= 6); });
      engine.sac = /sacrifice another creature|sacrifice a creature/i.test(cmdText);
      engine.cmd = cmd ? cmd.name : L("tu comandante");
    }
    function isThreat(x) { return (x.pow != null && x.pow >= 7) || has(x, "finisher") || x.cmc >= 8; }
    var threats = creatures.filter(isThreat).sort(function (a, b) { return (b.pow || 0) - (a.pow || 0); });
    var sup = {
      copy: count("copy"), evasion: count("evasion"), haste: count("haste"),
      protect: nonland.reduce(function (a, x) { return a + (has(x, "protect") || has(x, "counter") ? q(x) : 0); }, 0),
      fodder: nonland.reduce(function (a, x) { return a + (has(x, "tokens") ? q(x) : 0); }, 0) +
              model.cards.reduce(function (a, x) { return a + (LANDS.indexOf(x.kind) >= 0 && has(x, "tokens") ? q(x) : 0); }, 0)
    };
    var helpers = sup.copy + sup.evasion + sup.haste;
    var goTall = (engine && payload.length >= 1 && payload.length <= 4 && payload.some(isThreat)) ||
                 (!engine && threats.length >= 1 && threats.length <= 3 && creatures.length <= 12 && helpers >= 6);
    var plan2 = null;
    if (goTall) {
      var main = (engine ? payload.filter(isThreat) : threats).sort(function (a, b) { return (b.pow || 0) - (a.pow || 0); });
      var star = main[0];
      plan2 = { engine: engine, payload: payload.map(function (x) { return x.name; }), threats: main.map(function (x) { return x.name; }),
                star: star.name, sup: sup, others: payload.filter(function (x) { return !isThreat(x); }).map(function (x) { return x.name; }) };
      themes = ["gotall"];
      themeNames = [L("Ir a lo grande: ") + star.name];
      var how = [];
      if (sup.copy) how.push(L("copiarla"));
      if (sup.haste) how.push(L("darle prisa"));
      if (sup.evasion) how.push(L("hacerla imbloqueable"));
      if (sup.protect >= 4) how.push(L("protegerla"));
      planText = (engine
        ? L("usar a ") + engine.cmd + L(" para poner en juego a ") + star.name + (payload.length === 1 ? L(" (la única carta que puede encontrar)") : L(" (es una de las ") + payload.length + L(" cartas que puede encontrar)"))
        : L("poner en juego una amenaza enorme, ") + star.name) +
        (how.length ? L(", y después ") + how.join(", ").replace(/, ([^,]*)$/, L(" y $1")) : "") + L(" para ganar en pocos golpes") +
        (engine && engine.sac && sup.fodder ? L(". Tus ") + sup.fodder + L(" cartas que crean fichas sirven como criaturas para sacrificar") : "");
    }

    // ---------------------------------------------------- mana hunger
    var sinks = withTag("sink"), xspells = withTag("xspell"), equips = withTag("equip");
    var cmdSink = ct.indexOf("sink") >= 0 || ct.indexOf("xspell") >= 0;
    var cmdMv = s.commander || 4;
    var avg = s.avg || 0;
    var h = 0, why = [];
    h += Math.max(0, (avg - 2.4) * 22);
    if (avg >= 3.4) why.push(L("coste promedio alto (") + avg.toFixed(2).replace(".", L.dec) + ")");
    else if (avg <= 2.8) why.push(L("coste promedio bajo (") + avg.toFixed(2).replace(".", L.dec) + ")");
    if (cmdSink) { h += 18; why.push(L("tu comandante tiene una habilidad que gasta maná")); }
    if (cmdMv >= 5) { h += (cmdMv - 4) * 6; why.push(L("tu comandante cuesta ") + cmdMv); }
    var sinkN = sinks.length + xspells.length;
    h += Math.min(30, sinks.length * 3 + xspells.length * 4);
    if (sinkN >= 5) why.push(sinkN + L(" cartas que piden maná extra (habilidades activadas o X)"));
    h += Math.min(10, equips.length * 2);
    if (equips.length >= 4) why.push(equips.length + L(" equipos que hay que pagar para equipar"));
    h += Math.min(14, Math.max(0, topEnd - 4) * 2);
    if (topEnd >= 8) why.push(topEnd + L(" cartas de coste 6 o más"));
    themes.forEach(function (t) { h += THEMES[t].hunger * 8; });
    h = Math.max(0, Math.min(100, Math.round(h)));
    var level = h < 30 ? "low" : h < 55 ? "mid" : h < 75 ? "high" : "max";
    var LEVEL_ES = { low: L("Baja"), mid: L("Media"), high: L("Alta"), max: L("Muy alta") };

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
    // ---------------------------------------------------- ways to win
    // A route is a payoff (what deals the damage) plus what feeds it.
    var everyone = nonland.concat((model.commanderCards || []).map(function (c) { return { name: c.name, tags: cmdTags(c, D), cmc: c.cmc || 0, kind: "spell", cmd: true }; }));
    function tagged2(t) { return everyone.filter(function (x) { return has(x, t); }).sort(function (a, b) { return (b.cmd ? 1 : 0) - (a.cmd ? 1 : 0) || b.cmc - a.cmc; }); }
    var wheelCards = nonland.filter(function (x) { return x.kind === "wheel"; });
    function uniq(list) { var seen = {}; return list.filter(function (x) { if (seen[x.name]) return false; seen[x.name] = 1; return true; }); }
    var ROUTES = [
      { id: "draw", title: "Daño cuando roban", pay: tagged2("drawpunish"), feed: uniq(wheelCards.concat(tagged2("groupdraw"))),
        how: "castigo por cada carta que roban tus oponentes", feedHow: "cartas que los hacen robar de golpe" },
      { id: "discard", title: "Pérdida de vida al descartar", pay: tagged2("discardpunish"), feed: uniq(wheelCards.concat(tagged2("discard"))),
        how: "castigo por cada carta que descartan", feedHow: "cartas que los obligan a descartar" },
      { id: "poison", title: "Veneno", pay: tagged2("poison"), feed: [],
        how: "10 contadores de veneno con infectar", feedHow: "" },
      { id: "drain", title: "Drenar vida", pay: tagged2("drain"), feed: tagged2("lifegain"),
        how: "pérdida de vida repetida", feedHow: "cartas que te dan vida para encadenar" },
      { id: "spells", title: "Daño con hechizos", pay: tagged2("spellburn"), feed: [],
        how: "daño por cada hechizo que lanzas", feedHow: "" },
      { id: "alt", title: "Victoria alternativa", pay: tagged2("altwin"), feed: [],
        how: "ganar la partida directamente", feedHow: "" },
      { id: "mill", title: "Moler la biblioteca", pay: tagged2("millwin"), feed: [],
        how: "vaciar la biblioteca de tus oponentes", feedHow: "" }
    ];
    var combatPay = uniq(withTag("finisher").filter(function (x) { return !has(x, "drain") && !has(x, "altwin") && !has(x, "poison"); }));
    var routes = ROUTES.filter(function (r) { return r.pay.length; }).map(function (r) {
      return { id: r.id, title: r.title, how: r.how, feedHow: r.feedHow, pay: names(r.pay, 6), payAll: names(r.pay, 99), payN: r.pay.length, feed: names(r.feed, 5), feedN: r.feed.length,
               strong: r.pay.length >= 2 || (r.pay.length >= 1 && r.feed.length >= 4) };
    });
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
      plan2: plan2, wins: routes, combatPay: names(combatPay, 5),
      combatPlan: themes.some(function (t) { return ["tokens", "voltron", "counters", "tribal", "landfall", "gotall"].indexOf(t) >= 0; })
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
      (Array.isArray(d.tag_counts) ? d.tag_counts : []).slice(0, 6).forEach(function (t) { out.themes.push({ name: t.value, slug: t.slug, count: t.count }); });
      (j.cardlists || []).forEach(function (l) {
        if (/^(newcards|lands|basics?)$/.test(l.tag || "")) return;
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
    if (themes.indexOf("gotall") >= 0 && (t.indexOf("copy") >= 0 || t.indexOf("evasion") >= 0 || t.indexOf("haste") >= 0)) return "engine";
    if (t.indexOf("protect") >= 0) return "protect";
    for (var i = 0; i < themes.length; i++) if (t.indexOf(themes[i]) >= 0) return "engine";
    if (themes.indexOf("tribal") >= 0) return "engine";
    return "other";
  }
  var ROLE_ES = { ramp: "ramp", draw: L("robo"), interaction: L("interacción"), wipe: L("barrido"), protect: L("protección"), engine: L("motor del mazo"), other: L("otra función"), land: L("tierra") };
  function pctS(x) { return Math.round(x * 100) + "%"; }

  /* model: deck, an: Advisor.analyze result, edh: fetchEdhrec result or null,
   * pool: {lowername: cardEntry} for EDHREC cards looked up on Scryfall. */
  // Commander brackets update, 14 December 2026.
  function names(list, n) { return list.slice(0, n || 4).map(function (x) { return x.name; }); }
  var GC_ADD = ["Griselbrand", "Sylvan Primordial", "Entomb", "Demonic Consultation", "Tainted Pact", "Displacer Kitten", "Mana Drain", "Mox Opal", "Mox Amber", "Gemstone Caverns"];
  var GC_REMOVE = ["Biorhythm", "Coalition Victory", "Consecrated Sphinx", "Panoptic Mirror"];
  var GC_FAST = ["Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond", "Mana Vault", "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum"];
  var EXTRA_TURNS = [];
  // Fast mana outside the Game Changers list (keeps a deck out of bracket 1 only).
  var FAST_MANA = ["Sol Ring", "Mana Crypt", "Jeweled Lotus", "Dark Ritual", "Lotus Petal", "Simian Spirit Guide", "Elvish Spirit Guide", "Mox Tantalite", "Chrome Mox", "Mana Vault", "Grim Monolith", "Cabal Ritual", "Rite of Flame", "Pyretic Ritual", "Desperate Ritual", "Seething Song", "Culling the Weak", "Mox Diamond", "Lion's Eye Diamond", "Ancient Tomb"];
  var MLD = ["Armageddon", "Ravages of War", "Catastrophe", "Decree of Annihilation", "Jokulhaups", "Obliterate", "Ruination", "Sunder", "Winter Orb", "Static Orb", "Back to Basics", "Blood Moon", "Magus of the Moon", "Epicenter", "Wildfire", "Burning of Xinye", "Destructive Force", "Devastation", "Boom // Bust", "Impending Disaster", "Global Ruin", "Tectonic Break", "Hokori, Dust Drinker", "Rising Waters", "Tangle Wire", "Contamination", "Infernal Darkness", "Stasis"];

  var MC = root.ManaCheck || (typeof require !== "undefined" ? require("./mana.js") : null);
  function money(v) { return "US$" + (v >= 100 ? Math.round(v) : v.toFixed(2).replace(".", L.dec)); }
  function deckAdvice(model, an, edh, pool, cb, ext) {
    pool = pool || {}; ext = ext || {};
    var themes = an.themes || [];
    var cmd = (model.commanderCards || []).map(function (c) { return c.name; });
    var cards = model.cards.filter(function (x) { return LANDS.indexOf(x.kind) < 0; });
    var inDeck = {};
    model.cards.concat(model.commanderCards || []).forEach(function (x) { inDeck[x.name.toLowerCase()] = 1; inDeck[x.name.split(" // ")[0].toLowerCase()] = 1; });
    // Game Changers as of the 14 December 2026 update (Scryfall may lag behind).
    var allCards = model.cards.concat(model.commanderCards || []);
    var gcList = allCards.filter(function (x) { return (x.gc || GC_ADD.indexOf(x.name) >= 0) && GC_REMOVE.indexOf(x.name) < 0; });
    var gcN = gcList.length;
    var fastGc = gcList.filter(function (x) { return GC_FAST.indexOf(x.name) >= 0; });
    var tutors = cards.filter(function (x) { return (x.tags || []).indexOf("tutor") >= 0; }).length;
    var tips = [];
    function add(level, ic, title, text, list) { tips.push({ level: level, ic: ic, title: title, text: text, cards: list || [] }); }

    // EDHREC rating of each card in the deck
    function rate(x) {
      var e = edh && (edh.cards[x.name.toLowerCase()] || edh.cards[x.name.split(" // ")[0].toLowerCase()]);
      var themed = (x.tags || []).some(function (t) { return themes.indexOf(t) >= 0 || (themes[0] === "gotall" && /^(copy|evasion|haste|protect|counter|tokens|tutor|actcheap)$/.test(t)); }) ||
                   (an.plan2 && an.plan2.payload.indexOf(x.name) >= 0);
      return { x: x, e: e, incl: e ? e.incl : 0, syn: e ? e.syn : 0, themed: themed, role: role(x, themes),
               score: (e ? e.incl + Math.max(0, e.syn) : 0) + (themed ? 0.12 : 0) };
    }
    var rated = cards.map(rate);

    // candidates EDHREC likes that the deck does not play
    var match = matchTheme(model, edh), mt = match && match[0].decks >= 40 ? match[0].page : null;
    var cands = [], keys = {};
    if (edh) Object.keys(edh.cards).forEach(function (k) { keys[k] = 1; });
    if (mt) Object.keys(mt.cards).forEach(function (k) { keys[k] = 1; });
    if (edh) Object.keys(keys).forEach(function (k) {
      var b = edh.cards[k], t = mt && mt.cards[k];
      var e = !b ? t : !t ? b : { name: b.name, incl: Math.max(b.incl, t.incl), syn: Math.max(b.syn, t.syn) };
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
    function chip(o) { used[o.c.name] = 1; return { name: o.c.name, note: L("en ") + pctS(o.e.incl) + L(" de los mazos") + (o.e.syn > 0.1 ? L(" · sinergia alta") : ""), img: o.c.img }; }

    // ---- reading: how the community plays this commander
    if (edh && edh.themes.length) add("info", "eye", L("Cómo se juega ") + cmd[0],
      L("En ") + edh.decks.toLocaleString(L("es-CL")) + L(" mazos de EDHREC, los temas más comunes con tu comandante son <b>") + edh.themes.slice(0, 3).map(function (t) { return t.name; }).join(", ") + "</b>. " +
      L("Leí tu lista como <b>") + (an.themeNames.length ? an.themeNames.join(" + ") : "midrange") + "</b>." +
      (match ? L(" Comparando cartas, tu lista se parece más a los mazos <b>«") + match[0].name + "»</b> (" + match[0].decks + L(" mazos)") +
        (match[0].hits.length ? L(", por cartas como ") + match[0].hits.slice(0, 3).join(", ") : "") + (mt ? L(". Uso esos mazos como referencia para las sugerencias.") : ".") : ""));
    if (tips.length) tips[tips.length - 1].pin = true;

    // ---- the plan built around the commander's engine (go tall)
    var P = an.plan2;
    if (P) {
      var S = P.sup;
      add("good", "crown", L("Plan: ir a lo grande con ") + P.star,
        L("Tu mazo no gana a lo ancho: ") + an.plan + L(". Lo que tienes para eso: <b>") + S.copy + L("</b> copias, <b>") + S.evasion + L("</b> de evasión, <b>") + S.haste + L("</b> de prisa, <b>") + S.protect + L("</b> de protección o contrahechizos") +
        (P.engine && P.engine.sac ? L(" y <b>") + S.fodder + L("</b> generadores de criaturas para sacrificar") : "") + ".");
      tips[tips.length - 1].pin = true;
      if (P.engine && P.others.length) add("warn", "alert", L("Criaturas que estorban a ") + P.engine.cmd.split(",")[0],
        P.engine.cmd.split(",")[0] + L(" puede revelar estas criaturas en vez de ") + P.star + ": <b>" + P.others.join(", ") + L("</b>. Cada una baja la probabilidad de encontrar tu amenaza. Considera cambiarlas por versiones legendarias o no criaturas."));
      if (P.engine && P.payload.length === 1) add("info", "lock", L("Plan de respaldo"),
        L("Tu comandante solo puede encontrar a <b>") + P.star + L("</b>. Si te la exilian o la roban, el motor se apaga. Una o dos amenazas de respaldo que tu comandante pueda revelar (o formas de recuperarla) hacen el plan más resistente."));
      var NEED = [
        ["copy", 3, L("Copias"), L("Copiar tu amenaza duplica el daño y te deja un respaldo si la eliminan.")],
        ["haste", 2, L("Prisa"), L("Con prisa atacas el mismo turno en que la pones en juego, antes de que respondan.")],
        ["evasion", 3, L("Evasión"), L("Una amenaza enorme que no se puede bloquear gana en uno o dos golpes.")],
        ["protect", 6, L("Protección"), L("Tu plan depende de una sola carta: protegerla (o contrarrestar la respuesta) es clave.")]
      ];
      if (P.engine && P.engine.sac) NEED.push(["fodder", 6, L("Criaturas para sacrificar"), P.engine.cmd.split(",")[0] + L(" pide sacrificar otra criatura: los generadores de fichas te dan material todos los turnos.")]);
      NEED.forEach(function (n) {
        if (S[n[0]] >= n[1]) return;
        var tag = n[0] === "fodder" ? "tokens" : n[0];
        var list = best(null, 3, function (o) { return (o.c.tags || []).indexOf(tag) >= 0 || (n[0] === "protect" && (o.c.tags || []).indexOf("counter") >= 0); });
        add("warn", n[0] === "protect" ? "lock" : n[0] === "haste" ? "flame" : n[0] === "evasion" ? "eye" : n[0] === "copy" ? "cycle" : "spell",
          n[2] + L(" para ") + P.star, L("Tienes <b>") + S[n[0]] + L("</b>; para este plan conviene tener ") + n[1] + L(" o más. ") + n[3], list.map(chip));
      });
    }

    // ---- swaps: weakest cards for the deck vs. proven cards with the same job
    var solid = edh && edh.decks >= 300;
    if (edh && !solid) add("info", "eye", L("Pocos datos de tu comandante"),
      L("EDHREC tiene solo ") + edh.decks + L(" mazos con tu comandante, así que sus recomendaciones son menos confiables. No te sugiero cambios carta por carta; las cartas de abajo son ideas para revisar."));
    if (solid) {
      // Never suggest cutting: ramp (the mana section handles it), Game
      // Changers, pieces of the plan, finishers, or cards that are staples
      // across all of Commander (top 400 on EDHREC) even if this
      // commander's page doesn't list them.
      var weak = rated.filter(function (r) {
        return r.role !== "ramp" && r.score < 0.08 && !r.themed && !r.x.gc && !(r.x.rank && r.x.rank <= 400) &&
               (r.x.tags || []).indexOf("finisher") < 0;
      })
                      .sort(function (a, b) { return a.score - b.score || b.x.cmc - a.x.cmc; });
      var swaps = [];
      weak.forEach(function (w) {
        if (swaps.length >= 6) return;
        var o = best(w.role === "other" ? "engine" : w.role, 1, function (o) { return o.score > w.score + 0.15 && o.c.cmc <= w.x.cmc + 1; })[0] ||
                (w.role === "other" ? best(null, 1, function (o) { return o.score > w.score + 0.2 && o.c.cmc <= w.x.cmc + 1 && o.role !== "ramp"; })[0] : null);
        if (!o) return;
        used[o.c.name] = 1;
        swaps.push({ out: w.x.name, outNote: (w.e ? L("en ") + pctS(w.incl) + L(" de los mazos") : L("casi nadie la juega con tu comandante")),
                     inn: o.c.name, inNote: L("en ") + pctS(o.e.incl) + L(" de los mazos") + (o.e.syn > 0.1 ? L(", sinergia alta") : ""), role: ROLE_ES[o.role] || "", img: o.c.img });
      });
      if (swaps.length) tips.push({ level: "warn", ic: "cycle", title: L("Cambios sugeridos"),
        text: L("Estas cartas aportan poco a tu plan comparadas con lo que juegan los mazos de tu comandante. Cada cambio mantiene la función (y un coste parecido)."), swaps: swaps });
    }

    // ---- engine: enough pieces of the main theme
    if (P) { /* engine already covered above */ }
    else if (themes.length) {
      var th = themes[0], name = an.themeNames[0];
      var pieces = cards.filter(function (x) {
        var t = x.tags || [];
        if (th === "tribal") return (x.sub || []).indexOf(an.tribe) >= 0;
        if (th === "bigmana") return t.indexOf("xspell") >= 0 || t.indexOf("sink") >= 0 || x.cmc >= 6 || t.indexOf("doubler") >= 0;
        if (th === "wheels") return x.kind === "wheel" || t.indexOf("draw") >= 0;
        return t.indexOf(th) >= 0;
      }).length;
      var eng = best("engine", 4);
      if (pieces < 18) add(pieces < 12 ? "warn" : "info", "sparkle", L("Refuerza el motor: ") + name,
        L("Tienes <b>") + pieces + L("</b> cartas que empujan tu plan principal. Un mazo enfocado suele tener entre 20 y 30: más piezas del motor hacen que el mazo haga lo mismo casi todas las partidas."), eng.map(chip));
      else add("good", "sparkle", L("Motor sólido: ") + name, L("Tienes <b>") + pieces + L("</b> cartas que empujan tu plan principal. Buen nivel de foco.") + (eng.length ? L(" Si quieres más, estas son las más jugadas que te faltan:") : ""), eng.slice(0, 3).map(chip));
    } else {
      add("info", "sparkle", L("Sin un plan claro"), L("No encontré un tema dominante en tu lista. Los mazos con un motor claro (20 o más cartas que se potencian entre sí) ganan más seguido.") +
        (edh && edh.themes.length ? L(" Con tu comandante, lo más común es <b>") + edh.themes[0].name + "</b>." : ""), best("engine", 4).map(chip));
    }

    // ---- card draw
    var drawN = cards.filter(function (x) { return DRAW.indexOf(x.kind) >= 0; }).length;
    if (drawN < 10) add(drawN < 7 ? "warn" : "info", "draw", L("Más ventaja de cartas"),
      L("Tienes <b>") + drawN + "</b> " + (drawN === 1 ? L("carta") : L("cartas")) + L(" de robo. La guía recomienda 12 o más que roben más de una carta (unas 8 baratas y 4 caras). Es lo que más ayuda a que el mazo no se quede sin gasolina."), best("draw", 4).map(chip));

    // ---- interaction and wipes
    var inter = an.interaction;
    if (inter < 8) add(inter < 6 ? "bad" : "warn", "alert", L("Poca interacción"),
      L("Detecté <b>") + inter + L("</b> cartas para responder (") + an.removal + L(" de remoción, ") + an.counter + L(" contrahechizos, ") + an.wipe + L(" barridos). Lo recomendado son unas 10. Prefiere las baratas e instantáneas."), best("interaction", 4).map(chip));
    if (!an.wipe) add("info", "alert", L("Sin barridos de mesa"),
      L("No tienes barridos. Uno a tres te salvan cuando otro jugador se escapa.") + (themes.indexOf("tokens") >= 0 || themes.indexOf("voltron") >= 0 ? L(" Como tu mazo depende de su mesa, elige barridos que no te dañen tanto (o que dejen vivo a tu comandante).") : ""), best("wipe", 3).map(chip));
    else if (an.wipe > 4) add("info", "alert", L("Muchos barridos"), L("Tienes ") + an.wipe + L(" barridos. Con más de 4 sueles destruir tu propio plan; considera cambiar alguno por remoción puntual."));

    // ---- protection when the commander is the plan
    var protN = cards.filter(function (x) { return (x.tags || []).indexOf("protect") >= 0 || /Boots|Greaves|Shroud|Hexproof|Heroic Intervention|Teferi's Protection/i.test(x.name); }).length;
    if (!P && (themes.indexOf("voltron") >= 0 || an.cmdSink) && protN < 4) add("warn", "lock", L("Protege a tu comandante"),
      L("Tu plan pasa por tu comandante y solo tienes <b>") + protN + "</b> " + (protN === 1 ? L("carta") : L("cartas")) + L(" para protegerlo. Lo habitual en estos mazos son 4 a 6 (botas, escudos, contrahechizos o hechizos que den indestructible)."), best("protect", 3).map(chip));

    // ---- ways to win
    var wins = (an.wins || []).slice();
    if (an.combatPlan || an.combatPay.length >= 2) wins.push({ id: "combat", title: "Combate", how: themes.indexOf("voltron") >= 0 ? "daño de comandante" : "remate con ataques", pay: an.combatPay, payN: an.combatPay.length, feed: [], feedN: 0, strong: an.combatPlan || an.combatPay.length >= 2 });
    var strongN = wins.filter(function (w) { return w.strong; }).length;
    if (wins.length) {
      var lines = wins.map(function (w) {
        return "<li><b>" + L(w.title) + "</b> (" + L(w.how) + ")" + (w.pay.length ? ": " + w.pay.join(", ") + (w.payN > w.pay.length ? "…" : ".") : ".") +
          (w.feedN ? L(" Lo alimentan ") + w.feedN + " " + L(w.feedHow) + ": " + w.feed.join(", ") + (w.feedN > w.feed.length ? "…" : ".") : "") + "</li>";
      }).join("");
      add(strongN >= 2 ? "good" : strongN === 1 ? "info" : "warn", "crown", L("Formas de ganar"),
        (strongN >= 2 ? L("Tu mazo tiene varias formas de cerrar la partida, y se apoyan entre ellas:") : strongN === 1 ? L("Tu mazo tiene una forma clara de ganar. Una segunda te ayuda cuando la primera no aparece o te la eliminan:") : L("Tus formas de ganar dependen de muy pocas cartas. Lo ideal son 3 o 4 cartas que cierren la partida con tu mesa normal:")) +
        '<ul class="wins">' + lines + "</ul>");
    } else add("warn", "crown", L("¿Cómo cierras la partida?"),
      L("No encontré cartas que cierren la partida. Lo ideal son 3 o 4 formas claras de ganar con tu mesa normal."));
    tips[tips.length - 1].sec = "power";

    // ---- curve
    var heavy = rated.filter(function (r) { return r.x.cmc >= 6; }).sort(function (a, b) { return a.score - b.score; });
    if (heavy.length > 8) add("warn", "chart", L("Recorta el tope de la curva"),
      L("Tienes <b>") + heavy.length + L("</b> cartas de coste 6 o más. La guía sugiere quedarte con 3 o 4 realmente decisivas. Las que menos aportan") + (edh ? L(" según los mazos de tu comandante") : "") + ": <b>" + heavy.slice(0, 4).map(function (r) { return r.x.name; }).join(", ") + "</b>.");

    // ---- bracket
    // ---- bracket and power level, following the method EDHcheck publishes
    // (edhcheck.com/how-we-score) on top of the official 14 December 2026
    // brackets: 1 Exhibition, 2 Battlecruiser, 3 Clash, 4 High-Power, 5 Unlimited.
    var extraTurns = allCards.filter(function (x) { return (x.tags || []).indexOf("extraturn") >= 0 || EXTRA_TURNS.indexOf(x.name) >= 0; });
    var mld = allCards.filter(function (x) { return MLD.indexOf(x.name) >= 0; });
    var fastAny = allCards.filter(function (x) { return FAST_MANA.indexOf(x.name) >= 0 || GC_FAST.indexOf(x.name) >= 0; });
    var combos = cb && cb.combos || [];
    var counting = combos.filter(function (c) { return /^[RSP]$/.test(c.tag); });   // Ruthless, Spicy, Powerful
    var two = counting.filter(function (c) { return c.cards.length <= 2 && !c.extra; });
    var anyInf = combos.filter(function (c) { return /infinite/i.test(c.makes.join(" ")); });
    // What each combo gives you: a win, value, or a loop with no payoff
    // (e.g. Twincast + Reverberate: endless magecraft triggers and nothing else).
    var WIN_RE = /win the game|lose[s]? the game|infinite (damage|life ?loss|lifeloss|mill(ing)?|poison|combat|attack|drain)|near-infinite (damage|life ?loss)|each opponent loses|infinite (opponent|opponents)/i;
    var VALUE_RE = /mana|card draw|draw|token|extra turn|life ?gain|treasure|untap|etb|ltb|enters|leaves|dies|death|sacrifice|counters|tutor|search|cast|copies of|storm/i;
    function comboKind(c) {
      var t = c.makes.join(" | ");
      if (WIN_RE.test(t)) return "win";
      if (/magecraft|trigger/i.test(t) && !/mana|draw|token|damage|life/i.test(t)) return "loop";
      return VALUE_RE.test(t) ? "value" : "loop";
    }
    combos.forEach(function (c) { c.kind = comboKind(c); });
    // Variants of the same combo (all but one piece shared, same kind) count once.
    function families(list) {
      var fam = [];
      list.forEach(function (c) {
        var f = fam.filter(function (g) {
          return g.some(function (d) {
            var shared = c.cards.filter(function (n) { return d.cards.indexOf(n) >= 0; }).length;
            return shared >= Math.min(c.cards.length, d.cards.length) - 1 && shared >= 1;
          });
        })[0];
        if (f) f.push(c); else fam.push([c]);
      });
      return fam;
    }
    var winFam = families(combos.filter(function (c) { return c.kind === "win"; }));
    var valFam = families(combos.filter(function (c) { return c.kind === "value"; }));
    // Power counts winning combos, plus strong (R/S/P) value combos, one per family.
    var powerFam = winFam.length + families(combos.filter(function (c) { return c.kind === "value" && /^[RSP]$/.test(c.tag); })).length;
    // power, 0 to 10
    var nonl = cards.length || 1;
    var avgMv = cards.reduce(function (a, x) { return a + (x.cmc || 0) * (x.qty || 1); }, 0) / Math.max(1, cards.reduce(function (a, x) { return a + (x.qty || 1); }, 0));
    var drawN0 = cards.filter(function (x) { return DRAW.indexOf(x.kind) >= 0; }).length;
    var rampN0 = an.ramp ? an.ramp.effective : 0;
    function cl(v) { return Math.max(0, Math.min(10, v)); }
    var sub = {
      tutor: cl(tutors * 0.9), combo: cl(powerFam * 3.2), gc: cl(gcN * 1.7),
      curve: cl((4.4 - avgMv) / 2.2 * 10), draw: cl(drawN0 * 0.75), ramp: cl(rampN0 / nonl * 32), removal: cl(an.interaction * 0.75)
    };
    var W8 = { tutor: 18, combo: 15, gc: 15, curve: 12, draw: 12, ramp: 10, removal: 8 };
    // salt (10%): EDHREC's community salt list, summed over the deck's cards
    var saltMap = ext.salt || null;
    var salty = saltMap ? allCards.filter(function (x) { return saltMap[x.name]; }).map(function (x) { return { name: x.name, salt: saltMap[x.name] }; })
      .sort(function (a, b) { return b.salt - a.salt; }) : [];
    var saltSum = salty.reduce(function (a, x) { return a + x.salt; }, 0);
    if (saltMap) { sub.salt = cl(saltSum * 0.6); W8.salt = 10; }
    var raw = 0, wsum = 0;
    Object.keys(W8).forEach(function (k) { raw += sub[k] * W8[k]; wsum += W8[k]; });
    raw = raw / wsum;
    var WINTAGS = (an.wins || []).length ? ["drawpunish", "groupdraw", "discardpunish", "discard", "poison", "drain", "spellburn", "altwin", "millwin"] : [];
    var engineN = cards.filter(function (x) {
      return x.kind === "wheel" && themes.indexOf("wheels") >= 0 || role(x, themes) === "engine" ||
        (x.tags || []).some(function (t) { return themes.indexOf(t) >= 0 || WINTAGS.indexOf(t) >= 0; });
    }).length;
    var synScore = cl(engineN / nonl * 25);
    raw += Math.min(0.8, engineN / 30 * 0.8) + Math.min(0.4, Math.max(0, an.interaction - 6) / 8 * 0.4) +
      0.4 * Math.max(0, Math.min(1, (synScore - 5) / 3));
    // cEDH soft floor: a 2-card combo plus fast mana / tutors / Game Changers
    if (two.length && [gcN >= 5, fastGc.length >= 3, tutors >= 5].filter(Boolean).length >= 2) raw = Math.max(raw, 8.6);
    if (raw > 6) raw = 6 + (raw - 6) * 1.3;
    var power = Math.min(10, raw);
    // bracket
    var why = [], br;
    if (mld.length || gcN > 6 || fastGc.length > 3) {
      br = 5;
      if (mld.length) why.push(L("tiene destrucción masiva de tierras (") + names(mld, 3).join(", ") + ")");
      if (gcN > 6) why.push(L("tiene más de 6 Game Changers"));
      if (fastGc.length > 3) why.push(L("tiene más de 3 cartas de maná rápido"));
    } else if (gcN > 3 || fastGc.length || two.length || extraTurns.length > 1) {
      br = 4;
      if (fastGc.length) why.push(L("tiene maná rápido permanente (") + names(fastGc, 3).join(", ") + ")");
      if (gcN > 3) why.push(L("tiene más de 3 Game Changers"));
      if (two.length) why.push(L("tiene combos de 2 cartas (") + two.slice(0, 2).map(function (c) { return c.cards.join(" + "); }).join("; ") + ")");
      if (extraTurns.length > 1) why.push(L("tiene más de un turno extra (") + names(extraTurns, 3).join(", ") + ")");
      var hi = [gcN >= 5, fastGc.length >= 3, tutors >= 5, two.length > 0, power >= 8.5].filter(Boolean).length;
      if ((two.length || power >= 8.5) && hi >= 3) { br = 5; why.push(L("y además junta varias señales de cEDH")); }
    } else if (gcN > 0) br = 3;
    else if (!fastAny.length && !extraTurns.length && !anyInf.length && power < 6.5) { br = 1; power = Math.min(power, 4.2); }
    else {
      br = 2;
      if (fastAny.length) why.push(L("tiene maná rápido (") + names(fastAny, 2).join(", ") + ")");
      if (extraTurns.length) why.push(L("tiene un turno extra"));
      if (anyInf.length) why.push(L("tiene un combo infinito de 3 o más cartas"));
      if (power >= 6.5) why.push(L("su poder es 6,5 o más"));
    }
    var BR_NAME = { 1: "Exhibition", 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" };
    var pw = power.toFixed(1).replace(".", L.dec);
    var brText = L("Según las reglas de brackets del 14 de diciembre de 2026 y el método de EDHcheck, tu mazo es <b>bracket ") + br + " · " + BR_NAME[br] +
      L("</b> con poder <b>") + pw + "/10</b>" + (why.length ? L(", porque ") + why.join(L(" y ")) : "") + ". " +
      L("Tienes <b>") + gcN + "</b> " + (gcN === 1 ? "Game Changer" : "Game Changers") + (gcN ? " (" + names(gcList, 6).join(", ") + ")" : "") +
      L(", <b>") + tutors + "</b> " + (tutors === 1 ? "tutor" : L("tutores")) + L(" y coste promedio ") + avgMv.toFixed(2).replace(".", L.dec) + ".";
    if (br === 2) brText += L(" Para subir a bracket 3 (Clash) puedes sumar hasta 3 Game Changers que no sean de maná rápido.");
    if (br === 3) brText += L(" En Clash no van combos de 2 cartas que busques armar, ni más de un turno extra.");
    if (br === 4 && !mld.length && gcN <= 6) {
      var down = [];
      if (fastGc.length) down.push(L("sacar ") + names(fastGc, 3).join(", "));
      if (gcN - fastGc.length > 3) down.push(L("dejar máximo 3 Game Changers"));
      if (two.length) down.push(L("sacar una pieza de cada combo de 2 cartas"));
      if (extraTurns.length > 1) down.push(L("dejar un solo turno extra"));
      if (down.length) brText += L(" Para jugar en bracket 3 (Clash) tendrías que ") + down.join(L(" y ")) + ".";
    }
    var POWER_LABEL = power >= 9 ? L("Nivel cEDH") : power >= 7.5 ? L("Alto poder") : power >= 6 ? L("Mazo afinado") : power >= 4 ? L("Mazo enfocado") : L("Casual");
    var report = { bracket: br, name: BR_NAME[br], power: power, label: POWER_LABEL, why: why, verdict: brText,
      gcN: gcN, tutors: tutors, avgMv: avgMv, salt: saltMap ? Math.round(sub.salt * 10) / 10 : null, cbState: !cb ? "wait" : cb.failed ? "fail" : "ok" };
    report.winTitles = wins.slice().sort(function (x, y) { return (y.strong ? 1 : 0) - (x.strong ? 1 : 0); }).map(function (w) { return L(w.title).toLowerCase(); });
    report.plan = an.plan || "";

    // ---- bracket explorer: what it takes to be in each bracket
    var tutorList = cards.filter(function (x) { return (x.tags || []).indexOf("tutor") >= 0; });
    var fastOther = fastAny.filter(function (x) { return fastGc.indexOf(x) < 0; });
    function lst(a, n) { return names(a, n || 4).join(", ") + (a.length > (n || 4) ? "…" : ""); }
    report.explorer = [1, 2, 3, 4, 5].map(function (b) {
      var steps = [];
      if (b === br) return { b: b, name: BR_NAME[b], here: true, text: L("Tu mazo está aquí") + (why.length ? L(": ") + why.join(L(" y ")) : "") + "." };
      if (b < br) {
        if (mld.length) steps.push(L("sacar la destrucción masiva de tierras (") + lst(mld) + ")");
        if (b <= 3 && fastGc.length) steps.push(L("sacar el maná rápido Game Changer (") + lst(fastGc) + ")");
        if (b === 4 && fastGc.length > 3) steps.push(L("dejar máximo 3 cartas de maná rápido Game Changer"));
        if (b === 4 && gcN > 6) steps.push(L("dejar máximo 6 Game Changers"));
        if (b === 3 && gcN - fastGc.length > 3) steps.push(L("dejar máximo 3 Game Changers (tienes ") + gcN + ")");
        if (b <= 2 && gcN) steps.push(L("sacar todos los Game Changers (") + lst(gcList) + ")");
        if (b <= 3 && two.length) steps.push(L("sacar una pieza de cada combo de 2 cartas (") + two.slice(0, 3).map(function (c) { return c.cards.join(" + "); }).join("; ") + ")");
        if (b <= 3 && extraTurns.length > 1) steps.push(L("dejar un solo turno extra"));
        if (b === 1) {
          if (fastAny.length) steps.push(L("sacar todo el maná rápido, incluido Sol Ring (") + lst(fastAny) + ")");
          if (extraTurns.length) steps.push(L("sacar los turnos extra"));
          if (anyInf.length) steps.push(L("sacar los combos infinitos"));
          if (power >= 6.5) steps.push(L("bajar el poder bajo 6,5 (menos tutores y robo)"));
          steps.push(L("que el mazo sea temático antes que eficiente"));
        }
        return { b: b, name: BR_NAME[b], text: steps.length ? L("Para bajar: ") + steps.join("; ") + "." : L("Ya cumples sus reglas: depende de cómo juegue tu mesa.") };
      }
      // going up
      if (b === 2) steps.push(br === 1 ? L("puedes sumar maná rápido como Sol Ring, un turno extra o un combo de 3+ cartas") : "");
      if (b === 3) steps.push(L("sumar de 1 a 3 Game Changers que no sean maná rápido (por ejemplo tutores o robo fuerte)"));
      if (b === 4) steps.push(L("sumar un combo de 2 cartas, maná rápido Game Changer (Mana Vault, Ancient Tomb…) o más de 3 Game Changers (máx. 6)"));
      if (b === 5) steps.push(L("más de 6 Game Changers o más de 3 de maná rápido, o un mazo cEDH: combo de 2 cartas con muchos tutores y maná rápido"));
      return { b: b, name: BR_NAME[b], text: L("Para subir: ") + steps.filter(Boolean).join("; ") + "." };
    });

    // ---- combos, with their steps and how early they go off
    var TAGN = { R: L("Despiadado"), S: L("Picante"), P: L("Poderoso"), O: L("Curioso"), C: L("Básico"), E: L("Exhibición"), B: L("Prohibido") };
    var N = model.cards.reduce(function (a, x) { return a + (x.qty || 1); }, 0) || 99;
    var byName = {};
    allCards.forEach(function (x) { byName[x.name] = x; byName[x.name.split(" // ")[0]] = x; });
    function speed(c) {
      if (!MC) return null;
      var pcs = c.cards.map(function (n) { return byName[n] || byName[n.split(" // ")[0]] || { name: n, cmc: 3 }; });
      return MC.comboTurn(pcs, cmd, N, ext.rampN || (an.ramp ? an.ramp.effective : 8));
    }
    function comboLi(c, nearOne) {
      var counts = /^[RSP]$/.test(c.tag), twoC = c.cards.length <= 2 && !c.extra;
      var sp = nearOne ? null : speed(c);
      var cardsH = c.cards.map(function (n) { return nearOne && n === c.miss[0] ? "<u>" + n + "</u>" : n; }).join(" + ");
      var note = "";
      if (!nearOne && twoC && !counts && c.tag) note = L("No cuenta como combo de 2 cartas para el bracket: Commander Spellbook lo marca «") + (TAGN[c.tag] || c.tag) + L("», apto para cualquier mesa.");
      return "<li><b>" + cardsH + "</b>" + (c.extra ? L(" (y ") + c.extra + (c.extra === 1 ? L(" requisito más)") : L(" requisitos más)")) : "") +
        (c.makes.length ? '<span class="mk res">' + c.makes.slice(0, 3).map(trRes).join(" · ") + "</span>" : "") +
        (nearOne ? '<span class="mk">' + L("Te falta: ") + "<b>" + c.miss[0] + "</b></span>" : "") +
        (sp && sp.turn ? '<span class="mk">' + L("Con las piezas en mano sale en el turno ") + sp.turn + (sp.turn <= 5 ? L(" (temprano)") : L(" (tardío)")) +
          (c.cards.length > 1 ? L(" · las robas todas para ese turno el ") + Math.round(sp.draw * 100) + L("% de las partidas sin tutores") : "") + "</span>" : "") +
        (note ? '<span class="mk">' + note + "</span>" : "") +
        '<span class="ctag' + (counts ? " hot" : "") + '">' + (TAGN[c.tag] || c.tag || "—") +
          (counts ? (twoC ? (nearOne ? (br <= 3 ? L(" · te subiría a bracket 4") : "") : L(" · sube el bracket")) : L(" · combo de 3+ cartas")) : "") + "</span>" +
        (c.steps ? '<details class="steps"><summary>' + L("Ver pasos") + "</summary><p>" + esc2(c.steps).replace(/\n+/g, "<br>") + "</p></details>" : "") + "</li>";
    }
    function esc2(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; }); }
    // The most common Spellbook results, in plain Spanish.
    var RES_ES = [[/^win the game$/i, "Ganas la partida"], [/^each opponent loses the game$/i, "Cada oponente pierde la partida"],
      [/^infinite damage$/i, "Daño infinito"], [/^infinite life ?loss$|^infinite lifeloss$/i, "Pérdida de vida infinita"], [/^infinite lifegain$/i, "Vida infinita"],
      [/^infinite colou?rless mana$/i, "Maná incoloro infinito"], [/^infinite colou?red mana$/i, "Maná de color infinito"], [/^infinite mana$/i, "Maná infinito"],
      [/^infinite card draw$/i, "Robo infinito"], [/^infinite mill$/i, "Molienda infinita"], [/^infinite magecraft triggers$/i, "Disparos de magecraft infinitos"],
      [/^infinite storm count$/i, "Tormenta infinita"], [/^infinite tokens?$/i, "Fichas infinitas"], [/^infinite turns$/i, "Turnos infinitos"],
      [/^infinite ETB$/i, "Entradas al campo infinitas"], [/^infinite death triggers$/i, "Muertes infinitas"], [/^damage each turn$/i, "Daño cada turno"]];
    function trRes(t) {
      if (L.lang === "en") return t;
      for (var i = 0; i < RES_ES.length; i++) if (RES_ES[i][0].test(t)) return RES_ES[i][1];
      return t;
    }
    function famLi(fam) {
      var sorted = fam.map(function (c) { return { c: c, sp: speed(c) }; }).sort(function (x, y) { return ((x.sp && x.sp.turn) || 99) - ((y.sp && y.sp.turn) || 99); });
      var lead = sorted[0].c, sp0 = sorted[0].sp;
      var res = lead.makes.filter(function (t) { return WIN_RE.test(t); })[0] || lead.makes[0] || "";
      var hot = fam.some(function (c) { return /^[RSP]$/.test(c.tag); });
      var twoUp = fam.some(function (c) { return /^[RSP]$/.test(c.tag) && c.cards.length <= 2 && !c.extra; });
      return "<li><span class=\"cres\">" + esc2(trRes(res)) + "</span>" + sorted.map(function (o) {
        var c = o.c;
        return '<div class="cvar"><b>' + c.cards.map(esc2).join(" + ") + "</b>" + (c.extra ? L(" (y ") + c.extra + (c.extra === 1 ? L(" requisito más)") : L(" requisitos más)")) : "") +
          (o.sp && o.sp.turn ? '<span class="mk">' + L("Turno ") + o.sp.turn + (o.sp.turn <= 5 ? L(" (temprano)") : L(" (tardío)")) + (c.cards.length > 1 ? L(" · juntas sin tutores para ese turno: ") + (o.sp.draw < 0.01 ? "<1%" : Math.round(o.sp.draw * 100) + "%") : "") + "</span>" : "") + "</div>";
      }).join("") +
        (fam.length > 1 ? '<span class="mk">' + L("Son variantes del mismo combo: cuentan como uno para el poder.") + "</span>" : "") +
        '<span class="ctag' + (hot ? " hot" : "") + '">' + (TAGN[lead.tag] || lead.tag || "—") + (twoUp ? L(" · sube a bracket 4") : "") + "</span>" +
        (lead.steps ? '<details class="steps"><summary>' + L("Ver pasos") + "</summary><p>" + esc2(lead.steps).replace(/\n+/g, "<br>") + "</p></details>" : "") + "</li>";
    }
    if (cb && !cb.failed) {
      var loops = combos.filter(function (c) { return c.kind === "loop"; });
      report.combosN = winFam.length; report.valueN = valFam.length; report.loopN = loops.length;
      var ch = "";
      ch += '<p class="csub win">' + L("Ganan la partida · ") + winFam.length + "</p>" + (winFam.length ? '<ul class="combos">' + winFam.map(famLi).join("") + "</ul>" : '<p class="hint">' + L("Ninguno.") + "</p>");
      if (valFam.length) ch += '<p class="csub">' + L("Generan valor (maná, cartas o fichas infinitas) · ") + valFam.length + '</p><p class="hint">' + L("No ganan solos: necesitan una carta que convierta ese valor en daño o robo. Solo suman al poder si Commander Spellbook los marca como fuertes.") + '</p><ul class="combos">' + valFam.map(famLi).join("") + "</ul>";
      if (loops.length) ch += '<details class="grp"><summary><b>' + L("Bucles sin premio (no cuentan)") + "</b><span>" + loops.length + "</span></summary><p>" +
        loops.map(function (c) { return esc2(c.cards.join(" + ")) + " → " + esc2(trRes(c.makes[0] || "")); }).join("<br>") + '</p><p class="hint">' + L("Se repiten sin fin pero no ganan ni dan ventaja por sí solos.") + "</p></details>";
      if (!combos.length) ch = '<p class="hint">' + L("No encontré combos en tu lista.") + "</p>";
      report.combos = ch;
      var near = (cb.near || []).filter(function (c) { return c.miss && c.miss.length === 1 && comboKind(c) !== "loop"; })
        .sort(function (x, y) { return (comboKind(y) === "win") - (comboKind(x) === "win"); }).slice(0, 8);
      report.near = near.length ? '<ul class="combos">' + near.map(function (c) { return comboLi(c, true); }).join("") + "</ul>" : "";
    } else report.combos = '<p class="hint">' + (!cb ? L("Buscando combos en Commander Spellbook…") : L("No pude revisar combos (Commander Spellbook no respondió).")) + "</p>";

    // ---- every list behind the numbers, folded
    var rampList = cards.filter(function (x) { return RAMP.indexOf(x.kind) >= 0 || (x.tags || []).indexOf("treasure") >= 0 || (x.tags || []).indexOf("ritual") >= 0; });
    var winCards = [];
    (an.wins || []).forEach(function (w) { (w.payAll || w.pay || []).forEach(function (n) { if (winCards.indexOf(n) < 0) winCards.push(n); }); });
    (an.combatPay || []).forEach(function (x) { var n = x.name || x; if (winCards.indexOf(n) < 0) winCards.push(n); });
    var groups = [
      ["Game Changers", gcList.map(function (x) { return x.name; }), L("máx. 3 en Clash, 6 en High-Power")],
      [L("Cierres de partida"), winCards, L("cartas que ganan con tu mesa normal")],
      [L("Tutores"), names(tutorList, 99), L("suben el poder, no el bracket")],
      [L("Maná rápido"), names(fastAny, 99), fastGc.length ? L("los Game Changer de esta lista no van en Clash") : L("solo te saca del bracket 1")],
      ["Ramp", names(rampList, 99), ""],
      [L("Turnos extra"), names(extraTurns, 99), L("máx. 1 hasta Clash")],
      [L("Destrucción masiva de tierras"), names(mld, 99), L("solo en Unlimited")]
    ];
    report.lists = groups.map(function (g) {
      return '<details class="grp"' + '><summary><b>' + g[0] + "</b><span>" + g[1].length + "</span></summary>" +
        (g[1].length ? "<p>" + g[1].map(esc2).join(", ") + "</p>" : '<p class="hint">' + L("Ninguna.") + "</p>") + (g[2] ? '<p class="hint">' + g[2] + "</p>" : "") + "</details>";
    }).join("");

    // ---- deck profile, five axes like EDHcheck's
    var protN0 = cards.filter(function (x) { return (x.tags || []).indexOf("protect") >= 0; }).length;
    var gyN = cards.filter(function (x) { return (x.tags || []).indexOf("graveyard") >= 0; }).length;
    var avg2 = function () { var a = arguments, t = 0; for (var i = 0; i < a.length; i++) t += a[i]; return t / a.length; };
    var prof = [
      [L("Velocidad"), avg2(sub.curve, sub.ramp, cl(fastAny.length * 2.5)), L("qué tan rápido despliega")],
      [L("Consistencia"), avg2(sub.tutor, sub.draw), L("qué tan seguido encuentra lo que necesita")],
      [L("Interacción"), sub.removal, L("cuánto responde a los demás")],
      [L("Sinergia"), synScore, L("cuántas cartas empujan el mismo plan")],
      [L("Resistencia"), cl((protN0 + an.wipe * 0.5 + gyN * 0.5) * 1.1), L("cuánto aguanta respuestas y barridos")]
    ];
    if (saltMap) prof.push([L("Sal"), sub.salt, L("cuánto molesta a la mesa")]);
    report.profile = prof.map(function (m) { return { label: m[0], v: m[1], hint: m[2] }; });
    // interaction in detail
    var remN = cards.filter(function (x) { var t = x.tags || []; return t.indexOf("removal") >= 0 && t.indexOf("wipe") < 0; });
    var cntN = cards.filter(function (x) { return (x.tags || []).indexOf("counter") >= 0; });
    var wipeN = cards.filter(function (x) { return (x.tags || []).indexOf("wipe") >= 0; });
    var interAll = remN.concat(cntN.filter(function (x) { return remN.indexOf(x) < 0; })).concat(wipeN.filter(function (x) { return remN.indexOf(x) < 0 && cntN.indexOf(x) < 0; }));
    var instN = interAll.filter(function (x) { return x.inst; }).length;
    report.interaction = { n: interAll.length, removal: remN.length, counters: cntN.length, wipes: wipeN.length, pct: interAll.length / nonl, inst: interAll.length ? instN / interAll.length : 0 };
    report.rampPct = rampN0 / nonl; report.drawPct = drawN0 / nonl;
    report.speed = prof[0][1]; report.consistency = prof[1][1];
    report.parts = [["tutor", L("Tutores")], ["combo", L("Combos")], ["gc", "Game Changers"], ["curve", L("Curva")], ["draw", L("Robo")], ["ramp", "Ramp"], ["removal", L("Interacción")]]
      .concat(saltMap ? [["salt", L("Sal")]] : []).map(function (m) { return { label: m[1], v: sub[m[0]], w: W8[m[0]] }; });
    // power drivers
    var up = [], seenUp = {};
    function pushUp(n) { if (!seenUp[n]) { seenUp[n] = 1; up.push(n); } }
    gcList.forEach(function (x) { pushUp(x.name); });
    fastAny.forEach(function (x) { pushUp(x.name); });
    tutorList.forEach(function (x) { pushUp(x.name); });
    counting.forEach(function (c) { c.cards.forEach(pushUp); });
    winFam.forEach(function (f) { f[0].cards.forEach(pushUp); });
    salty.slice(0, 3).forEach(function (x) { pushUp(x.name); });
    var downs = cards.filter(function (x) { return x.cmc >= 6 && (x.tags || []).indexOf("finisher") < 0; }).sort(function (a, b) { return b.cmc - a.cmc; });
    report.up = up; report.down = names(downs, 8);
    report.salty = salty;

    // ---- legality: banned cards, cards outside the commander's colours, deck size
    var cmdId = (model.commanderCards || []).map(function (c) { return c.identity || ""; }).join("");
    var illegal = allCards.filter(function (x) { return x.legal && x.legal !== "legal"; });
    var offId = cmdId || (model.commanderCards || []).length ? model.cards.filter(function (x) { return (x.identity || "").split("").some(function (c) { return cmdId.indexOf(c) < 0; }); }) : [];
    var size = N + (model.commanderCards || []).length;
    report.legal = { banned: names(illegal, 10), offId: names(offId, 10), size: size };

    // ---- price, and cheaper cards that do the same job (EDHcheck's budget alternatives)
    var priced = allCards.filter(function (x) { return x.usd != null; });
    if (priced.length) {
      var total = allCards.reduce(function (a, x) { return a + (x.usd || 0) * (x.qty || 1); }, 0);
      var dear = priced.filter(function (x) { return LANDS.indexOf(x.kind) < 0 && cmd.indexOf(x.name) < 0; }).sort(function (a, b) { return b.usd - a.usd; });
      var landCost = priced.filter(function (x) { return LANDS.indexOf(x.kind) >= 0; }).reduce(function (a, x) { return a + x.usd * (x.qty || 1); }, 0);
      var cheapSwaps = [], usedAlt = {};
      dear.filter(function (x) { return x.usd >= 8; }).slice(0, 12).forEach(function (x) {
        if (cheapSwaps.length >= 4) return;
        var rl = role(x, themes);
        var alt = Object.keys(pool).map(function (k) { return pool[k]; }).filter(function (c) {
          return c.usd != null && c.usd <= x.usd * 0.4 && !inDeck[c.name.toLowerCase()] && !usedAlt[c.name] && !c.gc && role(c, themes) === rl && rl !== "other" &&
            Math.abs((c.cmc || 0) - (x.cmc || 0)) <= 1;
        }).map(function (c) { var e = edh && edh.cards && edh.cards[c.name.toLowerCase()]; return { c: c, incl: e ? e.incl : 0 }; })
          .sort(function (a, b) { return b.incl - a.incl; })[0];
        if (!alt) return;
        usedAlt[alt.c.name] = 1;
        cheapSwaps.push({ out: x.name, outNote: money(x.usd), inn: alt.c.name, inNote: money(alt.c.usd) + (alt.incl ? L(" · en ") + Math.round(alt.incl * 100) + L("% de los mazos") : ""), img: alt.c.img, role: ROLE_ES[rl] });
      });
      report.price = total;
      add("info", "coin", L("Precio del mazo"),
        L("Tu mazo cuesta cerca de <b>") + money(total) + L("</b> (precio de venta de Card Kingdom en dólares, la copia no foil más barata)") +
        (landCost >= 50 ? L(", de los cuales ") + money(landCost) + L(" son tierras") : "") + ". " +
        (dear.length ? L("Las más caras: ") + dear.slice(0, 5).map(function (x) { return x.name + " (" + money(x.usd) + ")"; }).join(", ") + "." : "") +
        (cheapSwaps.length ? L(" Si quieres bajar el costo, estas cartas hacen el mismo trabajo por mucho menos:") : ""));
      if (cheapSwaps.length) tips[tips.length - 1].swaps = cheapSwaps;
    }

    var order = { bad: 0, warn: 1, info: 2, good: 3 };
    var first = tips.filter(function (t) { return t.pin; });
    var rest = tips.filter(function (t) { return first.indexOf(t) < 0; }).sort(function (x, y) { return order[x.level] - order[y.level]; });
    var out = first.concat(rest);
    out.report = report;
    return out;
  }

  /* One EDHREC theme page for the commander (e.g. .../jalira-master-polymorphist/polymorph.json):
   * {slug, name, decks, cards:{lowername:{name,incl,syn}}} */
  function fetchTheme(names, theme, fetchFn) {
    var f = fetchFn || (typeof fetch !== "undefined" ? fetch.bind(root) : null);
    var url = edhUrl(names).replace(/\.json$/, "/" + theme.slug + ".json");
    return f(url, { headers: { Accept: "application/json" } }).then(function (r) {
      if (!r.ok) throw new Error("EDHREC " + r.status); return r.json();
    }).then(function (d) {
      var j = (d.container || {}).json_dict || {};
      var out = { slug: theme.slug, name: theme.name, decks: (j.card && j.card.num_decks) || theme.count || 0, cards: {} };
      (j.cardlists || []).forEach(function (l) {
        if (/^(newcards|lands|basics?)$/.test(l.tag || "")) return;
        (l.cardviews || []).forEach(function (c) {
          var k = c.name.toLowerCase();
          if (!out.cards[k]) out.cards[k] = { name: c.name, incl: c.potential_decks ? c.num_decks / c.potential_decks : 0, syn: c.synergy || 0 };
        });
      });
      return out;
    });
  }
  /* Which of the commander's EDHREC themes the list looks like most: cards
   * the deck plays that are much more common in that theme than overall. */
  function matchTheme(model, edh) {
    if (!edh || !edh.pages || !edh.pages.length) return null;
    var names = model.cards.filter(function (x) { return LANDS.indexOf(x.kind) < 0; }).map(function (x) { return x.name.toLowerCase(); });
    var res = edh.pages.map(function (pg) {
      var sc = 0, hits = [];
      names.forEach(function (k) {
        var t = pg.cards[k]; if (!t) return;
        var b = edh.cards[k] ? edh.cards[k].incl : 0;
        var d = t.incl - b;
        if (d > 0) { sc += d; if (d > 0.15) hits.push({ name: t.name, d: d }); }
      });
      hits.sort(function (a, b) { return b.d - a.d; });
      sc *= Math.min(1, (pg.decks || 0) / 60);
      return { slug: pg.slug, name: pg.name, decks: pg.decks, score: sc, hits: hits.slice(0, 4).map(function (h) { return h.name; }), page: pg };
    }).sort(function (a, b) { return b.score - a.score; });
    return res[0] && res[0].score >= 0.5 ? res : null;
  }

  A.fetchEdhrec = fetchEdhrec;
  A.fetchTheme = fetchTheme;
  A.matchTheme = matchTheme;
  A.deckAdvice = deckAdvice;
  A.edhUrl = edhUrl;
})(typeof self !== "undefined" ? self : this);

/* ---------------------------------------------------------------- primers
 * Public decks and primers from Moxfield and Archidekt, read through the app's own small
 * go-between (a Cloudflare Worker, see proxy/worker.js). The primer text and
 * the categories other players give their cards say what a deck is for. */
(function (root) {
  "use strict";
  var A = root.Advisor || (typeof module !== "undefined" && module.exports);
  var BASICS = /^(?:snow-covered )?(?:plains|island|swamp|mountain|forest|wastes)$/i;
  var GENERIC_CATS = /^(?:land|lands|creature|creatures|artifact|artifacts|enchantment|enchantments|instant|instants|sorcery|sorceries|planeswalker|planeswalkers|battle|commander|sideboard|maybeboard|considering|mana base|basic lands?|nonbasic lands?|utility lands?)$/i;
  // Players name the same role many ways (wheel / Wheels, card advantage /
  // draw, sweepers / board wipes...). Each name is reduced to one key so the
  // same role shows once, with all its cards; known roles get a fixed label.
  var CAT_SYN = [
    [/^(wheels?|wheel effects?)$/, "Wheels"],
    [/^(card ?advantage|card ?draw|draws?|draw ?engines?|cantrips?|refill|card ?flow|value ?draw)$/, "Robo de cartas"],
    [/^(ramp|mana ?ramp|mana ?rocks?|rocks?|mana ?dorks?|dorks?|acceleration|mana ?accel|mana ?fixing|fixing|land ?ramp|treasures?)$/, "Ramp"],
    [/^(board ?wipes?|wipes?|sweepers?|board ?clears?|mass ?removal|wraths?)$/, "Barridos de mesa"],
    [/^(removal|spot ?removal|targeted ?removal|single ?target ?removal|interaction|answers?)$/, "Remoción"],
    [/^(counters?(pells?)?|counter ?spells?|counter ?magic|stack ?interaction)$/, "Contrahechizos"],
    [/^(protection|protect|commander ?protection|hexproof|indestructible)$/, "Protección"],
    [/^(tutors?|search)$/, "Tutores"],
    [/^(win ?cons?|win ?conditions?|wincons?|finishers?|win|wins|closers?|kill ?cards?)$/, "Para ganar"],
    [/^(payoffs?|pay ?offs?)$/, "Recompensas"],
    [/^(recursion|graveyard ?recursion|reanimation|reanimate|recur)$/, "Recursión"],
    [/^(sac ?outlets?|sacrifice ?outlets?|sacrifice|sac)$/, "Sacrificio"],
    [/^(tokens?|token ?makers?|token ?generation|go ?wide)$/, "Fichas"],
    [/^(force ?multipliers?|anthems?|doublers?)$/, "Multiplicadores"],
    [/^(lands?|utility ?lands?)$/, "Tierras"],
    [/^(stax|hate ?pieces?|hatebears?)$/, "Stax"],
    [/^(combo|combo ?pieces?|infinite)$/, "Combo"],
    [/^(engines?|value ?engines?|card ?engines?)$/, "Motores"]
  ];
  function catKey(name) {
    var k = String(name).toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\b(effects?|pieces?|spells?|cards?|stuff|package|suite|nonsense|the)\b/g, " ").replace(/\s+/g, " ").trim();
    if (!k) k = String(name).toLowerCase();
    for (var i = 0; i < CAT_SYN.length; i++) if (CAT_SYN[i][0].test(k)) return { key: "@" + i, label: L(CAT_SYN[i][1]) };
    var base = k.split(" ").map(function (w) { return w.length > 3 ? w.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1") : w; }).join(" ");
    return { key: base, label: null };
  }
  var WIN_CATS = /win|threat|finish|payoff|kill|combo|closer|big|bomb|beater|stomp|they com|pressure|victory|alt win/i;

  function fetchPrimers(proxy, commander, fetchFn) {
    var f = fetchFn || (typeof fetch !== "undefined" ? fetch.bind(root) : null);
    var base = proxy.replace(/\/+$/, "");
    function get(path) {
      return f(base + path, { headers: { Accept: "application/json" } }).then(function (r) {
        if (!r.ok) throw new Error(L("intermediario ") + r.status); return r.json();
      });
    }
    var name = commander.split(" // ")[0];
    // Moxfield and Archidekt are asked side by side; one failing does not stop the other.
    function search(site) {
      return get("/" + site + "/search?commander=" + encodeURIComponent(name)).then(function (s) {
        return (s.decks || []).filter(function (d) { return !d.size || d.size >= 90; }).map(function (d) { d.site = site; return d; });
      }, function (e) { return { error: e }; });
    }
    function choose(list, max, primers) {
      var pick = list.filter(function (d) { return d.hasPrimer; }).slice(0, primers);
      list.forEach(function (d) { if (pick.length < max && pick.indexOf(d) < 0) pick.push(d); });
      return pick;
    }
    return Promise.all([search("moxfield"), search("archidekt")]).then(function (res) {
      var mox = res[0].error ? [] : res[0], arc = res[1].error ? [] : res[1];
      if (res[0].error && res[1].error) throw res[1].error;
      var pick = choose(mox, 5, 3);
      pick = pick.concat(choose(arc, 9 - pick.length, 3));
      var out = [];
      return pick.reduce(function (p, d) {
        var path = d.site === "moxfield" ? "/moxfield/primer/" : "/archidekt/deck/";
        return p.then(function () { return get(path + d.id).then(function (x) { x.hasPrimer = d.hasPrimer || !!(x.primer && x.primer.length > 200); x.site = d.site; out.push(x); }, function () { /* skip */ }); });
      }, Promise.resolve()).then(function () { return { at: Date.now(), decks: out, total: mox.length + arc.length }; });
    });
  }

  function firstSentences(t, n) {
    var clean = String(t || "").replace(/\s+/g, " ").replace(/https?:\/\/\S+/g, "").trim();
    var parts = clean.match(/[^.!?]+[.!?]+/g) || [clean];
    var out = "";
    for (var i = 0; i < parts.length && out.length < n; i++) {
      var s = parts[i].trim();
      if (s.length < 25) continue;
      out += (out ? " " : "") + s;
    }
    return out.length > n + 80 ? out.slice(0, n) + "…" : out;
  }

  /* model: the user's deck; data: fetchPrimers result. */
  function primerInsights(model, data) {
    if (!data || !data.decks || !data.decks.length) return null;
    var LANDK = ["land", "tapland", "fetch"];
    var mine = {}, mineN = 0, cmd = {};
    (model.commanderCards || []).forEach(function (c) { cmd[c.name.toLowerCase()] = 1; });
    model.cards.forEach(function (x) {
      if (LANDK.indexOf(x.kind) >= 0) return;
      mine[x.name.toLowerCase()] = x.name; mineN++;
    });
    var decks = data.decks.map(function (d) {
      var set = {}, n = 0, hit = 0, cats = {};
      (d.cards || []).forEach(function (c) {
        var k = c.n.toLowerCase();
        if (BASICS.test(c.n) || cmd[k]) return;
        var isLand = (c.c || []).some(function (x) { return /^lands?$/i.test(x); });
        set[k] = { name: c.n, land: isLand, cats: c.c || [] };
        if (!isLand) { n++; if (mine[k]) hit++; }
      });
      return { d: d, set: set, overlap: mineN ? hit / mineN : 0, shared: hit, size: n };
    }).sort(function (a, b) { return b.overlap - a.overlap; });

    // Decks that share almost nothing with the list (a search that matched
    // another commander, a very different build) don't speak for it.
    var MIN_OVERLAP = 0.12;
    var related = decks.filter(function (s) { return s.overlap >= MIN_OVERLAP; });
    var similar = related.slice(0, 5);
    // Categories other players give to the user's cards.
    var catCards = {}, winCards = {}, catNames = {};
    similar.forEach(function (s) {
      Object.keys(s.set).forEach(function (k) {
        if (!mine[k]) return;
        s.set[k].cats.forEach(function (cat) {
          if (GENERIC_CATS.test(cat)) return;
          var ck = catKey(cat);
          var names = catNames[ck.key] = catNames[ck.key] || { fixed: ck.label, seen: {} };
          names.seen[cat] = (names.seen[cat] || 0) + 1;
          (catCards[ck.key] = catCards[ck.key] || {})[mine[k]] = 1;
          if (WIN_CATS.test(cat)) winCards[mine[k]] = cat;
        });
      });
    });
    function catLabel(key) {
      var n = catNames[key];
      if (n.fixed) return n.fixed;
      var best = Object.keys(n.seen).sort(function (a, b) { return n.seen[b] - n.seen[a]; })[0];
      return best.charAt(0).toUpperCase() + best.slice(1);
    }
    var cats = Object.keys(catCards).map(function (c) { return { name: catLabel(c), cards: Object.keys(catCards[c]) }; })
      .filter(function (c) { return c.cards.length >= 2; })
      .sort(function (a, b) { return b.cards.length - a.cards.length; }).slice(0, 5);

    // Cards the primers talk about.
    var mentioned = {}, ideas = {};
    var primerDecks = related.filter(function (s) { return s.d.primer && s.d.primer.length > 80; });
    primerDecks.forEach(function (s) {
      var text = s.d.primer.toLowerCase();
      Object.keys(s.set).forEach(function (k) {
        if (k.length < 4 || text.indexOf(k.split(" // ")[0]) < 0) return;
        if (mine[k]) mentioned[mine[k]] = (mentioned[mine[k]] || 0) + 1;
        else if (!s.set[k].land) ideas[s.set[k].name] = (ideas[s.set[k].name] || 0) + 1;
      });
    });
    // What the most similar decks play that the user doesn't.
    var common = {};
    similar.slice(0, 4).forEach(function (s) {
      Object.keys(s.set).forEach(function (k) {
        if (mine[k] || s.set[k].land) return;
        common[s.set[k].name] = (common[s.set[k].name] || 0) + 1;
      });
    });
    var commonList = Object.keys(common).filter(function (n) { return common[n] >= 2; })
      .sort(function (a, b) { return common[b] - common[a]; }).slice(0, 8);

    var best = primerDecks.slice().sort(function (a, b) { return b.overlap - a.overlap; })[0];
    return {
      unrelated: !related.length,
      similar: (similar.length ? similar : decks).slice(0, 3).map(function (s) {
        return { name: s.d.name, url: s.d.url, views: s.d.views, overlap: s.overlap, shared: s.shared, primer: !!(s.d.primer && s.d.primer.length > 80) };
      }),
      plan: best ? { deck: best.d.name, url: best.d.url, overlap: best.overlap, text: firstSentences(best.d.primer, 420) } : null,
      cats: cats,
      wins: Object.keys(winCards).map(function (n) { return { name: n, cat: winCards[n] }; }),
      mentioned: Object.keys(mentioned).sort(function (a, b) { return mentioned[b] - mentioned[a]; }).slice(0, 8),
      ideas: Object.keys(ideas).sort(function (a, b) { return ideas[b] - ideas[a]; }).slice(0, 6),
      common: commonList.map(function (n) { return { name: n, count: common[n] }; }),
      decksRead: data.decks.length
    };
  }

  A.fetchPrimers = fetchPrimers;
  A.primerInsights = primerInsights;
})(typeof self !== "undefined" ? self : this);
