// premise-drill: 同梱レンジの全体頻度での自動検算。実行: node test/run.js range-checks
// nodes の check（その場面にたどり着いたレンジを 100 とした call/raise/fold %）と、
// situations の check（全 1326 コンボに対するレンジの重み付きコンボ %）を、同梱データから数え直して照合する。
'use strict';

var path = require('path');
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

require(path.join(__dirname, '..', 'js', 'range-data.js'));
require(path.join(__dirname, '..', 'js', 'range.js'));
require(path.join(__dirname, '..', 'js', 'handmap.js'));

function nCombos(hand) {
  if (hand.length === 2) return 6;
  return hand.charAt(2) === 's' ? 4 : 12;
}

/** 場面の call/raise/fold %。reachOf を差し替えたコピーで「壊れたデータ」を試せるよう、reach と weights を引数で受ける */
function nodePcts(reach, wCall, wRaise) {
  var total = 0, call = 0, raise = 0;
  PD.range.HANDS.forEach(function (h) {
    var n = nCombos(h);
    total += reach[h] * n;
    call += wCall[h] * n;
    raise += wRaise[h] * n;
  });
  var c = call / total * 100;
  var r = raise / total * 100;
  return { call: c, raise: r, fold: 100 - c - r };
}

/** 不合格の説明の配列（空なら合格） */
function checkNode(nodeId) {
  var node = PD.handmap.nodeById(nodeId);
  var ck = node && node.check;
  if (!ck) return [];
  var p = nodePcts(PD.handmap.reachOf(nodeId), PD.handmap.rangeWeights(nodeId, 'call'), PD.handmap.rangeWeights(nodeId, 'raise'));
  return diffs(nodeId, p, ck);
}

function diffs(label, p, ck) {
  var bad = [];
  ['call', 'raise', 'fold'].forEach(function (k) {
    if (Math.abs(p[k] - ck[k]) > ck.tol) bad.push(label + ' ' + k + ': 計算 ' + p[k].toFixed(1) + ' / 検算値 ' + ck[k] + '（許容 ' + ck.tol + '）');
  });
  return bad;
}

/** situation の重み付きコンボ割合 %（est.js の weightsFor と同じ読み方。bb_vs_btn_25 は同梱データを明示） */
function sitPct(sit) {
  var src = sit.source;
  var d = PD.rangeData[src.key];
  var hands = PD.range.HANDS;
  var G = PD.range.HAND_GRID;
  var w = {};
  var i;
  if (src.kind === 'grid') {
    for (i = 0; i < 169; i++) {
      var v = src.weights[d.grid.charAt(i)];
      w[G[Math.floor(i / 13)][i % 13]] = typeof v === 'number' ? v : 0;
    }
  } else {
    for (i = 0; i < hands.length; i++) {
      var x = src.weights[d.cells[hands[i]] || 'fold'];
      w[hands[i]] = typeof x === 'number' ? x : 0;
    }
  }
  var sum = 0;
  hands.forEach(function (h) { sum += (w[h] || 0) * nCombos(h); });
  return sum / 1326 * 100;
}

function checkSit(sit) {
  if (!sit.check) return [];
  var p = sitPct(sit);
  return Math.abs(p - sit.check.pct) > sit.check.tol
    ? [sit.id + ': 計算 ' + p.toFixed(1) + ' / 検算値 ' + sit.check.pct + '（許容 ' + sit.check.tol + '）']
    : [];
}

function run(assert) {
  var nodes = PD.rangeData.nodes;
  var sits = PD.rangeData.situations;
  assert.ok(nodes.filter(function (n) { return n.check; }).length === 3, '3場面すべてに check');
  assert.ok(sits.filter(function (s) { return s.check; }).length === 8, '8 シチュエーションすべてに check');

  // 不合格は全部まとめて出す（最初の1件で止めない）
  var allBad = [];
  nodes.forEach(function (n) { allBad = allBad.concat(checkNode(n.id)); });
  sits.forEach(function (s) { allBad = allBad.concat(checkSit(s)); });
  assert.deepStrictEqual(allBad, [], '全体頻度の検算に不合格：\n    ' + allBad.join('\n    '));

  // 検算が効いている証拠：わざと壊したデータは不合格になる
  // (1) bb_vs_4bet の reach を全ハンド 1 に（本来は 3ベットに回すハンドだけ）
  var node4 = PD.handmap.nodeById('bb_vs_4bet');
  var ones = {};
  PD.range.HANDS.forEach(function (h) { ones[h] = 1; });
  var broken = nodePcts(ones, PD.handmap.rangeWeights('bb_vs_4bet', 'call'), PD.handmap.rangeWeights('bb_vs_4bet', 'raise'));
  var badNode = diffs('bb_vs_4bet(壊れ)', broken, node4.check);
  assert.ok(badNode.length > 0, 'reach を全 1 にしたデータは不合格になる');
  // (2) 低頻度のハンドを満額で数えた situation（BTN オープンの混合 M を 1 にしたコピー + 全 R 化）
  var sit = sits.filter(function (s) { return s.id === 'utg_open'; })[0];
  var copy = JSON.parse(JSON.stringify(sit));
  copy.source.weights = { R: 1, M: 1 };
  var saved = PD.rangeData.utg_open_20.grid;
  PD.rangeData.utg_open_20.grid = saved.replace(/F/g, 'R');
  var badSit = checkSit(copy);
  PD.rangeData.utg_open_20.grid = saved;
  assert.ok(badSit.length > 0, 'フォールドまで満額で数えた situation は不合格になる');
  assert.deepStrictEqual(checkSit(sit), [], '元に戻したら合格');
}

module.exports = { name: 'range-checks', run: run, checkNode: checkNode, checkSit: checkSit, sitPct: sitPct, nodePcts: nodePcts };
