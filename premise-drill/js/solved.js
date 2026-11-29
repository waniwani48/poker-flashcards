// premise-drill: PD.solved。「フォールド判断」練習の中身（純粋ロジック。DOM は触らない）。
//   ソルバーで実際に解いたボード（data/solved/<sit>.json）の答えをそのまま出題に使う。目安の並びでは答えを決めない。
//   load(sit) / setData(sit, obj) / has / boardIds / count / note : データの読み込みと参照（読み込みは差し替え可）
//   decode(sit, board)        : コンボごとの状態（F／f／k／K）を、ハンドと区分に結びつける。数が合わなければ null
//   cellView(decoded, size, heroHand) : 13×13 のレンジ表の各マス { hand, kind, part, target }
//   makeItem / buildSession   : 出題。D＝判断（フォールドか続けるか）／N＝全体のフォールド量／P＝区分ごとのフォールド割合
//   summary(rec) / summarize  : 記録（PD.est の pd_est_v1）と終了画面の集計
// コンボの並び順（データ生成側と同じ）：PD.range.HAND_GRID を行→列の順に回し、重み > 0 のハンド（同梱レンジ bb_vs_btn_25）を
//   PD.est.expand の順に並べる。ボードのカードと重なるコンボは飛ばす。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

if (typeof require === 'function') {
  if (!PD.est) { try { require('./est'); } catch (e) { /* 無ければ出題は作れない */ } }
}

PD.solved = (function () {
  'use strict';

  var SESSION_N = 10;
  var PATTERN = 'DDNDDPDDND';
  var DIR = 'data/solved/';
  var SIZES = [33, 75];
  var EPS = 1e-9;
  var BANDS = ['0-25', '25-50', '50-75', '75-100'];
  var BAND_LABEL = { '0-25': '0〜25%', '25-50': '25〜50%', '50-75': '50〜75%', '75-100': '75〜100%' };
  var EDGES = [25, 50, 75];
  var EDGE_MARGIN = 4;
  var P_MIN_SHARE = 8;
  var PAIR_SHARE = 0.3;
  var DEG = { F: 1, f: 0.67, k: 0.33, K: 0 };
  /** 区分の表示名（弱い方から） */
  var CAT_ORDER = ['rest', 'kHigh', 'aHigh', 'draw', 'pairPlus'];
  var CAT_LABEL = { rest: '残り（Q以下）', kHigh: 'Kハイ', aHigh: 'Aハイ', draw: 'ドロー', pairPlus: 'ペア以上' };
  var TYPE_LABEL = { D: '判断', N: '量', P: '量' };

  var store = {};          // sit -> { obj, decoded: {board: decoded|null} }
  var fetcher = null;      // テスト用の差し替え

  function est() { return PD.est; }
  function cards() { return PD.cards; }
  function rnd(r) { return typeof r === 'function' ? r : Math.random; }
  function round1(x) { return Math.round(x * 10) / 10; }

  function pickOne(arr, r) {
    var i = Math.floor(rnd(r)() * arr.length);
    if (i >= arr.length) i = arr.length - 1;
    return arr[i];
  }

  // ---------------------------------------------------------------- 読み込み

  function setFetch(fn) { fetcher = typeof fn === 'function' ? fn : null; }

  function getFetch() {
    if (fetcher) return fetcher;
    return (typeof root.fetch === 'function') ? function (u, o) { return root.fetch(u, o); } : null;
  }

  function validObj(o) { return !!o && typeof o === 'object' && o.boards && typeof o.boards === 'object'; }

  /** 同期で差し込む（テスト用）。取り込み済みの展開結果は捨てる */
  function setData(sit, obj) {
    if (!validObj(obj)) { delete store[sit]; return false; }
    store[sit] = { obj: obj, decoded: {} };
    return true;
  }

  /** index.json → ファイルを ?d=<stamp> 付きで取得。失敗は reject せず false */
  function load(sit) {
    var f = getFetch();
    if (!f) return Promise.resolve(false);
    try {
      return Promise.resolve(f(DIR + 'index.json', { cache: 'no-cache' })).then(function (res) {
        if (!res || !res.ok) return false;
        return res.json().then(function (idx) {
          var ent = idx && idx.sits && idx.sits[sit];
          if (!ent || !ent.file) return false;
          var url = DIR + ent.file + '?d=' + encodeURIComponent(ent.stamp === undefined ? '' : ent.stamp);
          return Promise.resolve(f(url)).then(function (r2) {
            if (!r2 || !r2.ok) return false;
            return r2.json().then(function (obj) { return setData(sit, obj); });
          });
        });
      }).catch(function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function has(sit) { return !!store[sit]; }

  function count(sit) { return store[sit] ? usableIds(sit).length : 0; }

  function note(sit) {
    var o = store[sit] && store[sit].obj;
    return (o && typeof o.note === 'string') ? o.note : '';
  }

  /** データにあるボードの id（順は保存順）。数が合わず使えないものは含めない */
  function boardIds(sit) { return store[sit] ? usableIds(sit) : []; }

  function usableIds(sit) {
    var s = store[sit];
    if (!s) return [];
    if (!s.usable) {
      s.usable = Object.keys(s.obj.boards).filter(function (b) { return !!decode(sit, b); });
    }
    return s.usable;
  }

  // ---------------------------------------------------------------- 展開

  /**
   * decode(sit, board) -> { board, info, combos:[{ hand, cards, cat, st:{ 33:'F', 75:'k' } }] } | null
   *   ボードが無い・コンボ数が n と合わない・状態の文字列の長さが合わない場合は null
   */
  function decode(sit, board) {
    var s = store[sit];
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(s.decoded, board)) return s.decoded[board];
    var out = build(sit, s.obj, board);
    s.decoded[board] = out;
    return out;
  }

  function build(sit, obj, board) {
    var info = obj.boards[board];
    var E = est();
    var C = cards();
    if (!info || !E || !C || !PD.range || !PD.rangeData) return null;
    var b;
    try { b = C.parseBoard(board).cards; } catch (e) { return null; }
    if (!b || b.length !== 3) return null;
    var w = E.weightsFor(sit, PD.rangeData.bb_vs_btn_25);
    var blocked = {};
    b.forEach(function (c) { blocked[c.r + c.s] = true; });
    var combos = [];
    var G = PD.range.HAND_GRID;
    for (var r = 0; r < G.length; r++) {
      for (var c = 0; c < G[r].length; c++) {
        var hand = G[r][c];
        if (!((w[hand] || 0) > 0)) continue;
        var list = E.expand(hand);
        for (var k = 0; k < list.length; k++) {
          var h = list[k];
          if (blocked[h[0].r + h[0].s] || blocked[h[1].r + h[1].s]) continue;
          combos.push({ hand: hand, cards: C.fmt(h), cat: E.classifyCombo(h, b), st: {} });
        }
      }
    }
    if (combos.length !== info.n || !Array.isArray(info.r)) return null;
    for (var i = 0; i < info.r.length; i++) {
      var ent = info.r[i];
      if (!ent || typeof ent.s !== 'string' || ent.s.length !== combos.length) return null;
      if (!/^[FfkK]+$/.test(ent.s)) return null;
      for (var j = 0; j < combos.length; j++) combos[j].st[ent.size] = ent.s.charAt(j);
    }
    return { board: board, info: info, combos: combos };
  }

  function entryOf(decoded, size) {
    var r = decoded && decoded.info && decoded.info.r;
    if (!r) return null;
    for (var i = 0; i < r.length; i++) if (r[i].size === size) return r[i];
    return null;
  }

  /** 13×13（HAND_GRID の順）：フォールド寄りの度合いの平均で fold／keep／keep＋part（混ざる）／none */
  function cellView(decoded, size, heroHand) {
    var by = {};
    if (decoded) {
      decoded.combos.forEach(function (cb) {
        var a = by[cb.hand] || (by[cb.hand] = { n: 0, sum: 0 });
        a.n++;
        a.sum += DEG[cb.st[size]] || 0;
      });
    }
    var out = [];
    var G = PD.range.HAND_GRID;
    for (var r = 0; r < G.length; r++) {
      for (var c = 0; c < G[r].length; c++) {
        var hand = G[r][c];
        var a = by[hand];
        var kind = 'none';
        var part = false;
        if (a && a.n > 0) {
          var f = a.sum / a.n;
          if (f >= 0.75 - EPS) kind = 'fold';
          else if (f <= 0.25 + EPS) kind = 'keep';
          else { kind = 'keep'; part = true; }
        }
        out.push({ hand: hand, kind: kind, part: part, target: hand === heroHand });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- スートの入れ替え

  /** 4スートのランダムな並べ替え { s:'h', h:'d', ... }（全単射） */
  function suitMap(r) {
    var a = ['s', 'h', 'd', 'c'];
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd(r)() * (i + 1));
      if (j > i) j = i;
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    var m = {};
    ['s', 'h', 'd', 'c'].forEach(function (s, i2) { m[s] = a[i2]; });
    return m;
  }

  /** 'Ks7h2c' / 'AsKd' の各スート文字を入れ替える（カードは ランク＋スート の2文字ずつ） */
  function swapSuits(str, map) {
    var s = String(str || '');
    var out = '';
    for (var i = 0; i + 1 < s.length; i += 2) out += s.charAt(i) + (map[s.charAt(i + 1)] || s.charAt(i + 1));
    return out;
  }

  // ---------------------------------------------------------------- 出題

  function sizesOf(decoded) {
    return SIZES.filter(function (z) { return !!entryOf(decoded, z); });
  }

  function bandOf(pct) {
    return pct < 25 ? BANDS[0] : (pct < 50 ? BANDS[1] : (pct < 75 ? BANDS[2] : BANDS[3]));
  }

  function nearEdge(pct) {
    for (var i = 0; i < EDGES.length; i++) if (Math.abs(pct - EDGES[i]) < EDGE_MARGIN) return true;
    return false;
  }

  /** ボードと（あれば）自分のハンドにスートの入れ替えを掛けた表示用の文字列 */
  function displayOf(board, heroCards, r) {
    var map = suitMap(r);
    var d = { board: swapSuits(board, map), map: map };
    if (heroCards) d.hero = swapSuits(heroCards, map);
    return d;
  }

  function baseItem(type, sit, decoded, size, r) {
    var C = cards();
    return {
      type: type, sit: sit, board: decoded.board, bcls: C.classifyBoard(decoded.board).cls, size: size
    };
  }

  function drawD(sit, decoded, size, r) {
    var combos = decoded.combos;
    var wantFold = rnd(r)() < 0.5;
    function pool(code, pairOnly) {
      return combos.filter(function (cb) {
        if (cb.st[size] !== code) return false;
        if (pairOnly === true) return cb.cat === 'pairPlus';
        if (pairOnly === false) return cb.cat !== 'pairPlus';
        return true;
      });
    }
    function drawSide(fold) {
      if (fold) { var pf = pool('F'); return pf.length ? pickOne(pf, r) : null; }
      var pp = pool('K', true);
      var np = pool('K', false);
      var usePair = rnd(r)() < PAIR_SHARE;
      var first = usePair ? pp : np;
      var second = usePair ? np : pp;
      if (first.length) return pickOne(first, r);
      return second.length ? pickOne(second, r) : null;
    }
    var side = wantFold;
    var cb = drawSide(side);
    if (!cb) { side = !side; cb = drawSide(side); }
    if (!cb) return null;
    var item = baseItem('D', sit, decoded, size, r);
    item.hero = { cards: cb.cards, hand: cb.hand, cat: cb.cat };
    item.opts = ['fold', 'keep'];
    item.answer = side ? 'fold' : 'keep';
    item.cat = cb.cat;
    item.q = '相手が ' + size + '% ベット。このハンドは？';
    item.display = displayOf(decoded.board, cb.cards, r);
    return item;
  }

  function drawN(sit, decoded, size, r) {
    var ent = entryOf(decoded, size);
    var o = est().makeOptions(ent.fold, r);
    var item = baseItem('N', sit, decoded, size, r);
    item.opts = o.opts;
    item.answer = o.answer;
    item.value = ent.fold;
    item.cat = 'total';
    item.q = 'このボードで、BB は ' + size + '% ベットに全体の何%をフォールドする？';
    item.display = displayOf(decoded.board, null, r);
    return item;
  }

  /** P で聞いてよい区分：レンジ比が 8% 以上で、フォールド率が 25／50／75 から 4pt 以上離れている */
  function askableCats(ent) {
    var out = [];
    CAT_ORDER.forEach(function (c) {
      var v = ent.cats && ent.cats[c];
      if (!v || !(v[0] >= P_MIN_SHARE)) return;
      if (nearEdge(v[1])) return;
      out.push(c);
    });
    return out;
  }

  function drawP(sit, decoded, size, r) {
    var ent = entryOf(decoded, size);
    var ok = askableCats(ent);
    if (!ok.length) return null;
    var cat = pickOne(ok, r);
    var item = baseItem('P', sit, decoded, size, r);
    item.opts = BANDS.slice();
    item.answer = bandOf(ent.cats[cat][1]);
    item.value = ent.cats[cat][1];
    item.cat = cat;
    item.q = CAT_LABEL[cat] + 'のうち、フォールドするのは何割？';
    item.display = displayOf(decoded.board, null, r);
    return item;
  }

  /**
   * 1問を作る。spec = { type:'D'|'N'|'P', sit, avoid?（直前のボード。ボードが4枚以上あれば避ける） }
   * 共通：{ type, sit, board, bcls, size, opts, answer, cat, q, display:{ board, hero?, map } }。D は hero:{ cards, hand, cat }
   * P で聞ける区分が引けなければ N にする。引けなければ null。
   */
  function makeItem(spec, rng) {
    var sit = spec && spec.sit;
    var r = rnd(rng);
    var ids = boardIds(sit);
    if (!ids.length) return null;
    var type = (spec && (spec.type === 'N' || spec.type === 'P')) ? spec.type : 'D';
    var pool = ids;
    if (spec && spec.avoid && ids.length >= 4) {
      var rest = ids.filter(function (b) { return b !== spec.avoid; });
      if (rest.length) pool = rest;
    }
    var tries;
    for (tries = 0; tries < 30; tries++) {
      var decoded = decode(sit, pickOne(pool, r));
      if (!decoded) continue;
      var sizes = sizesOf(decoded);
      if (!sizes.length) continue;
      var size = pickOne(sizes, r);
      var item = null;
      if (type === 'D') item = drawD(sit, decoded, size, r);
      else if (type === 'P') item = drawP(sit, decoded, size, r);
      else item = drawN(sit, decoded, size, r);
      if (item) return item;
      if (type === 'P' && tries >= 9) break;   // 聞ける区分が見つからない → N にする
    }
    if (type === 'P') return makeItem({ type: 'N', sit: sit, avoid: spec.avoid }, r);
    return null;
  }

  /** buildSession({ sit, n, rng }) -> items。並びは D D N D D P D D N D（n が違えば繰り返す）。直前と同じボードは避ける */
  function buildSession(arg, n, rng) {
    var f = (arg && typeof arg === 'object') ? arg : { sit: arg };
    n = f.n || n || SESSION_N;
    var r = rnd(rng || f.rng);
    var sit = f.sit || 'bb_call_btn';
    var items = [];
    var prev = null;
    for (var i = 0; i < n; i++) {
      var type = PATTERN.charAt(i % PATTERN.length);
      var it = null;
      for (var t = 0; t < 4 && !it; t++) it = makeItem({ type: type, sit: sit, avoid: prev }, r);
      if (!it) continue;
      prev = it.board;
      items.push(it);
    }
    return items;
  }

  // ---------------------------------------------------------------- 答え合わせ用

  /** そのボード・サイズの区分ごとの表（弱い方から。レンジ比が 0 の区分は出さない）[{ cat, label, share, fold }] */
  function catRows(sit, board, size) {
    var dec = decode(sit, board);
    var ent = entryOf(dec, size);
    if (!ent || !ent.cats) return [];
    var rows = [];
    CAT_ORDER.forEach(function (c) {
      var v = ent.cats[c];
      if (v && v[0] > 0) rows.push({ cat: c, label: CAT_LABEL[c], share: v[0], fold: v[1] });
    });
    return rows;
  }

  /** そのボード・サイズの全体 { fold, call, raise }。無ければ null */
  function totals(sit, board, size) {
    var ent = entryOf(decode(sit, board), size);
    return ent ? { fold: ent.fold, call: ent.call, raise: ent.raise } : null;
  }

  // ---------------------------------------------------------------- 集計

  function isSolvedType(t) { return t === 'D' || t === 'N' || t === 'P'; }

  /** 記録（pd_est_v1）のうち、フォールド判断（種類 D／N／P）だけの合計 { n, ok, pct }。n<3 は pct=null */
  function summary(rec) {
    var st = (rec && rec.stats) || {};
    var n = 0;
    var ok = 0;
    Object.keys(st).forEach(function (k) {
      if (!isSolvedType(k.split('|')[1])) return;
      var s = st[k] || {};
      n += (typeof s.n === 'number' && s.n > 0) ? s.n : 0;
      ok += (typeof s.ok === 'number' && s.ok > 0) ? s.ok : 0;
    });
    return { n: n, ok: ok, pct: n >= 3 ? Math.round(ok * 100 / n) : null };
  }

  /** results: [{ ok, unknown }]（items と同じ並び）。判断（D）と量（N＋P）の内訳 */
  function summarize(items, results) {
    var by = { D: { label: TYPE_LABEL.D, n: 0, ok: 0 }, N: { label: TYPE_LABEL.N, n: 0, ok: 0 } };
    var ok = 0;
    var unknown = 0;
    var answered = 0;
    for (var i = 0; i < items.length; i++) {
      var res = results && results[i];
      if (!res) continue;
      answered++;
      var g = items[i].type === 'D' ? by.D : by.N;
      g.n++;
      if (res.ok) { g.ok++; ok++; }
      if (res.unknown) unknown++;
    }
    var rows = [by.D, by.N].filter(function (g) { return g.n > 0; });
    return { total: items.length, answered: answered, ok: ok, unknown: unknown, byType: rows };
  }

  return {
    SESSION_N: SESSION_N,
    SIZES: SIZES,
    BANDS: BANDS,
    BAND_LABEL: BAND_LABEL,
    CAT_ORDER: CAT_ORDER,
    CAT_LABEL: CAT_LABEL,
    setFetch: setFetch,
    load: load,
    setData: setData,
    has: has,
    boardIds: boardIds,
    count: count,
    note: note,
    decode: decode,
    cellView: cellView,
    suitMap: suitMap,
    swapSuits: swapSuits,
    makeItem: makeItem,
    buildSession: buildSession,
    catRows: catRows,
    totals: totals,
    summary: summary,
    summarize: summarize
  };
})();

if (typeof module !== 'undefined') module.exports = PD.solved;
