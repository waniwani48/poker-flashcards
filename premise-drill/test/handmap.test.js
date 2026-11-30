// premise-drill: PD.handmap のテスト（残るハンドの表・バケツ別の内訳）。
// 実行: node test/run.js handmap
'use strict';

var path = require('path');
var hm = require(path.join(__dirname, '..', 'js', 'handmap.js'));

function near(assert, a, b, msg) {
  assert.ok(Math.abs(a - b) <= 0.6, msg + '：' + a + ' vs ' + b);
}

module.exports = {
  name: 'handmap (PD.handmap)',
  run: function (assert) {
    assert.ok(hm.nodeById('bb_vs_open') && hm.nodeById('btn_vs_3bet') && hm.nodeById('bb_vs_4bet'));
    assert.strictEqual(hm.nodeById('nope'), null);

    // stateOf
    assert.strictEqual(hm.stateOf('bb_vs_open', 'AA'), 'raise', '3bet は raise に読み替え');
    assert.strictEqual(hm.stateOf('bb_vs_open', 'A6o'), 'fold', 'cells に無ければ fold');
    assert.strictEqual(hm.stateOf('bb_vs_4bet', 'AA'), 'mix');
    assert.strictEqual(hm.stateOf('bb_vs_4bet', 'AJs'), 'call');
    assert.strictEqual(hm.stateOf('nope', 'AA'), 'fold');

    // reach
    var r0 = hm.reachOf('bb_vs_open');
    assert.strictEqual(Object.keys(r0).length, 169);
    assert.strictEqual(r0['72o'], 1, 'reach:null は全部 1');
    var r1 = hm.reachOf('btn_vs_3bet');
    assert.strictEqual(r1.AA, 1);
    assert.strictEqual(r1['72o'], 0);
    var r2 = hm.reachOf('bb_vs_4bet');
    assert.strictEqual(r2.AA, 1);
    assert.strictEqual(r2.KQo, 0.5, 'cells の mix は 0.5');

    // bucketOf
    assert.strictEqual(hm.bucketOf('77'), 'pocket');
    assert.strictEqual(hm.bucketOf('A5s'), 'ace');
    assert.strictEqual(hm.bucketOf('KQo'), 'king');
    assert.strictEqual(hm.bucketOf('QJs'), 'rest');

    // bucketPct
    [
      ['bb_vs_open', 'call', 343, 13.1, 22.7, 18.1, 46.1],
      ['bb_vs_open', 'raise', 175, 18.9, 37.7, 17.1, 26.3],
      ['btn_vs_3bet', 'call', 97, 27.8, 35.1, 24.7, 12.4],
      ['bb_vs_4bet', 'call', 33.5, 22.4, 29.9, 11.9, 35.8]
    ].forEach(function (e) {
      var p = hm.bucketPct(e[0], e[1]);
      var tag = e[0] + ' ' + e[1];
      near(assert, p.total, e[2], tag + ' total');
      near(assert, p.pocket, e[3], tag + ' pocket');
      near(assert, p.ace, e[4], tag + ' ace');
      near(assert, p.king, e[5], tag + ' king');
      near(assert, p.rest, e[6], tag + ' rest');
    });

    // bb_vs_4bet call は13種類だけ
    var w = hm.rangeWeights('bb_vs_4bet', 'call');
    var exp = { AA: 0.5, TT: 0.5, '99': 0.25, AJs: 1, AQo: 0.5, KQs: 0.5, KTs: 0.5, JTs: 0.5, T9s: 0.5, '98s': 0.5, '76s': 0.5, '65s': 0.5, '54s': 0.5 };
    var pos = Object.keys(w).filter(function (h) { return w[h] > 0; });
    assert.strictEqual(pos.length, 13);
    pos.forEach(function (h) { assert.strictEqual(w[h], exp[h], h + ' の重み'); });

    // bucketView
    var v = hm.bucketView('bb_vs_4bet', 'call', 'ace');
    assert.strictEqual(v.cells.length, 169);
    assert.strictEqual(v.cells[0].hand, 'AA');
    assert.strictEqual(v.cells[0].kind, 'in', 'AA は聞かれたバケツ（ace）ではない');
    assert.strictEqual(v.cells[0].part, true);
    var ajs = v.cells.filter(function (c) { return c.hand === 'AJs'; })[0];
    assert.strictEqual(ajs.kind, 'hit');
    assert.strictEqual(ajs.part, false);
    assert.deepStrictEqual(v.hands.map(function (x) { return x.hand; }), ['AJs', 'AQo']);
    assert.deepStrictEqual(v.hands.map(function (x) { return x.part; }), [false, true]);
    assert.ok(v.away.indexOf('AKs') >= 0 && v.away.indexOf('A5s') >= 0 && v.away.indexOf('AKo') >= 0, 'ace で away はジャムに回るハンド');
    assert.strictEqual(v.cells.filter(function (c) { return c.hand === 'AKs'; })[0].kind, 'away');
    assert.strictEqual(v.cells.filter(function (c) { return c.hand === '72o'; })[0].kind, 'none');
    assert.strictEqual(Math.round(v.pct), 30);
    var vr = hm.bucketView('bb_vs_open', 'raise', 'pocket');
    assert.ok(vr.away.indexOf('88') >= 0, 'raise の pocket で 88 はコールに回る');

    // handView / actionLabel
    var hv = hm.handView('btn_vs_3bet', 'TT');
    assert.strictEqual(hv.state, 'mix');
    assert.strictEqual(hv.label, '混合');
    assert.strictEqual(hv.cells.length, 169);
    assert.strictEqual(hv.cells.filter(function (c) { return c.target; }).length, 1);
    assert.strictEqual(hv.cells.filter(function (c) { return c.target; })[0].hand, 'TT');
    assert.strictEqual(hv.cells.filter(function (c) { return c.hand === '72o'; })[0].state, 'none', 'reach 0 は none');
    assert.strictEqual(hm.handView('bb_vs_4bet', 'AKo').label, 'ジャム');
    assert.strictEqual(hm.actionLabel('bb_vs_open', 'raise'), '3ベット');
    assert.strictEqual(hm.actionLabel('btn_vs_3bet', 'raise'), '4ベット');
    assert.strictEqual(hm.actionLabel('bb_vs_open', 'call'), 'コール');
    assert.strictEqual(hm.actionLabel('bb_vs_open', 'fold'), 'フォールド');

    // handsText
    assert.strictEqual(hm.handsText(['TT', '99', '88', '66']), 'TT〜88、66');
    assert.strictEqual(hm.handsText(['AJs', 'ATs', 'A9s', 'A5s', 'AQo']), 'AJs〜A9s、A5s、AQo');
    assert.strictEqual(hm.handsText(['ATs', 'A9s']), 'ATs・A9s');
    assert.strictEqual(hm.handsText(['AQo', 'KQs', 'TT', 'JTs']), 'TT、KQs、JTs、AQo');
    assert.strictEqual(hm.handsText([]), '');

    // statesKind:'grid'（作り物の小さな場面。R→raise／C→call／M→mix／F→fold）
    var PDx = globalThis.PD;
    var H = PDx.range.HANDS;
    var gg = new Array(170).join('F').split('');
    gg[H.indexOf('AA')] = 'R'; gg[H.indexOf('KK')] = 'C'; gg[H.indexOf('QQ')] = 'M';
    PDx.rangeData.tx_hm = { v: 1, grid: gg.join('') };
    PDx.rangeData.nodes.push({ id: 'tx_hm', label: 'テスト', states: 'tx_hm', statesKind: 'grid', reach: null, raiseLabel: '3ベット' });
    try {
      assert.strictEqual(hm.stateOf('tx_hm', 'AA'), 'raise');
      assert.strictEqual(hm.stateOf('tx_hm', 'KK'), 'call');
      assert.strictEqual(hm.stateOf('tx_hm', 'QQ'), 'mix');
      assert.strictEqual(hm.stateOf('tx_hm', 'JJ'), 'fold');
      assert.strictEqual(hm.stateOf('tx_hm', 'XX'), 'fold', '知らないハンドは fold');
      assert.strictEqual(hm.rangeWeights('tx_hm', 'call').QQ, 0.5);
      assert.strictEqual(hm.bucketPct('tx_hm', 'raise').pocket, 100);
      assert.strictEqual(hm.handView('tx_hm', 'KK').label, 'コール');
      assert.strictEqual(hm.bucketView('tx_hm', 'call', 'pocket').away.join(), 'AA');
    } finally {
      PDx.rangeData.nodes.pop();
      delete PDx.rangeData.tx_hm;
    }
    assert.strictEqual(hm.stateOf('tx_hm', 'AA'), 'fold', '場面が消えれば fold');
  }
};
