// premise-drill: PD.handmap。暗記の「残るハンド」用の純粋ロジック（レンジ表の色分け・バケツ別の内訳・ハンド一覧の文字列）。
// 同梱データ（PD.rangeData）だけを使う。設定画面のレンジ上書き（PD.range.load）は使わない。
// 場面の登録簿は PD.rangeData.nodes。4 状態：'fold'|'call'|'raise'|'mix'（'3bet' は 'raise' と同じ意味）。
// states が grid（statesKind:'grid'）の場面は、169 文字の R／C／M／F を読む。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

if (typeof require === 'function' && !PD.cards) require('./cards');
if (typeof require === 'function' && !PD.rangeData) require('./range-data');
if (typeof require === 'function' && !PD.range) require('./range');

PD.handmap = (function () {
  'use strict';

  var BUCKETS = ['pocket', 'ace', 'king', 'rest'];

  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function round1(x) { return Math.round(x * 10) / 10; }
  function grid() { return PD.range.HAND_GRID; }
  var RANKS = 'AKQJT98765432';
  var infoCache = {};
  /** 手の名前 → { kind: 'pair'|'s'|'o', hi, lo, n }。hi／lo は 14（A）〜2 */
  function info(hand) {
    if (hasOwn(infoCache, hand)) return infoCache[hand];
    var r = null;
    if (typeof hand === 'string' && /^[AKQJT98765432]{2}[so]?$/.test(hand)) {
      var a = 14 - RANKS.indexOf(hand.charAt(0));
      var b = 14 - RANKS.indexOf(hand.charAt(1));
      var kind = hand.length === 2 ? 'pair' : hand.charAt(2);
      if ((kind === 'pair') === (a === b)) {
        r = { kind: kind, hi: Math.max(a, b), lo: Math.min(a, b), n: kind === 'pair' ? 6 : (kind === 's' ? 4 : 12) };
      }
    }
    infoCache[hand] = r;
    return r;
  }

  function nodeById(id) {
    var list = (PD.rangeData && PD.rangeData.nodes) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  var GRID_STATE = { R: 'raise', C: 'call', M: 'mix', F: 'fold' };
  var handIndex = null;
  function indexOfHand(hand) {
    if (!handIndex) {
      handIndex = {};
      PD.range.HANDS.forEach(function (h, i) { handIndex[h] = i; });
    }
    return hasOwn(handIndex, hand) ? handIndex[hand] : -1;
  }

  function stateOf(nodeId, hand) {
    var node = nodeById(nodeId);
    if (!node) return 'fold';
    var data = PD.rangeData[node.states];
    if (node.statesKind === 'grid') {
      // 169 文字の grid（並びは PD.range.HANDS と同じ）。R→raise／C→call／M→mix／F→fold
      var g = data && data.grid;
      var i = indexOfHand(hand);
      if (typeof g !== 'string' || i < 0 || i >= g.length) return 'fold';
      var st = GRID_STATE[g.charAt(i)];
      return st || 'fold';
    }
    var cells = (data && data.cells) || {};
    if (!hasOwn(cells, hand)) return 'fold';
    var s = cells[hand];
    if (s === '3bet') return 'raise';
    return (s === 'call' || s === 'raise' || s === 'mix') ? s : 'fold';
  }

  /** その場面にたどり着く重み（169ハンド）。reach:null は全部 1 */
  function reachOf(nodeId) {
    var node = nodeById(nodeId);
    var out = {};
    var hands = PD.range.HANDS;
    var i;
    if (!node) { for (i = 0; i < hands.length; i++) out[hands[i]] = 0; return out; }
    var r = node.reach;
    if (!r) { for (i = 0; i < hands.length; i++) out[hands[i]] = 1; return out; }
    var data = PD.rangeData[r.key] || {};
    var w = r.weights || {};
    for (i = 0; i < hands.length; i++) {
      var h = hands[i];
      var k;
      if (r.kind === 'grid') k = (data.grid || '').charAt(i);
      else k = hasOwn(data.cells || {}, h) ? data.cells[h] : null;
      out[h] = (k && hasOwn(w, k)) ? Number(w[k]) || 0 : 0;
    }
    return out;
  }

  /** action は 'call'|'raise'。reach × (その状態なら 1／mix なら 0.5) */
  function rangeWeights(nodeId, action) {
    var reach = reachOf(nodeId);
    var out = {};
    var hands = PD.range.HANDS;
    for (var i = 0; i < hands.length; i++) {
      var h = hands[i];
      var s = stateOf(nodeId, h);
      out[h] = reach[h] * (s === action ? 1 : (s === 'mix' ? 0.5 : 0));
    }
    return out;
  }

  function bucketOf(hand) {
    var inf = info(hand);
    if (!inf) return 'rest';
    if (inf.kind === 'pair') return 'pocket';
    if (inf.hi === 14) return 'ace';
    if (inf.hi === 13) return 'king';
    return 'rest';
  }

  function combos(hand) { var inf = info(hand); return inf ? inf.n : 0; }

  function bucketPct(nodeId, action) {
    var w = rangeWeights(nodeId, action);
    var sum = { pocket: 0, ace: 0, king: 0, rest: 0 };
    var total = 0;
    PD.range.HANDS.forEach(function (h) {
      var c = w[h] * combos(h);
      sum[bucketOf(h)] += c;
      total += c;
    });
    var out = { total: round1(total) };
    BUCKETS.forEach(function (b) { out[b] = total > 0 ? round1(sum[b] / total * 100) : 0; });
    return out;
  }

  function otherAction(action) { return action === 'call' ? 'raise' : 'call'; }

  function bucketView(nodeId, action, bucket) {
    var w = rangeWeights(nodeId, action);
    var wo = rangeWeights(nodeId, otherAction(action));
    var pct = bucketPct(nodeId, action);
    var cells = [];
    var hands = [];
    var away = [];
    grid().forEach(function (row) {
      row.forEach(function (h) {
        var kind;
        var inB = bucketOf(h) === bucket;
        if (w[h] > 0) kind = inB ? 'hit' : 'in';
        else if (wo[h] > 0) kind = 'away';
        else kind = 'none';
        var part = w[h] > 0 && w[h] < 1;
        cells.push({ hand: h, kind: kind, part: part });
        if (inB && w[h] > 0) hands.push({ hand: h, part: part });
        if (inB && kind === 'away') away.push(h);
      });
    });
    return { pct: pct[bucket], total: pct.total, cells: cells, hands: hands, away: away };
  }

  function actionLabel(nodeId, state) {
    var node = nodeById(nodeId);
    if (state === 'call') return 'コール';
    if (state === 'raise') return node ? node.raiseLabel : 'レイズ';
    if (state === 'mix') return '混合';
    return 'フォールド';
  }

  function handView(nodeId, hand) {
    var reach = reachOf(nodeId);
    var cells = [];
    grid().forEach(function (row) {
      row.forEach(function (h) {
        cells.push({ hand: h, state: reach[h] > 0 ? stateOf(nodeId, h) : 'none', target: h === hand });
      });
    });
    var s = stateOf(nodeId, hand);
    return { state: s, label: actionLabel(nodeId, s), cells: cells };
  }

  /** ハンド名の配列 → 短い文字列。ペア→スーテッド→オフスート。連続は 〜（3つ以上）／・（2つ） */
  function handsText(list) {
    var groups = {};
    var order = [];
    (list || []).forEach(function (h) {
      var inf = info(h);
      if (!inf) return;
      var key = inf.kind === 'pair' ? 'p' : inf.kind + inf.hi;
      if (!groups[key]) { groups[key] = { kind: inf.kind, hi: inf.hi, items: [] }; order.push(key); }
      groups[key].items.push({ name: h, v: inf.kind === 'pair' ? inf.hi : inf.lo });
    });
    var rank = { pair: 0, s: 1, o: 2 };
    order.sort(function (a, b) {
      var ga = groups[a], gb = groups[b];
      return (rank[ga.kind] - rank[gb.kind]) || (gb.hi - ga.hi);
    });
    var parts = [];
    order.forEach(function (key) {
      var items = groups[key].items.sort(function (x, y) { return y.v - x.v; });
      var i = 0;
      while (i < items.length) {
        var j = i;
        while (j + 1 < items.length && items[j + 1].v === items[j].v - 1) j++;
        var n = j - i + 1;
        if (n >= 3) parts.push(items[i].name + '〜' + items[j].name);
        else if (n === 2) parts.push(items[i].name + '・' + items[j].name);
        else parts.push(items[i].name);
        i = j + 1;
      }
    });
    return parts.join('、');
  }

  return {
    BUCKETS: BUCKETS,
    nodeById: nodeById,
    stateOf: stateOf,
    reachOf: reachOf,
    rangeWeights: rangeWeights,
    bucketOf: bucketOf,
    bucketPct: bucketPct,
    bucketView: bucketView,
    handView: handView,
    actionLabel: actionLabel,
    handsText: handsText
  };
})();

if (typeof module !== 'undefined') module.exports = PD.handmap;
