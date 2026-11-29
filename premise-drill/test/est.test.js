// PD.est（見積もり）のテスト。レンジ表からのコンボ数え・5区分・問題 A/B・記録。
// 乱数は mulberry32 の決まった種で回す。実行: node test/run.js est
'use strict';

var path = require('path');
var fs = require('fs');

var JS = path.join(__dirname, '..', 'js');

function mulberry(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function memStorage() {
  var d = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
    setItem: function (k, v) { d[k] = String(v); },
    removeItem: function (k) { delete d[k]; }
  };
}

function withStorage(fn) {
  var desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: memStorage(), configurable: true, writable: true });
  try { fn(); } finally {
    if (desc) Object.defineProperty(globalThis, 'localStorage', desc); else delete globalThis.localStorage;
  }
}

function hexLum(hex) {
  var h = hex.replace('#', '');
  var c = [0, 2, 4].map(function (i) {
    var v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  var x = hexLum(a), y = hexLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

module.exports = {
  name: 'est（見積もり）',
  run: function (assert) {
    // 本物を明示的に置く（他テストのモックを避ける）
    require(path.join(JS, 'util.js'));
    var PD = globalThis.PD;
    PD.cards = require(path.join(JS, 'cards.js'));
    PD.rangeData = require(path.join(JS, 'range-data.js'));
    PD.range = require(path.join(JS, 'range.js'));
    PD.memo = require(path.join(JS, 'memo.js'));
    PD.gen = require(path.join(JS, 'generator.js'));
    var E = require(path.join(JS, 'est.js'));
    assert.strictEqual(PD.est, E);

    // ---- btn_open の格子 ----
    assert.strictEqual(PD.rangeData.btn_open_25.grid.length, 169);
    assert.strictEqual(E.weightedCombos('btn_open'), 592, 'btn_open の重み付きコンボ数');
    // ---- 登録簿：全シチュエーションで正のコンボ数・合計100、検算値 ----
    var REG = PD.rangeData.situations;
    assert.strictEqual(E.SITUATIONS, REG, '一覧は登録簿そのもの');
    assert.strictEqual(REG.length, 7);
    REG.forEach(function (s) {
      assert.ok(E.weightedCombos(s.id) > 0, s.id + ' のコンボ数が正');
      var b0 = E.breakdown(s.id, 'Kh7d2c');
      assert.ok(Math.abs(['pairPlus', 'draw', 'aHigh', 'kHigh', 'rest'].reduce(function (a, c) { return a + b0[c]; }, 0) - 100) < 0.01, s.id + ' 合計100');
      assert.ok(s.label && s.short && s.group && s.source && s.source.key, s.id + ' の定義');
    });
    [['utg_open', 243], ['hj_open', 293], ['co_open', 400], ['btn_open', 592], ['sb_open', 690]].forEach(function (t) {
      assert.strictEqual(E.weightedCombos(t[0]), t[1], t[0] + ' のコンボ数');
    });
    // ---- データを足すだけで増える（一時的に1件足す） ----
    REG.push({ id: 'tmp_fold', label: 'テスト', short: 'テスト', role: 'attack', group: 'attack', source: { kind: 'cells', key: 'bb_vs_btn_25', weights: { fold: 1 } } });
    try {
      assert.ok(E.SITUATIONS.some(function (s) { return s.id === 'tmp_fold'; }), '一覧に出る');
      assert.ok(E.weightedCombos('tmp_fold') > 0);
      var tmpItems = E.buildSession('tmp_fold', 3, mulberry(3));
      assert.ok(tmpItems.length > 0 && tmpItems.every(function (x) { return x.sit === 'tmp_fold'; }), '問題生成に出る');
    } finally { REG.pop(); }
    assert.strictEqual(E.SITUATIONS.length, 7);

    // ---- 登録簿があとから増減しても動く（grid のシチュエーションを足す／外す） ----
    PD.rangeData.tx_grid = { v: 1, grid: new Array(170).join('M').slice(0, 100) + new Array(70).join('C'), updatedAt: '2026-11-01', source: 't' };
    REG.push({ id: 'tx_sit', label: 'テスト追加', short: 'テスト追加', role: 'defend', group: 'defend', extra: true, source: { kind: 'grid', key: 'tx_grid', weights: { C: 1, M: 0.5 } } });
    try {
      assert.ok(E.sitById('tx_sit') && E.weightedCombos('tx_sit') > 0, '足したシチュエーションが読める');
      var xs = E.buildSession('tx_sit', 4, mulberry(5));
      assert.ok(xs.length === 4 && xs.every(function (x) { return x.sit === 'tx_sit'; }), '足した grid で出題を作れる');
      var rs = E.buildSession('random', 60, mulberry(6));
      assert.ok(rs.some(function (x) { return x.sit === 'tx_sit'; }), 'おまかせの対象に入る');
      assert.ok(E.orderedSits().indexOf(E.sitById('tx_sit')) >= 0, '並べ替えにも出る');
      // 記録（足したものと、登録簿に無い id）
      var recX = { v: 1, sel: 'tx_sit', stats: {}, daily: { date: '', n: 0 } };
      recX = E.recordAnswer(recX, xs[0], { ok: true }, 1000, '2026-11-29');
      assert.ok(E.recSits(recX).indexOf('tx_sit') >= 0, '記録のある場面に出る');
    } finally { REG.pop(); delete PD.rangeData.tx_grid; }
    assert.strictEqual(E.SITUATIONS.length, 7, '外すと元に戻る');
    assert.strictEqual(E.sitById('tx_sit'), null, '外すと選べない');
    // 外した後も、記録の id が残っていて落ちない（鍵を消した後・友達の端末）
    var ghost = { v: 1, sel: 'tx_sit', stats: { 'tx_sit|A|pairPlus|mid': { n: 5, ok: 2, unknown: 0, ms: 9000 }, 'tx_sit|B|draw|low': { n: 3, ok: 3, unknown: 0, ms: 3000 }, 'bb_call_btn|A|draw|mid': { n: 4, ok: 4, unknown: 0, ms: 4000 } }, daily: { date: '', n: 0 } };
    assert.doesNotThrow(function () {
      assert.deepStrictEqual(E.recSits(ghost), ['bb_call_btn'], '登録簿に無い id は選べない');
      var md = E.mapData(ghost, 'all');
      assert.ok(md.total === 12 && md.rows.length === 6, '地図は記録を消さずに数える');
      assert.doesNotThrow(function () { E.mapData(ghost, 'tx_sit'); E.catSummary(ghost); E.lineBlocked('tx_sit'); E.hasRecords(ghost); });
      assert.strictEqual(E.catSummary(ghost).length, 6);
      var out = E.recordAnswer(ghost, E.buildSession('bb_call_btn', 1, mulberry(1))[0], { ok: true }, 500, '2026-11-29');
      assert.strictEqual(out.stats['tx_sit|A|pairPlus|mid'].n, 5, '登録簿に無い id の記録は消えない');
      assert.ok(E.buildSession('tx_sit', 2, mulberry(2)).every(function (x) { return x.sit === REG[0].id; }), '無い id を指定しても先頭で出題できる');
    });
    // 並べ方：受ける側が先、同じグループは UTG→HJ→CO→BTN→SB
    var ord = E.orderedSits().map(function (x) { return x.id; });
    assert.deepStrictEqual(ord, ['bb_call_btn', 'bb_3bet_btn', 'utg_open', 'hj_open', 'co_open', 'btn_open', 'sb_open']);
    var defendFirst = REG.slice();
    REG.length = 0;
    ['sb_open', 'bb_3bet_co', 'bb_call_sb', 'utg_open', 'bb_call_utg', 'bb_call_btn'].forEach(function (id) {
      REG.push({ id: id, label: id, short: id, role: /call/.test(id) ? 'defend' : 'attack', group: /call/.test(id) ? 'defend' : 'attack', source: { kind: 'grid', key: 'btn_open_25', weights: { R: 1 } } });
    });
    assert.deepStrictEqual(E.orderedSits().map(function (x) { return x.id; }), ['bb_call_utg', 'bb_call_btn', 'bb_call_sb', 'bb_3bet_co', 'utg_open', 'sb_open'], '15件でも受ける側→攻める側、UTG→SB');
    REG.length = 0;
    defendFirst.forEach(function (x) { REG.push(x); });

    // ---- 検算値（bb_call_btn・同梱の初期レンジ表） ----
    var CATS = ['pairPlus', 'draw', 'aHigh', 'kHigh', 'rest'];
    var CHECKS = [
      ['Kh7d2c', [39, 0, 21, 0, 40]],
      ['Kh7h2c', [39, 8, 19, 0, 34]],
      ['Ah7d2c', [41, 3, 0, 18, 38]],
      ['Th8d6c', [43, 28, 9, 11, 9]],
      ['9h8h7c', [52, 38, 3, 5, 3]],
      ['KhQdTc', [60, 26, 0, 0, 14]],
      ['8h8d3c', [23, 0, 21, 17, 39]],
      ['7h5d2c', [31, 8, 17, 16, 28]]
    ];
    CHECKS.forEach(function (t) {
      var bd = E.breakdown('bb_call_btn', t[0]);
      CATS.forEach(function (c, i) {
        assert.ok(Math.abs(bd[c] - t[1][i]) <= 1.5, t[0] + ' ' + c + ' = ' + bd[c].toFixed(2) + '（期待 ' + t[1][i] + '）');
      });
    });

    // ---- どのボード・どのシチュエーションでも合計100 ----
    var r0 = mulberry(7);
    for (var i = 0; i < 60; i++) {
      var board = PD.cards.fmt(PD.cards.randomBoard(r0));
      E.SITUATIONS.forEach(function (s) {
        var bd = E.breakdown(s.id, board);
        var sum = CATS.reduce(function (a, c) { return a + bd[c]; }, 0);
        assert.ok(Math.abs(sum - 100) < 0.01, s.id + ' ' + board + ' の合計 ' + sum);
        CATS.forEach(function (c) { assert.ok(bd[c] >= 0); });
      });
    }
    var rd = E.roundTo100(E.breakdown('bb_call_btn', 'Th8d6c'));
    assert.strictEqual(CATS.reduce(function (a, c) { return a + rd[c]; }, 0), 100, '整数の内訳も合計100');

    // ---- 区分の定義（個別のコンボ） ----
    var P = function (s) { return PD.cards.parseCards(s).cards; };
    assert.strictEqual(E.classifyCombo(P('2s2h'), P('Ks7d9c')), 'pairPlus', 'ポケットはボードに関わらずペア以上');
    assert.strictEqual(E.classifyCombo(P('Ks3d'), P('Ks7d2c')), 'pairPlus', 'ボードのランクと一致');
    assert.strictEqual(E.classifyCombo(P('Ts9d'), P('8s7d6c')), 'pairPlus', 'ストレート完成');
    assert.strictEqual(E.classifyCombo(P('Ks3s'), P('9s7s2s')), 'pairPlus', 'フラッシュ完成');
    assert.strictEqual(E.classifyCombo(P('Ks3s'), P('9s7s2c')), 'draw', 'フラッシュドロー');
    assert.strictEqual(E.classifyCombo(P('Ah5d'), P('4c3s9h')), 'draw', 'A はホイールでも数える');
    assert.strictEqual(E.classifyCombo(P('Ad6h'), P('Ts7c2d')), 'aHigh');
    assert.strictEqual(E.classifyCombo(P('Kd6h'), P('Ts7c2d')), 'kHigh');
    assert.strictEqual(E.classifyCombo(P('Qd6h'), P('Ts8c2d')), 'rest');
    // ボードのスート3枚の上で、手札が1枚だけ同じスートでもドローではない
    assert.strictEqual(E.classifyCombo(P('Qd6h'), P('Ts8s2s')), 'rest');

    // ---- 問題 A ----
    var EXPECT_AB = E.makeOptions;
    for (var seed = 1; seed <= 40; seed++) {
      var r = mulberry(seed);
      [0, 3, 5, 12.4, 17.5, 38.9, 60.1, 92, 97.6, 100].forEach(function (v) {
        var o = EXPECT_AB(v, r);
        assert.strictEqual(o.opts.length, 4);
        assert.strictEqual(new Set(o.opts).size, 4, '重複なし');
        o.opts.forEach(function (x, k) {
          assert.ok(x >= 0 && x <= 100, '0〜100：' + x);
          assert.strictEqual(x % 10 === 0 || x % 10 === 5, true);
          if (k) assert.strictEqual(x - o.opts[k - 1], 10, '10刻み');
        });
        assert.ok(o.opts.indexOf(o.answer) >= 0, '正解を含む');
        assert.strictEqual(o.answer, Math.min(100, Math.round(v / 5) * 5));
      });
    }
    // c の位置が散る
    var posSeen = {};
    var rp = mulberry(3);
    for (var q = 0; q < 80; q++) { var oo = E.makeOptions(50, rp); posSeen[oo.opts.indexOf(oo.answer)] = true; }
    assert.strictEqual(Object.keys(posSeen).length, 4, '正解の位置は4通りに散る');

    // 出さない条件
    assert.strictEqual(E.askAllowed('aHigh', 'Ah7d2c'), false, 'A のあるボードでは Aハイ を聞かない');
    assert.strictEqual(E.askAllowed('kHigh', 'Kh7d2c'), false, 'K のあるボードでは Kハイ を聞かない');
    assert.strictEqual(E.askAllowed('draw', 'Kh7d2c'), false, 'レインボーでドローが空なら聞かない');
    assert.strictEqual(E.askAllowed('draw', 'Kh7h2c'), true, '2トーンなら聞く');
    assert.strictEqual(E.askAllowed('draw', 'Th8d6c'), true, 'つながるなら聞く');
    assert.strictEqual(E.askAllowed('air', 'Kh7d2c'), true);

    // セッション全体
    function checkSession(sel, seedN) {
      var items = E.buildSession(sel, 10, mulberry(seedN));
      assert.strictEqual(items.length, 10, sel + ' は10問');
      var counts = {};
      items.forEach(function (it, k) {
        var sit = E.sitById(it.sit);
        assert.ok(sit, 'シチュエーション');
        if (it.type === 'A') {
          assert.ok(E.askAllowed(it.cat, it.board), '出さない条件 ' + it.cat + ' ' + it.board);
          assert.strictEqual(it.opts.length, 4);
          assert.ok(it.opts.indexOf(it.answer) >= 0);
          assert.ok(it.q.length > 0);
          counts[it.cat] = (counts[it.cat] || 0) + 1;
        } else {
          assert.strictEqual(sit.role, 'defend', 'B は defend だけ');
          assert.ok(E.SIZES.indexOf(it.size) >= 0);
          assert.strictEqual(it.alpha, PD.memo.ALPHA_MEMO[it.size], 'α は ALPHA_MEMO');
          // 弱い順の累積で線が落ちる区分
          var cum = 0, expect = null;
          E.BAND_ORDER.forEach(function (c) {
            var before = cum;
            cum += it.raw[c];
            if (expect === null && before < it.alpha && it.alpha <= cum) expect = c;
          });
          assert.strictEqual(it.answer, expect, 'B の正解区分 ' + it.board);
          assert.ok(it.raw[it.answer] > 0);
          // あいまいな境目は出ない
          var cc = 0;
          for (var b = 0; b < 4; b++) {
            cc += it.raw[E.BAND_ORDER[b]];
            assert.ok(Math.abs(cc - it.alpha) >= 3, 'あいまいな B が出た ' + it.board + ' ' + cc + ' vs ' + it.alpha);
          }
          it.zero.forEach(function (z) { assert.ok(z !== it.answer, '0% の区分は答えにならない'); assert.ok(it.raw[z] < 0.5); });
          assert.ok(E.lineSentence(it).length > 0);
        }
      });
      return items;
    }
    var def = checkSession('bb_call_btn', 11);
    assert.deepStrictEqual(def.map(function (x) { return x.type; }), ['A', 'B', 'A', 'B', 'A', 'B', 'A', 'B', 'A', 'B'], 'defend は A と B を交互');
    E.SITUATIONS.filter(function (x) { return x.role === 'attack'; }).map(function (x) { return x.id; }).forEach(function (s) {
      var it = checkSession(s, 5);
      assert.ok(it.every(function (x) { return x.type === 'A'; }), 'attack は A だけ：' + s);
    });
    var mix = checkSession(E.RANDOM_SEL, 9);
    assert.ok(new Set(mix.map(function (x) { return x.sit; })).size >= 2, 'おまかせは複数のシチュエーション');
    // 決まった種なら同じ出題
    assert.deepStrictEqual(
      E.buildSession('bb_call_btn', 10, mulberry(42)).map(function (x) { return x.board + x.q; }),
      E.buildSession('bb_call_btn', 10, mulberry(42)).map(function (x) { return x.board + x.q; }), '同じ種で同じ出題');
    // ボードの種類が偏らない
    var clsSet = {};
    checkSession('bb_3bet_btn', 21).forEach(function (x) { clsSet[x.bcls] = true; });
    assert.ok(Object.keys(clsSet).length >= 5, 'ボードの種類が回る：' + Object.keys(clsSet).join(','));
    // 区分もばらける（A）
    var askSet = {};
    checkSession('bb_3bet_btn', 22).forEach(function (x) { askSet[x.cat] = true; });
    assert.ok(Object.keys(askSet).length >= 4, '聞く区分がばらける');

    // B：全 alpha で、あいまいを弾いて作れる
    [33, 50, 75].forEach(function (size) {
      var it = E.makeItem({ sitId: 'bb_call_btn', type: 'B', cls: 'dry_high', size: size }, mulberry(size));
      assert.ok(it && it.type === 'B', 'B を作れる ' + size);
    });
    // 線の文
    var fake = { answer: 'aHigh', raw: { rest: 40, kHigh: 12, aHigh: 20, draw: 8, pairPlus: 20 }, bd: { rest: 40, kHigh: 12, aHigh: 20, draw: 8, pairPlus: 20 } };
    assert.strictEqual(E.lineSentence(fake), '残りと Kハイ を全部降ろして、Aハイ の途中まで降ろします');
    assert.strictEqual(E.lineSentence({ answer: 'draw', raw: { rest: 5, kHigh: 0, aHigh: 20, draw: 8, pairPlus: 67 }, bd: { rest: 5, kHigh: 0, aHigh: 20, draw: 8, pairPlus: 67 } }), '残りと Aハイ を全部降ろして、ドローの途中まで降ろします');
    assert.strictEqual(E.lineSentence({ answer: 'rest', raw: fake.raw, bd: fake.bd }), '残り（40%）の中だけで払えます');
    var lc = E.lineCat({ rest: 40, kHigh: 12, aHigh: 20, draw: 8, pairPlus: 20 }, 50);
    assert.strictEqual(lc.cat, 'kHigh');
    assert.strictEqual(lc.ambiguous, true, '52 と 50 は近い');
    assert.strictEqual(E.lineCat({ rest: 40, kHigh: 12, aHigh: 20, draw: 8, pairPlus: 20 }, 30).ambiguous, false);

    // ---- 記録 ----
    withStorage(function () {
      var rec = E.loadRec();
      assert.deepStrictEqual(rec.stats, {});
      var itA = { sit: 'bb_call_btn', type: 'A', cat: 'draw', bcls: 'mid' };
      var itB = { sit: 'bb_call_btn', type: 'B', cat: 'line', answer: 'aHigh', bcls: 'low' };
      rec = E.recordAnswer(rec, itA, { ok: true, unknown: false }, 3000);
      rec = E.recordAnswer(rec, itA, { ok: false, unknown: false }, 5000);
      rec = E.recordAnswer(rec, itA, { ok: false, unknown: true }, 1000);
      rec = E.recordAnswer(rec, itB, { ok: true, unknown: false }, 2000);
      var a = rec.stats['bb_call_btn|A|draw|mid'];
      assert.deepStrictEqual(a, { n: 3, ok: 1, unknown: 1, ms: 9000 }, '正解・不正解・わからないが別々');
      assert.deepStrictEqual(rec.stats['bb_call_btn|B|aHigh|low'], { n: 1, ok: 1, unknown: 0, ms: 2000 });
      assert.strictEqual(E.saveRec(rec), true);
      assert.deepStrictEqual(E.loadRec().stats, rec.stats, '保存して読める');
      assert.ok(globalThis.localStorage.getItem('pd_est_v1'), 'キーは pd_est_v1');
      // 壊れた保存は空に戻る
      globalThis.localStorage.setItem('pd_est_v1', '{oops');
      assert.deepStrictEqual(E.loadRec().stats, {});
      // バックアップ：回数が多い方を残し、2回入れても増えない
      E.saveRec(rec);
      var exp = E.exportState();
      E.clearRec();
      assert.deepStrictEqual(E.loadRec().stats, {});
      E.importState(exp);
      E.importState(exp);
      assert.deepStrictEqual(E.loadRec().stats, rec.stats, '取り込みで復元・重複で増えない');
      // 日ごとの回答数：回答のたびに今日の n が増え、別の日は 0 扱い。バックアップで戻り、2回入れても増えない
      var dr = E.recordAnswer(E.emptyRec(), itA, { ok: true }, 1000, '2026-11-01');
      dr = E.recordAnswer(dr, itA, { ok: true }, 1000, '2026-11-01');
      assert.deepStrictEqual(dr.daily, { date: '2026-11-01', n: 2 });
      assert.strictEqual(E.dailyN(dr, '2026-11-01'), 2);
      assert.strictEqual(E.dailyN(dr, '2026-11-02'), 0, '日付が違えば 0');
      dr = E.recordAnswer(dr, itA, { ok: true }, 1000, '2026-11-02');
      assert.deepStrictEqual(dr.daily, { date: '2026-11-02', n: 1 }, '日が変わればリセット');
      E.saveRec(dr);
      var dexp = E.exportState();
      E.clearRec();
      E.importState(dexp);
      E.importState(dexp);
      assert.deepStrictEqual(E.loadRec().daily, { date: '2026-11-02', n: 1 }, '日ごとの回答数もバックアップで戻る');
      globalThis.localStorage.setItem('pd_est_v1', JSON.stringify({ v: 1, daily: { date: 'bad', n: -3 } }));
      assert.deepStrictEqual(E.loadRec().daily, { date: '', n: 0 }, '壊れた daily は捨てる');
      E.saveRec(rec);
      // 集計
      var items = [{ type: 'A', cat: 'draw' }, { type: 'A', cat: 'draw' }, { type: 'B', cat: 'line' }];
      var sm = E.summarize(items, [{ ok: true }, { ok: false, unknown: true }, { ok: true }]);
      assert.strictEqual(sm.ok, 2);
      assert.strictEqual(sm.unknown, 1);
      assert.deepStrictEqual(sm.byCat.map(function (c) { return c.label + ' ' + c.ok + '/' + c.n; }), ['ドロー 1/2', '線当て 1/1']);
    });

    // ---- 帯の色：白文字（--ink）が 4.5:1 以上 ----
    var tokens = fs.readFileSync(path.join(__dirname, '..', 'css', 'tokens.css'), 'utf8');
    var ink = /--ink:\s*(#[0-9a-fA-F]{6})/.exec(tokens)[1];
    ['rest', 'khigh', 'ahigh', 'draw', 'pair'].forEach(function (k) {
      var m = new RegExp('--est-' + k + ':\\s*(#[0-9a-fA-F]{6})').exec(tokens);
      assert.ok(m, '--est-' + k + ' がある');
      assert.ok(ratio(ink, m[1]) >= 4.5, '--est-' + k + ' と --ink のコントラスト ' + ratio(ink, m[1]).toFixed(2));
    });
  }
};
