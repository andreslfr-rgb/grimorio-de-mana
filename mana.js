/* Grimorio de Maná: mana-base checks done with exact probabilities
 * (hypergeometric math over the real deck size), in the spirit of Frank
 * Karsten's work and of the mana analysis EDHcheck publishes:
 *  - colour sources: for each colour, the hardest pip requirement in the
 *    list, the sources needed to cast it on time 90% of the time, and the
 *    sources the deck has (lands, rocks and dorks that make the colour);
 *  - tipping point: first turn with a 90% chance of enough lands for the
 *    deck's average mana value;
 *  - Karsten's 99-card land regression: 31.42 + 3.13 x avg MV - 0.28 x ramp;
 *  - how early a combo can be put together. */
(function (root) {
  "use strict";
  var LANDS = ["land", "tapland", "fetch"];
  var RAMPK = ["sol", "dork", "rock", "growth", "cultivate"];
  var COLORS = ["W", "U", "B", "R", "G"];

  // log C(n, k)
  var LF = [0];
  function lf(n) { for (var i = LF.length; i <= n; i++) LF[i] = LF[i - 1] + Math.log(i); return LF[n]; }
  function lc(n, k) { return k < 0 || k > n ? -Infinity : lf(n) - lf(k) - lf(n - k); }
  // P(at least k successes) drawing n cards from N with K successes.
  function atLeast(N, K, n, k) {
    if (k <= 0) return 1;
    n = Math.min(n, N);
    var p = 0, den = lc(N, n);
    for (var i = k; i <= Math.min(n, K); i++) p += Math.exp(lc(K, i) + lc(N - K, n - i) - den);
    return Math.min(1, p);
  }
  // Karsten's way: P(at least k of the colour | at least t mana sources),
  // with K coloured sources among M mana sources in an N-card deck, n seen.
  function onCurve(N, M, K, n, t, k) {
    n = Math.min(n, N); K = Math.min(K, M);
    var den = lc(N, n), both = 0, cond = 0;
    for (var i = 0; i <= Math.min(K, n); i++) {
      for (var j = 0; j <= Math.min(M - K, n - i); j++) {
        if (i + j < t) continue;
        var p = Math.exp(lc(K, i) + lc(M - K, j) + lc(N - M, n - i - j) - den);
        cond += p; if (i >= k) both += p;
      }
    }
    return cond > 0 ? both / cond : 0;
  }
  // P(all j specific cards are among the n cards seen).
  function allOf(N, j, n) { return j > n ? 0 : Math.exp(lc(N - j, n - j) - lc(N, n)); }
  // Cards seen by turn t in Commander: 7 in hand plus one draw per turn
  // (the first player skips the first draw; we count it, as EDHcheck does).
  function seen(t) { return 7 + t; }

  function pips(cost) {
    var out = { W: 0, U: 0, B: 0, R: 0, G: 0, hy: [] };
    String(cost || "").replace(/\{([^}]+)\}/g, function (m, sym) {
      if (/\/P$/.test(sym)) return m;                   // Phyrexian: can be paid with life
      if (/^[WUBRG]$/.test(sym)) { out[sym]++; return m; }
      var hy = sym.split("/").filter(function (c) { return COLORS.indexOf(c) >= 0; });
      if (hy.length === 2) out.hy.push(hy.join(""));
      else if (hy.length === 1 && /^2\//.test(sym)) { /* {2/W}: can be paid with 2 generic */ }
      return m;
    });
    return out;
  }
  function makes(x, c, ids) {
    if (x.kind === "fetch") return ids.indexOf(c) >= 0;
    if (x.anyColor) return true;
    return (x.produced || []).indexOf(c) >= 0;
  }

  /* model: deck model; ids: the deck's colours ("WUB"). Returns per colour:
   * {color, sources, need, card, turn, pips, p}. */
  function colorCheck(model, ids) {
    ids = String(ids || "").split("").filter(function (c) { return COLORS.indexOf(c) >= 0; });
    var all = model.cards, N = all.reduce(function (a, x) { return a + (x.qty || 1); }, 0) || 99;
    var src = {};
    ids.forEach(function (c) {
      src[c] = all.reduce(function (a, x) {
        var k = x.kind, ok;
        if (k === "growth" || k === "cultivate") ok = true;          // they fetch a basic of that colour
        else ok = (LANDS.indexOf(k) >= 0 || k === "rock" || k === "dork" || k === "sol") && makes(x, c, ids);
        return a + (ok ? (x.qty || 1) : 0);
      }, 0);
    });
    var M = all.reduce(function (a, x) { return a + (LANDS.indexOf(x.kind) >= 0 || RAMPK.indexOf(x.kind) >= 0 ? (x.qty || 1) : 0); }, 0);
    var spells = all.concat(model.commanderCards || []).filter(function (x) { return LANDS.indexOf(x.kind) < 0 && x.cost; });
    var out = [];
    ids.forEach(function (c) {
      var worst = null;
      spells.forEach(function (x) {
        var pp = pips(x.cost), k = pp[c];
        var hyk = pp.hy.filter(function (h) { return h.indexOf(c) >= 0; }).length;
        if (!k && !hyk) return;
        var t = Math.max(1, x.cmc || 0) + (x.inst || /\{X\}/.test(x.cost) ? 2 : 0);
        var K = src[c];
        // a hybrid pip can also be paid by the other colour's sources
        if (!k && hyk) {
          var other = pp.hy.filter(function (h) { return h.indexOf(c) >= 0; })[0].replace(c, "");
          K = Math.max(K, src[other] || 0); k = hyk;
        }
        var lt = Math.max(k, Math.min(t, x.cmc || 1));
        var p = onCurve(N, M, Math.min(K, M), seen(t), lt, k);
        var need = 0;
        for (var s = k; s <= M; s++) if (onCurve(N, M, s, seen(t), lt, k) >= 0.9) { need = s; break; }
        if (!need) need = M + 1;
        var cand = { color: c, card: x.name, cmd: (model.commanderCards || []).indexOf(x) >= 0, pips: k, turn: t, need: need, p: p };
        if (!worst || cand.need > worst.need || cand.need === worst.need && cand.p < worst.p) worst = cand;
      });
      if (worst) { worst.sources = src[c]; out.push(worst); }
      else out.push({ color: c, sources: src[c], need: 0, card: null, p: 1 });
    });
    return out;
  }

  function sourceCounts(model, ids) {
    var all = model.cards, N = all.reduce(function (a, x) { return a + (x.qty || 1); }, 0) || 99;
    var M = all.reduce(function (a, x) { return a + (LANDS.indexOf(x.kind) >= 0 || RAMPK.indexOf(x.kind) >= 0 ? (x.qty || 1) : 0); }, 0);
    var src = {}, landSrc = {};
    ids.forEach(function (c) {
      src[c] = 0; landSrc[c] = 0;
      all.forEach(function (x) {
        var k = x.kind, q = x.qty || 1;
        if (k === "growth" || k === "cultivate") { src[c] += q; return; }
        if ((LANDS.indexOf(k) >= 0 || k === "rock" || k === "dork" || k === "sol") && makes(x, c, ids)) {
          src[c] += q;
          if (LANDS.indexOf(k) >= 0) landSrc[c] += q;
        }
      });
    });
    return { N: N, M: M, src: src, landSrc: landSrc };
  }

  /* Odds of casting each nonland card on its curve turn (an X spell two
   * turns later): the simulation's chance of having that much mana on that
   * turn, times the chance of having its coloured pips (Karsten's way).
   * onCurve[t-1] = P(mana >= t on turn t) from the simulation. */
  function castRates(model, ids, onCurveArr) {
    ids = String(ids || "").split("").filter(function (c) { return COLORS.indexOf(c) >= 0; });
    var sc = sourceCounts(model, ids), out = [];
    model.cards.forEach(function (x) {
      if (LANDS.indexOf(x.kind) >= 0) return;
      var isX = /\{X\}/.test(x.cost || "");
      var t = Math.max(1, x.cmc || 0) + (isX ? 2 : 0);
      var pm = onCurveArr[Math.min(onCurveArr.length, t) - 1];
      if (pm == null) pm = 1;
      var pp = pips(x.cost), pc = 1;
      ids.forEach(function (c) {
        if (!pp[c]) return;
        var lt = Math.max(pp[c], Math.min(t, x.cmc || 1));
        pc *= onCurve(sc.N, sc.M, Math.min(sc.src[c], sc.M), seen(t), lt, pp[c]);
      });
      pp.hy.forEach(function (h) {
        var K = Math.max(sc.src[h[0]] || 0, sc.src[h[1]] || 0);
        pc *= onCurve(sc.N, sc.M, Math.min(K, sc.M), seen(t), Math.min(t, x.cmc || 1), 1);
      });
      out.push({ name: x.name, turn: t, p: pm * pc, x: isX });
    });
    out.sort(function (a, b) { return a.p - b.p; });
    return out;
  }

  /* Colour demand (pips) next to colour supply (lands that make it). */
  function identity(model, ids) {
    ids = String(ids || "").split("").filter(function (c) { return COLORS.indexOf(c) >= 0; });
    var sc = sourceCounts(model, ids), dem = {}, tot = 0, ltot = 0;
    ids.forEach(function (c) { dem[c] = 0; });
    model.cards.concat(model.commanderCards || []).forEach(function (x) {
      if (LANDS.indexOf(x.kind) >= 0) return;
      var pp = pips(x.cost);
      ids.forEach(function (c) { dem[c] += pp[c] * (x.qty || 1); });
      pp.hy.forEach(function (h) { h.split("").forEach(function (c) { if (dem[c] != null) dem[c] += 0.5; }); });
    });
    ids.forEach(function (c) { tot += dem[c]; ltot += sc.landSrc[c]; });
    return ids.map(function (c) {
      return { color: c, pips: Math.round(dem[c]), demand: tot ? dem[c] / tot : 0, lands: sc.landSrc[c], supply: ltot ? sc.landSrc[c] / ltot : 0 };
    });
  }

  /* Mana base grade, 0-100 with a letter, and what took points away. */
  function grade(o) {
    var ded = [];
    if (o.missing > 0) ded.push({ k: "missing", n: o.missing, pts: Math.min(15, Math.round(o.missing * 0.5)) });
    if (o.cast < 0.85) ded.push({ k: "cast", n: o.cast, pts: Math.min(15, Math.round((0.85 - o.cast) * 100)) });
    if (o.tip == null || o.tip >= 3) ded.push({ k: "tip", n: o.tip, pts: o.tip == null ? 15 : o.tip >= 5 ? 15 : o.tip === 4 ? 10 : 6 });
    if (o.landGap >= 3) ded.push({ k: "lands", n: o.landGap, pts: Math.min(10, 2 * o.landGap) });
    if (o.mull > 0.35) ded.push({ k: "mull", n: o.mull, pts: 5 });
    if (o.rampShort >= 2) ded.push({ k: "ramp", n: o.rampShort, pts: Math.min(15, 3 * o.rampShort) });
    var score = Math.max(0, 100 - ded.reduce(function (a, d) { return a + d.pts; }, 0));
    var letter = score >= 92 ? "A+" : score >= 86 ? "A" : score >= 80 ? "A-" : score >= 75 ? "B+" : score >= 69 ? "B" : score >= 62 ? "B-" : score >= 55 ? "C+" : score >= 48 ? "C" : score >= 40 ? "C-" : "D";
    return { score: score, letter: letter, ded: ded };
  }

  /* First turn with a 90% chance of having enough lands for the average MV. */
  function tippingPoint(N, lands, avg) {
    var need = Math.max(1, Math.round(avg));
    for (var t = need; t <= 12; t++) if (atLeast(N, lands, seen(t), need) >= 0.9) return { turn: t, need: need };
    return { turn: null, need: need };
  }

  /* Karsten's 99-card regression; rocks and dorks get partial credit. */
  function karstenLands(avg, s) {
    var mix = s.rampMix || {};
    var r = (mix.growth || 0) + (mix.cultivate || 0) + 0.7 * ((mix.rock || 0) + (mix.dork || 0) + (mix.sol || 0));
    return Math.round(31.42 + 3.13 * avg - 0.28 * r);
  }

  /* How early a combo goes off with its pieces in hand: mana grows a land a
   * turn (plus one from turn 3 with 8+ ramp pieces); each turn we cast the
   * cheapest pieces that fit. Also the chance of drawing them all naturally
   * by that turn (no tutors). */
  function comboTurn(pieces, cmdNames, N, rampN) {
    var costs = pieces.map(function (p) { return p.cmc || 0; }).sort(function (a, b) { return a - b; });
    var left = costs.slice(), t = 0;
    while (left.length && t < 15) {
      t++;
      var mana = t + (rampN >= 8 && t >= 3 ? 1 : 0), i = 0;
      while (i < left.length) { if (left[i] <= mana) { mana -= left[i]; left.splice(i, 1); } else i++; }
    }
    var inLib = pieces.filter(function (p) { return cmdNames.indexOf(p.name) < 0; }).length;
    return { turn: left.length ? null : t, draw: allOf(N, inLib, seen(t)) };
  }

  var api = { atLeast: atLeast, onCurve: onCurve, castRates: castRates, identity: identity, grade: grade, sourceCounts: sourceCounts, allOf: allOf, pips: pips, colorCheck: colorCheck, tippingPoint: tippingPoint, karstenLands: karstenLands, comboTurn: comboTurn };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ManaCheck = api;
})(typeof self !== "undefined" ? self : this);
