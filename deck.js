var L = (typeof self !== "undefined" && self.L) || (function () { var f = function (s) { return s; }; f.dec = ","; f.lang = "es"; return f; })();
/* Grimorio de Maná: reads a decklist (Moxfield / ManaBox / plain text, or a
 * Moxfield link), looks the cards up on Scryfall and sorts them into the
 * simulator's card kinds. Works in the browser (window.DeckTools) and in
 * Node (require) for tests. */
(function (root) {
  "use strict";

  // ------------------------------------------------------------ kinds
  // Same names as sim.js. "land", "tapland", "fetch" are lands; "spell" is any
  // other nonland card, simulated by its mana value.
  var KINDS = {
    land:      { label: L("Tierra"),                 group: "lands" },
    tapland:   { label: L("Tierra que entra girada"), group: "lands" },
    fetch:     { label: "Fetchland",              group: "lands" },
    sol:       { label: L("Sol Ring (rápido)"),      group: "ramp" },
    rock:      { label: L("Roca de maná"),           group: "ramp" },
    dork:      { label: L("Criatura de maná"),       group: "ramp" },
    growth:    { label: L("Busca 1 tierra"),         group: "ramp" },
    cultivate: { label: L("Busca 2 tierras"),        group: "ramp" },
    cantrip:   { label: L("Robo barato (1)"),        group: "draw" },
    draw2:     { label: L("Roba 2"),                 group: "draw" },
    draw3:     { label: L("Roba 3+"),                group: "draw" },
    engine:    { label: L("Motor de robo"),          group: "draw" },
    value:     { label: L("Criatura que roba"),      group: "draw" },
    wheel:     { label: L("Wheel (descarta y roba 7)"), group: "draw" },
    spell:     { label: L("Hechizo"),                group: "spells" }
  };
  var LAND_KINDS = ["land", "tapland", "fetch"];
  var RAMP_KINDS = ["sol", "dork", "rock", "growth", "cultivate"];
  var DRAW_KINDS = ["cantrip", "draw2", "draw3", "engine", "value", "wheel"];

  // ------------------------------------------------------------ parsing
  var SECTION = /^(?:\/\/\s*)?(commanders?|comandantes?|commander zone|deck|mainboard|main|maindeck|companion|sideboard|maybeboard|considering|tokens?|about|name\s.*)\s*:?\s*(?:\(\d+\))?$/i;

  function cleanName(s) {
    return s
      .replace(/\s+\^[^^]*\^\s*$/, "")              // ^Have,#color^ (Moxfield highlights)
      .replace(/\s+\*[A-Z]+\*\s*$/g, "")           // *F* *E* foil markers
      .replace(/\s+#\S.*$/, "")                     // #tags (Archidekt)
      .replace(/\s+\[[^\]]*\]\s*$/, "")             // [Category] (Archidekt / ManaBox)
      .replace(/\s+\([A-Za-z0-9]{2,6}\)(\s+[\w\-★†]+)?(\s+\*?[A-Za-z]+\*?)?\s*$/, "") // (SET) 123 foil
      .replace(/\s+\/\/?\s*$/, "")
      .trim();
  }

  /* A CSV export (ManaBox, Moxfield, Archidekt, Deckbox): one row per card
   * with a header naming the columns. Returns null when it isn't one. */
  function csvRow(line) {
    var out = [], cur = "", q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === "," || ch === ";" || ch === "\t") { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function parseCsv(lines) {
    var head = csvRow(lines[0]).map(function (h) { return h.toLowerCase(); });
    function col(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var cName = col(/^(card )?name$/), cQty = col(/^(quantity|count|qty|amount)$/);
    if (cName < 0 || cQty < 0) return null;
    var cSet = col(/^(set( code)?|edition( code)?)$/), cNum = col(/^(collector( number|_number)?|card number|number)$/);
    var cBoard = col(/^(board|section|category|categories)$/);
    var entries = [];
    lines.slice(1).forEach(function (raw) {
      if (!raw.trim()) return;
      var r = csvRow(raw), name = (r[cName] || "").trim();
      if (!name) return;
      var board = cBoard >= 0 ? (r[cBoard] || "").toLowerCase() : "";
      if (/side|maybe|consider|token/.test(board)) return;
      var e = { name: name, qty: parseInt(r[cQty], 10) || 1, commander: /comm|coman/.test(board) };
      if (cSet >= 0 && /^[a-z0-9]{2,6}$/i.test(r[cSet] || "") && cNum >= 0 && r[cNum]) { e.set = r[cSet].toLowerCase(); e.num = r[cNum]; }
      entries.push(e);
    });
    return entries;
  }

  /* Returns { entries: [{name, qty, commander}], errors: [line] } */
  function parseList(text) {
    var entries = [], errors = [], section = "deck", sawCommanderHeader = false;
    var lines = String(text || "").replace(/\r/g, "").split("\n");
    var first = lines.filter(function (x) { return x.trim(); });
    var csv = first.length > 1 && /[,;\t]/.test(first[0]) && /name/i.test(first[0]) ? parseCsv(first) : null;
    if (csv) return mergeEntries(csv, [], csv.some(function (e) { return e.commander; }));
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var sec = line.match(SECTION);
      if (sec) {
        var w = sec[1].toLowerCase();
        if (/^comm|^coman/.test(w)) { section = "commander"; sawCommanderHeader = true; }
        else if (/side|maybe|consider|token|companion|about|name/.test(w)) section = "skip";
        else section = "deck";
        return;
      }
      if (/^(SB:|\/\/)/i.test(line)) return;
      var m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
      var qty = 1, rest = line;
      if (m) { qty = parseInt(m[1], 10); rest = m[2]; }
      var isCmdr = section === "commander" || /\*CMDR\*|\[commander[^\]]*\]/i.test(rest);
      // "(SLD) 2223": set and collector number, used when the name is a
      // Secret Lair or Universes Beyond alias that Scryfall can't match.
      var pr = rest.match(/\(([A-Za-z0-9]{2,6})\)\s+([A-Za-z0-9][A-Za-z0-9\-★]*)/);
      var name = cleanName(rest.replace(/\*CMDR\*/i, ""));
      if (!name) { errors.push(raw); return; }
      if (section === "skip") return;
      var e = { name: name, qty: qty, commander: isCmdr };
      if (pr) { e.set = pr[1].toLowerCase(); e.num = pr[2]; }
      entries.push(e);
    });
    return mergeEntries(entries, errors, sawCommanderHeader);
  }
  // Merge duplicates (basic lands listed twice, etc.).
  function mergeEntries(entries, errors, sawCommanderHeader) {
    var byName = {}, merged = [];
    entries.forEach(function (e) {
      var k = e.name.toLowerCase() + (e.commander ? "|c" : "");
      if (byName[k]) byName[k].qty += e.qty;
      else { byName[k] = e; merged.push(e); }
    });
    return { entries: merged, errors: errors, commanderHeader: sawCommanderHeader };
  }

  // ------------------------------------------------------------ links
  function moxfieldId(url) {
    var m = String(url).match(/moxfield\.com\/decks\/([A-Za-z0-9_\-]+)/);
    return m ? m[1] : null;
  }

  function manaboxId(url) {
    var m = String(url).match(/manabox\.app\/decks\/([A-Za-z0-9_\-]+)/);
    return m ? m[1] : null;
  }

  /* Tries Moxfield's public API from the browser. Moxfield often refuses
   * requests from other sites; the caller then asks for the text export. */
  function fetchMoxfield(url, fetchFn) {
    var id = moxfieldId(url);
    if (!id) return Promise.reject(new Error(L("No reconozco ese link de Moxfield.")));
    fetchFn = fetchFn || fetch;
    return fetchFn("https://api2.moxfield.com/v3/decks/all/" + id)
      .then(function (r) {
        if (!r.ok) throw new Error(L("Moxfield respondió ") + r.status);
        return r.json();
      })
      .then(function (d) {
        var lines = ["Commander"];
        var boards = d.boards || {};
        function add(board) {
          var cards = (boards[board] && boards[board].cards) || {};
          Object.keys(cards).forEach(function (k) {
            var c = cards[k];
            lines.push(c.quantity + " " + c.card.name);
          });
        }
        add("commanders");
        lines.push("", "Deck");
        add("mainboard");
        return { name: d.name || L("Mazo de Moxfield"), text: lines.join("\n") };
      });
  }

  // ------------------------------------------------------------ Scryfall
  var cache = {};   // lowercased name -> scryfall card

  function frontName(n) { return n.split(/\s*\/\/?\s*/)[0].trim(); }

  var NOT_GAME = /^(front_card|art_series|token|double_faced_token|emblem|vanguard|scheme|planar)$/;
  function lookup(names, fetchFn, onProgress, hints) {
    fetchFn = fetchFn || fetch;
    var want = [], seen = {};
    names.forEach(function (n) {
      var k = n.toLowerCase();
      if (!cache[k] && !seen[k]) { seen[k] = true; want.push(n); }
    });
    var chunks = [];
    for (var i = 0; i < want.length; i += 75) chunks.push(want.slice(i, i + 75));
    var notFound = [], done = 0;
    function one(chunk) {
      var ids = chunk.map(function (n) { return { name: frontName(n) }; });
      return fetchFn("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ identifiers: ids })
      }).then(function (r) {
        if (!r.ok) throw new Error(L("Scryfall respondió ") + r.status);
        return r.json();
      }).then(function (d) {
        (d.data || []).forEach(function (c) {
          // Scryfall can answer a split card's front name ("Armed") with a
          // non-game card of that name (art cards, memorabilia): skip those.
          if (NOT_GAME.test(c.layout || "") || c.set_type === "memorabilia") return;
          cache[c.name.toLowerCase()] = c;
          cache[frontName(c.name).toLowerCase()] = c;
          (c.card_faces || []).forEach(function (f) { cache[f.name.toLowerCase()] = c; });
        });
        done += chunk.length;
        if (onProgress) onProgress(done, want.length);
      });
    }
    // Scryfall asks for ~10 requests a second at most: go one at a time.
    var p = Promise.resolve();
    chunks.forEach(function (ch) {
      p = p.then(function () { return one(ch); })
           .then(function () { return new Promise(function (r) { setTimeout(r, 110); }); });
    });
    // Names Scryfall didn't know: try their printing (set + number) instead.
    return p.then(function () {
      var retry = (hints || []).filter(function (h) {
        return h.set && h.num && !cache[h.name.toLowerCase()] && !cache[frontName(h.name).toLowerCase()];
      }).slice(0, 75);
      if (!retry.length) return;
      return fetchFn("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ identifiers: retry.map(function (h) { return { set: h.set, collector_number: h.num }; }) })
      }).then(function (r) { return r.ok ? r.json() : { data: [] }; }).then(function (d) {
        (d.data || []).forEach(function (c) {
          cache[c.name.toLowerCase()] = c;
          retry.forEach(function (h) {
            if (h.set === c.set && String(h.num) === String(c.collector_number)) cache[h.name.toLowerCase()] = c;
          });
        });
      }).catch(function () { /* keep the names as not found */ });
    }).then(function () {
      // Still missing (often split or double-faced cards): ask by exact name.
      var miss = names.filter(function (n) { return !cache[n.toLowerCase()] && !cache[frontName(n).toLowerCase()]; }).slice(0, 12);
      return miss.reduce(function (q, n) {
        return q.then(function () {
          return fetchFn("https://api.scryfall.com/cards/named?exact=" + encodeURIComponent(n), { headers: { "Accept": "application/json" } })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (c) {
              if (!c || !c.name || NOT_GAME.test(c.layout || "")) return;
              cache[n.toLowerCase()] = c; cache[c.name.toLowerCase()] = c;
            }, function () { /* offline */ })
            .then(function () { return new Promise(function (r) { setTimeout(r, 110); }); });
        });
      }, Promise.resolve());
    }).then(function () {
      var out = {};
      names.forEach(function (n) {
        var c = cache[n.toLowerCase()] || cache[frontName(n).toLowerCase()];
        if (c) out[n] = c; else notFound.push(n);
      });
      return { cards: out, notFound: notFound };
    });
  }

  // ------------------------------------------------------------ classify
  function faces(c) { return c.card_faces && c.card_faces.length ? c.card_faces : [c]; }
  function oracle(c) {
    return faces(c).map(function (f) { return f.oracle_text || ""; }).join("\n");
  }
  function noReminder(t) { return t.replace(/\([^)]*\)/g, ""); }
  function frontOracle(c) { return noReminder(faces(c)[0].oracle_text || c.oracle_text || ""); }
  function frontType(c) { return (faces(c)[0].type_line || c.type_line || ""); }

  var WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, x: 3 };

  function enterTapped(text) {
    // "enters tapped" / "enters the battlefield tapped", unless there's a way
    // around it (shocklands, checklands, fastlands...).
    if (!/enters(?: the battlefield)? tapped/i.test(text)) return false;
    if (/unless|you may pay|if you don't|if you control|if it's not your/i.test(text)) return false;
    return true;
  }

  function landKind(c, text) {
    if (/search your library for an? .*(land|forest|island|swamp|mountain|plains)/i.test(text) &&
        /sacrifice/i.test(text) && /put it onto the battlefield(?! tapped)/i.test(text) &&
        !/add \{/i.test(text)) return "fetch";
    if (enterTapped(text)) return "tapland";
    if (/put it onto the battlefield tapped/i.test(text) && /sacrifice/i.test(text)) return "tapland";
    return "land";
  }

  function drawCount(text) {
    var m = text.match(/\bdraws? (a|an|one|two|three|four|five|six|seven|x) cards?\b/i);
    return m ? WORD_NUM[m[1].toLowerCase()] : 0;
  }

  var FAST_MANA = { "sol ring": 1, "mana crypt": 1, "mana vault": 1, "grim monolith": 1, "jeweled lotus": 1, "chrome mox": 1, "mox diamond": 1, "mox opal": 1, "lotus petal": 1 };

  /* Returns {kind, mv, note} for one card. */
  function classify(c) {
    var type = frontType(c), text = frontOracle(c), all = oracle(c);
    var mv = Math.round(c.cmc || 0);
    var name = (c.name || "").toLowerCase();
    var isLandFront = /\bLand\b/.test(type);
    if (isLandFront) return { kind: landKind(c, text), mv: 0 };
    // Modal double-faced spell // land: counted as a land (the simulator has
    // no MDFCs). Back face that enters tapped counts as a tapped land.
    if (c.layout === "modal_dfc" && c.card_faces && /\bLand\b/.test(c.card_faces[1].type_line || "")) {
      var back = c.card_faces[1].oracle_text || "";
      return { kind: enterTapped(back) ? "tapland" : "land", mv: 0, note: L("MDFC: cuenta como tierra") };
    }
    if (FAST_MANA[frontName(name)]) return { kind: "sol", mv: 1 };
    var makesMana = /\{T\}[^:.]*: Add /i.test(text);
    var creature = /\bCreature\b/.test(type);
    if (makesMana && /\bArtifact\b/.test(type) && !creature && mv <= 3) return { kind: "rock", mv: 2 };
    if (makesMana && creature && mv <= 2) return { kind: "dork", mv: 1 };
    // Land auras that make mana (Wild Growth, Utopia Sprawl, Gift of Paradise).
    if (/Aura/.test(type) && /Enchant (?:land|Forest)/i.test(text) && /\badds?\b|Add /i.test(text) && mv <= 3)
      return { kind: "rock", mv: 2 };
    // Creatures that fetch a land onto the battlefield when they enter (Wood Elves).
    if (creature && mv <= 3 && /When [^.]*enters[^.]*search your library for [^.]*land[^.]*onto the battlefield/i.test(text))
      return { kind: "growth", mv: 2 };
    // Land search that puts lands onto the battlefield.
    if (/search your library for (?:up to )?(?:a|an|one|two|three)? ?(?:basic )?(?:land|forest|island|swamp|mountain|plains)/i.test(text) &&
        /onto the battlefield/i.test(text) && !/sacrifice (?:a|an|another) creature/i.test(text) &&
        /\b(Sorcery|Instant|Enchantment)\b/.test(type) && mv <= 4) {
      if (/(two|up to two) basic land cards|(two|up to two) land cards|put one onto the battlefield tapped and the other into your hand|for (?:up to )?two/i.test(text) || mv >= 3)
        return mv <= 4 ? { kind: "cultivate", mv: 3 } : { kind: "spell", mv: mv };
      return { kind: "growth", mv: 2 };
    }
    // Wheels: everyone throws away (or shuffles away) their hand and draws a
    // new one (Wheel of Fortune, Windfall, Timetwister, Echo of Eons...).
    if (/each player (?:discards|shuffles|puts)[^.]*\bhand\b[^.]*(?:\.|,)?\s*(?:then )?(?:each player )?draws?/i.test(all) ||
        /each player discards (?:their|his or her) hand/i.test(all) ||
        /discards? (?:their|his or her|your) hand,? (?:and|then) draws? seven/i.test(all))
      return { kind: "wheel", mv: 3 };
    var n = drawCount(text);
    var instantSorc = /\b(Instant|Sorcery)\b/.test(type);
    if (instantSorc && n && mv <= 5) {
      if (n >= 2 && mv >= 4) return { kind: "draw3", mv: 4 };
      if (n >= 3 && mv === 3) return { kind: "draw3", mv: 4 };
      if (n >= 2) return { kind: "draw2", mv: 2 };
      if (n === 1 && mv <= 2) return { kind: "cantrip", mv: 1 };
    }
    // Repeating draw: "at the beginning of..." / "whenever..." draw.
    if (!instantSorc && mv <= 5 && /(at the beginning of|whenever)[^.]*\bdraws? (a|an|one|two) cards?/i.test(text) &&
        !/^When [^.]*enters/i.test(text)) return { kind: "engine", mv: 3 };
    if (/(at the beginning of|whenever)[^.]*\.[^.]*\bdraw (a|an|one) cards?/i.test(text) && !instantSorc && mv <= 4 &&
        /\b(Enchantment|Artifact)\b/.test(type)) return { kind: "engine", mv: 3 };
    if (creature && mv <= 3 && /When [^.]*enters[^.]*draw (a|an|one|two) cards?/i.test(text)) return { kind: "value", mv: 2 };
    return { kind: "spell", mv: Math.max(1, Math.min(8, mv || 1)) };
  }

  var COLOR_ORDER = "WUBRG";
  function identity(c) {
    return (c.color_identity || []).slice().sort(function (a, b) {
      return COLOR_ORDER.indexOf(a) - COLOR_ORDER.indexOf(b);
    }).join("");
  }

  function makesAllColorsUnused(c, colors) {
    if (!colors) return false;
    var text = oracle(c);
    if (/any color|mana of any type|any one color|in your commander's color identity/i.test(text)) return true;
    var made = c.produced_mana || [];
    return colors.split("").every(function (k) { return made.indexOf(k) >= 0; });
  }

  function isCommanderCandidate(c) {
    var t = frontType(c), txt = oracle(c);
    return (/Legendary/.test(t) && /Creature/.test(t)) || /can be your commander/i.test(txt);
  }


  // ------------------------------------------------------------ roles and themes
  // Short tags read from the Oracle text, used by the advisor to work out
  // what the deck is trying to do and how hungry for mana it is.
  var TAG_RULES = [
    // mana sinks and big mana
    ["xspell",   function (c, t, ty) { return /\{X\}/.test(c.mana_cost || "") || (c.card_faces || []).some(function (f) { return /\{X\}/.test(f.mana_cost || ""); }); }],
    ["sink",     function (c, t, ty) { return !/\bLand\b/.test(ty) && hasSink(t); }],
    ["equip",    function (c, t) { return /\bEquip(?: [^{]*)? \{/.test(t); }],
    // incidental and explosive ramp
    ["treasure", function (c, t) { return /creates? [^.]*Treasure/i.test(t); }],
    ["reducer",  function (c, t) { return /(?:spells?|abilities) [^.]*cost[s]? \{\d\} less|costs? \{\d\} less to (?:cast|activate)/i.test(t); }],
    ["doubler",  function (c, t) { return /tap (?:a|an) [^.]*for mana, (?:add|it produces)|adds? (?:one )?(?:additional|an additional) [^.]*mana|produces? (?:twice|three times) as much/i.test(t); }],
    ["ritual",   function (c, t, ty) { return /\b(Instant|Sorcery)\b/.test(ty) && /\bAdd \{/.test(t); }],
    ["extraland",function (c, t) { return /play an additional land|play (?:two|any number of) additional lands|put a land card from your hand onto the battlefield/i.test(t); }],
    ["landfall", function (c, t) { return /Landfall|whenever (?:a|one or more) lands? (?:you control )?enters?(?: the battlefield)?(?: under your control)?/i.test(t); }],
    // interaction
    ["wipe",     function (c, t) { return /\bOverload \{/.test(t) && /target (?:nonland )?(?:creature|permanent)/i.test(t) || /(?:destroy|exile) all (?:other )?(?:nonland )?(?:creatures|permanents|artifacts|enchantments|nonland permanents)(?! you control)|(?:return|exile) (?:all|each) nonland permanents? (?:you don't control|your opponents control)|all creatures get -\d|deals? \d+ damage to each creature|each player sacrifices (?:all|a|two|three)|return all (?:other )?nonland permanents/i.test(t); }],
    ["removal",  function (c, t) { return /(?:destroy|exile) (?:up to (?:one|two) )?target|deals? (?:\d+|X) damage to (?:any target|target (?:creature|planeswalker))|return target (?:nonland )?(?:creature|permanent|artifact|enchantment)[^.]* to its owner's hand|target (?:player|opponent) sacrifices|gets? -\d+\/-\d+ until/i.test(t); }],
    ["counter",  function (c, t) { return /counter target (?:spell|noncreature|creature|activated|instant)/i.test(t); }],
    ["protect",  function (c, t) { return /(?:gain|have|has|gets? [^.]*and has) (?:hexproof|indestructible|shroud|protection)[^.]*(?:creatures you control|your commander|until end of turn)|creatures you control (?:gain|have) (?:hexproof|indestructible)|(?:equipped|enchanted) creature (?:has|gets [^.]*and has|gains) [^.]*(?:hexproof|shroud|indestructible|protection from)|target (?:creature|permanent) you control (?:gains?|has) (?:hexproof|indestructible|shroud|protection)/i.test(t); }],
    ["tutor",    function (c, t) { return /search your library for (?:a|an|up to one|two) (?!basic|land|[a-z ]*land card|Forest|Island|Swamp|Mountain|Plains)/i.test(t); }],
    // win conditions
    ["finisher", function (c, t) { return /you win the game|each opponent loses (?:\d+|X|half)|creatures you control get \+(?:\d|X)\/\+(?:\d|X) and gain trample|creatures you control get \+X\/\+X|extra combat|deals? damage equal to [^.]* to each opponent|infect|loses? the game/i.test(t); }],
    // ways to win beyond combat (each one is a "route" in the advisor)
    ["drawpunish", function (c, t) { return /whenever an? (?:opponent|player) draws? (?:a|their \w+) card[^.]*(?:damage|loses? \d+ life|lose \d+ life)/i.test(t); }],
    ["groupdraw",  function (c, t) { return /(?:each|target) (?:player|opponent) draws|each player (?:shuffles|discards)[^.]*(?:then )?draws|draws? seven cards|that player draws (?:\w+ )?cards/i.test(t); }],
    ["discardpunish", function (c, t) { return /whenever an? (?:opponent|player) discards (?:a|one or more) cards?[^.]*(?:damage|loses? \d+ life|lose \d+ life)/i.test(t); }],
    ["discard",    function (c, t) { return /(?:each|target) (?:player|opponent) discards|each player discards|discards? (?:their|his or her) hand|that player discards/i.test(t); }],
    ["poison",     function (c, t) { return /\binfect\b|\btoxic \d|poison counters?|\bpoisonous\b/i.test(t); }],
    ["drain",      function (c, t) { return /whenever[^.]*(?:each opponent loses \d+ life|deals? \d+ damage to each opponent|target opponent loses \d+ life)|whenever an opponent loses life, you gain|whenever you gain life, (?:target|each) opponent loses/i.test(t); }],
    ["spellburn",  function (c, t) { return /whenever you cast (?:an? )?(?:instant|sorcery|noncreature)[^.]*(?:damage to each opponent|each opponent loses)/i.test(t); }],
    ["altwin",     function (c, t) { return /you win the game|(?:target|that) player loses the game|each opponent loses the game/i.test(t); }],
    ["extraturn",  function (c, t) { return /takes? an extra turn|takes? (?:two|X) extra turns|extra turn after this one/i.test(t); }],
    ["millwin",    function (c, t) { return /(?:target|each) (?:opponent|player) mills (?:\d+|X|half|cards equal)|mills? (?:\d{2}|half)/i.test(t); }],
    // themes
    ["tokens",   function (c, t) { return /creates? [^.]*(?:creature )?tokens?/i.test(t) && !/creates? (?:a|one|an|X|two|three)? ?(?:tapped )?(?:Treasure|Clue|Food|Blood|Map|Gold)/i.test(t.replace(/\n/g, " ")) || /(?:tokens? you control|for each (?:creature )?token)/i.test(t); }],
    ["counters", function (c, t) { return /\+1\/\+1 counters?|proliferate/i.test(t); }],
    ["spells",   function (c, t, ty) { return /instant (?:or|and) sorcery|noncreature spell|whenever you cast (?:an? )?(?:instant|sorcery)|magecraft|copy target (?:instant|sorcery)/i.test(t); }],
    ["artifacts",function (c, t, ty) { return /\bartifacts? (?:you control|spell)|whenever (?:an? )?artifact|for each artifact|affinity for artifacts|improvise/i.test(t); }],
    ["enchant",  function (c, t) { return /enchantment spell|whenever (?:an? )?(?:another )?enchantment|constellation|for each enchantment|enchantments you control/i.test(t); }],
    ["voltron",  function (c, t, ty) { return /\b(Equipment|Aura)\b/.test(ty) && /(?:equipped|enchanted) creature (?:gets|has)/i.test(t) || /equipped creature|attach|for each (?:Aura|Equipment)/i.test(t) && !/\b(Equipment|Aura)\b/.test(ty); }],
    ["sacrifice",function (c, t) { return /sacrifice (?:a|an|another|one or more) (?:creature|permanent|artifact|token)|whenever (?:a|another|one or more)[^.]*creatures?[^.]*(?:you control )?dies?/i.test(t); }],
    ["graveyard",function (c, t) { return /from your graveyard|mill|cards? in your graveyard|return target [^.]*card from (?:your|a) graveyard|reanimate|flashback|escape|unearth/i.test(t); }],
    ["lifegain", function (c, t) { return /whenever you gain life|lifelink|gain \d+ life|you gain life equal/i.test(t); }],
    ["blink",    function (c, t) { return /exile (?:another )?target [^.]*(?:you control|creature)[^.]*,? then return|return (?:it|that card|those cards|the exiled card) to the battlefield/i.test(t); }],
    ["dice",     function (c, t) { return /\broll(?:s|ed)? (?:a|one|two|three|that many|X|an additional)? ?(?:six|four|eight|ten|twelve|twenty)?-?(?:sided )?(?:die|dice|d\d+)|whenever you roll/i.test(t); }],
    ["copy",     function (c, t) { return /\bcopy of (?:target|a|an|that|another|it|each|enchanted|equipped|any)|tokens? that(?:'s| are) (?:a )?cop(?:y|ies)|becomes? a copy|create (?:a|X) cop(?:y|ies)|enter as a copy/i.test(t); }],
    ["evasion",  function (c, t) { return /can't be blocked|unblockable|islandwalk|landwalk|has shadow|can't block (?:it|this)/i.test(t); }],
    ["haste",    function (c, t) { return /\bhaste\b|as though (?:it|they) had haste/i.test(t); }],
    ["actcheap", function (c, t) { return /activated abilities [^.]*cost \{\d\} less|untap (?:target|all|each) (?:creature|permanent)s?/i.test(t); }],
    ["draw",     function (c, t) { return /\bdraws? (?:a|one|two|three|X|that many|cards?)/i.test(t); }]
  ];
  // An activated ability that costs mana (not a plain mana ability).
  function hasSink(t) {
    var lines = t.split("\n");
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].replace(/^[^:]*?—\s*/, "");
      var m = /^([^:"]{0,80}?):\s*(.*)$/.exec(ln);
      if (!m) continue;
      var cost = m[1], eff = m[2];
      if (!/\{(?:\d+|X|[WUBRGC]|[WUBRG]\/[WUBRGP])\}/.test(cost)) continue;
      if (/^Add \{|^Add (?:one|two|three) mana/i.test(eff)) continue;
      if (/^(?:Equip|Cycling|Ninjutsu|Unearth|Flashback|Embalm|Eternalize)/i.test(cost)) continue;
      return true;
    }
    return false;
  }
  var TAG_VERSION = 8;
  function price(c) {
    var p = c.prices || {}, v = parseFloat(p.usd || p.usd_foil || p.usd_etched || "");
    return isNaN(v) ? null : v;
  }
  function power(c) { var p = parseInt(faces(c)[0].power || c.power, 10); return isNaN(p) ? null : p; }
  function tagCard(c) {
    var ty = faces(c).map(function (f) { return f.type_line || ""; }).join(" // ") || c.type_line || "";
    var t = noReminder(oracle(c));
    var out = [];
    TAG_RULES.forEach(function (r) { try { if (r[1](c, t, ty)) out.push(r[0]); } catch (e) { /* skip */ } });
    return out;
  }
  function subtypes(c) {
    var ty = frontType(c);
    if (!/\bCreature\b/.test(ty) && !/\bKindred|Tribal\b/.test(ty)) return [];
    var parts = ty.split(/\s+—\s+/);
    return parts.length > 1 ? parts[1].split(/\s+/) : [];
  }

  function cardEntry(c, qty) {
    var auto = classify(c);
    var img = c.image_uris || (c.card_faces && c.card_faces[0].image_uris) || {};
    return {
      name: c.name, qty: qty, kind: auto.kind, mv: auto.mv, auto: auto.kind, note: auto.note || "",
      cmc: Math.round(c.cmc || 0), type: frontType(c), identity: identity(c),
      legendary: isCommanderCandidate(c),
      produced: c.produced_mana || [],
      anyColor: /any color|mana of any type|any one color|in your commander's color identity/i.test(oracle(c)),
      img: img.normal || img.small || "", art: img.art_crop || "", artist: c.artist || "",
      tags: tagCard(c), sub: subtypes(c), gc: !!c.game_changer, tv: TAG_VERSION,
      legend: /\bLegendary\b/.test(frontType(c)), pow: power(c), rank: c.edhrec_rank || null,
      cost: faces(c)[0].mana_cost || c.mana_cost || "", usd: price(c), legal: (c.legalities || {}).commander || null,
      inst: /\bInstant\b/.test(frontType(c)) || /\bFlash\b/.test((c.keywords || []).join(" ")),
      text: isCommanderCandidate(c) ? noReminder(oracle(c)).slice(0, 900) : undefined
    };
  }

  /* Build the deck model from parsed entries + Scryfall cards. */
  function buildModel(parsed, cards, name) {
    var list = [], commanders = [];
    parsed.entries.forEach(function (e) {
      var c = cards[e.name];
      if (!c) return;
      var item = cardEntry(c, e.qty);
      if (e.commander) commanders.push(item); else list.push(item);
    });
    var total = list.reduce(function (a, x) { return a + x.qty; }, 0);
    // No commander marked: a 100-card list has it in there somewhere. Take a
    // legendary creature, preferring the first line (Moxfield and ManaBox
    // put it first) or the last one (some exports put it at the end).
    if (!commanders.length) {
      var cands = list.filter(function (x) { return x.qty === 1 && x.legendary; });
      if (cands.length && total >= 100) {
        var first = list[0], last = list[list.length - 1];
        var pick = first && first.legendary && first.qty === 1 ? first :
                   last && last.legendary && last.qty === 1 ? last : cands[0];
        commanders.push(pick);
        list.splice(list.indexOf(pick), 1);
      }
    }
    return {
      name: name || (commanders[0] ? commanders[0].name : L("Mi mazo")),
      cards: list,
      commanderCards: commanders,
      createdAt: Date.now()
    };
  }

  function makesAll(x, colors) {
    if (!colors || colors.length < 2) return false;
    if (x.anyColor) return true;
    return colors.split("").every(function (k) { return (x.produced || []).indexOf(k) >= 0; });
  }

  function deckColors(model) {
    var s = (model.commanderCards || []).map(function (c) { return c.identity || ""; }).join("");
    return COLOR_ORDER.split("").filter(function (k) { return s.indexOf(k) >= 0; }).join("");
  }

  /* Model -> counts the simulator needs. */
  function summarize(model) {
    var s = { colors: deckColors(model), lands: 0, tapped: 0, fetches: 0, rampMix: {}, drawMix: {}, curve: {}, ramp: 0, draw: 0,
              spells: 0, allColorLands: 0, total: 0, mvSum: 0, nonland: 0, cheap: 0, top: 0 };
    RAMP_KINDS.forEach(function (k) { s.rampMix[k] = 0; });
    DRAW_KINDS.forEach(function (k) { s.drawMix[k] = 0; });
    model.cards.forEach(function (x) {
      s.total += x.qty;
      if (LAND_KINDS.indexOf(x.kind) >= 0) {
        s.lands += x.qty;
        if (x.kind === "tapland") s.tapped += x.qty;
        if (x.kind === "fetch") s.fetches += x.qty;
        if (makesAll(x, s.colors)) s.allColorLands += x.qty;
        return;
      }
      s.nonland += x.qty;
      s.mvSum += x.qty * x.cmc;
      if (x.cmc <= 2) s.cheap += x.qty;
      if (x.cmc >= 6) s.top += x.qty;
      if (RAMP_KINDS.indexOf(x.kind) >= 0) { s.rampMix[x.kind] += x.qty; s.ramp += x.qty; }
      else if (DRAW_KINDS.indexOf(x.kind) >= 0) { s.drawMix[x.kind] += x.qty; s.draw += x.qty; }
      else { var mv = Math.max(1, Math.min(8, x.mv)); s.curve[mv] = (s.curve[mv] || 0) + x.qty; s.spells += x.qty; }
    });
    s.avg = s.nonland ? s.mvSum / s.nonland : 0;
    var cmd = model.commanderCards || [];
    s.commander = cmd.length ? Math.max.apply(null, cmd.map(function (c) { return c.cmc; })) : 4;
    return s;
  }

  var api = { parseList: parseList, lookup: lookup, classify: classify, buildModel: buildModel,
              summarize: summarize, fetchMoxfield: fetchMoxfield, tagCard: tagCard, cardEntry: cardEntry, TAG_VERSION: TAG_VERSION,
              moxfieldId: moxfieldId, manaboxId: manaboxId, deckColors: deckColors, KINDS: KINDS, LAND_KINDS: LAND_KINDS,
              RAMP_KINDS: RAMP_KINDS, DRAW_KINDS: DRAW_KINDS, _cache: cache };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DeckTools = api;
})(typeof self !== "undefined" ? self : this);
