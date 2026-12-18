// premise-drill: PD.rangesX（追加レンジの取り込み）と tools/build-ranges.js のテスト。node test/run.js ranges-x
// 小さなデータをテスト内で暗号化する（iter を小さく）。本物の合言葉・本物の暗号文には依存しない。
'use strict';

var path = require('path');

var APP = path.join(__dirname, '..');
var notesB = require(path.join(APP, 'tools', 'build-notes.js'));
var rangesB = require(path.join(APP, 'tools', 'build-ranges.js'));

var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
var notes = require(path.join(APP, 'js', 'notes.js'));
PD.rangeData = require(path.join(APP, 'js', 'range-data.js'));
var memo = require(path.join(APP, 'js', 'memo.js'));
var hm = require(path.join(APP, 'js', 'handmap.js'));
var rx = require(path.join(APP, 'js', 'ranges-x.js'));

var KEY = 'pd_notes_key_v1';
var FAST = { iter: 2000 };

function makeStub() {
  var data = {};
  return {
    _data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

function gridOf(ch) { return new Array(170).join(ch); }

function makeSrc() {
  return {
    v: 1,
    grids: { tx_a: { grid: gridOf('C'), updatedAt: '2026-11-01', source: 't' }, tx_b: { grid: gridOf('F').slice(0, 168) + 'R', updatedAt: '2026-11-01', source: 't' } },
    situations: [
      { id: 'tx_call', label: 'テスト コール', short: 'テスト', role: 'defend', group: 'defend', source: { kind: 'grid', key: 'tx_a', weights: { C: 1, M: 0.5 } } },
      { id: 'tx_raise', label: 'テスト レイズ', short: 'テスト2', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'tx_b', weights: { R: 1, M: 0.5 } } }
    ]
  };
}

/** 作り物の場面つき（grid の場面 tx_n1。AA=R／AKs=M／72o=F／残り C）。本物のレンジ・ハンド・note は使わない */
function makeSrcNodes() {
  var H = PD.range.HANDS;
  var g = gridOf('C').split('');
  g[H.indexOf('AA')] = 'R'; g[H.indexOf('AKs')] = 'M'; g[H.indexOf('72o')] = 'F';
  var grid = g.join('');
  var p = rangesB.gridPcts(grid);
  var s = makeSrc();
  s.grids.tx_n1 = { grid: grid, updatedAt: '2026-11-01', source: 't' };
  s.nodes = [{ id: 'tx_node', label: 'テスト場面', states: 'tx_n1', statesKind: 'grid', reach: null, raiseLabel: 'テストレイズ',
    check: { raise: p.raise, call: p.call, fold: p.fold, tol: 1 } }];
  s.handGroups = [{ grp: 90, node: 'tx_node', hands: ['AA', 'AKs', '72o', '55'], conf: 'one', note: 'テスト用のメモ' }];
  return s;
}

module.exports = {
  name: 'ranges-x（追加レンジの暗号化・取り込み）',
  run: async function (assert) {
    var savedNotesEnc = PD.notesEnc;
    var savedRangesEnc = PD.rangesEnc;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage');
    var ls = makeStub();
    Object.defineProperty(root, 'localStorage', { value: ls, configurable: true, writable: true });
    var REG = PD.rangeData.situations;
    var baseLen = REG.length;
    try {
      var notesEnc = notesB.encrypt([{ id: 'a1', title: 't', summary: 's', html: '<p>x</p>' }], 'open-sesame', FAST);
      var src = makeSrc();
      var enc = rangesB.build(src, 'open-sesame', notesEnc);
      assert.strictEqual(enc.salt, notesEnc.salt, '講座ノートと同じ salt');
      assert.strictEqual(enc.iter, notesEnc.iter);
      assert.notStrictEqual(enc.iv, notesEnc.iv, 'IV は新しく作る');
      assert.strictEqual(enc.count, 2);
      assert.deepStrictEqual(notesB.decrypt(enc, 'open-sesame'), src, 'build 側で復号して一致');
      var txt = rangesB.toFileText(enc);
      assert.ok(txt.indexOf('PD.rangesEnc = {') > 0 && txt.indexOf('tx_call') < 0 && txt.indexOf('open-sesame') < 0, '暗号文のみ');

      // ---- 入力の検査 ----
      function bad(mut, msg) {
        var s = makeSrc(); mut(s);
        assert.throws(function () { rangesB.validate(s); }, msg);
      }
      bad(function (s) { s.grids.tx_a.grid = 'C'; }, '短い grid');
      bad(function (s) { s.grids.tx_a.grid = gridOf('X'); }, '不正な文字');
      bad(function (s) { s.situations[0].source.key = 'nope'; }, 'key が grids に無い');
      bad(function (s) { s.situations[1].id = 'tx_call'; }, 'id 重複');

      // ---- 未設定・鍵なし ----
      PD.notesEnc = notesEnc;
      PD.rangesEnc = undefined;
      assert.strictEqual(rx.available(), false);
      assert.strictEqual(await rx.restore(), false);
      PD.rangesEnc = enc;
      assert.strictEqual(rx.available(), true);
      assert.strictEqual(rx.isLoaded(), false);
      assert.strictEqual(await rx.restore(), false, '鍵が無ければ false');
      assert.strictEqual(REG.length, baseLen, '何も足されない');

      // ---- 解錠 → 取り込み ----
      assert.strictEqual(await notes.unlock('open-sesame'), true);
      var arr = REG; // 同じ配列のまま
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(rx.isLoaded(), true);
      assert.strictEqual(PD.rangeData.situations, arr, '同じ配列のまま');
      assert.strictEqual(REG.length, baseLen + 2);
      var added = REG.filter(function (s) { return s.extra; });
      assert.deepStrictEqual(added.map(function (s) { return s.id; }), ['tx_call', 'tx_raise']);
      assert.ok(REG.slice(0, baseLen).every(function (s) { return !s.extra; }), '既存には extra を付けない');
      assert.strictEqual(PD.rangeData.tx_a.grid.length, 169);
      assert.strictEqual(PD.rangeData.tx_a.v, 1);
      assert.strictEqual(await rx.restore(), true, '2回目も true');
      assert.strictEqual(REG.length, baseLen + 2, '2回目は足さない');

      // ---- unload ----
      rx.unload();
      assert.strictEqual(rx.isLoaded(), false);
      assert.strictEqual(REG.length, baseLen);
      assert.strictEqual(PD.rangeData.tx_a, undefined);
      assert.strictEqual(PD.rangeData.tx_b, undefined);
      assert.ok(PD.rangeData.btn_open_25 && PD.rangeData.btn_open_25.grid, '元のレンジは残る');
      rx.unload(); // 何度呼んでも落ちない
      assert.strictEqual(REG.length, baseLen);

      // ---- 保存済みの鍵だけで開く（ページを開き直した状態） ----
      var keep = ls.getItem(KEY);
      assert.ok(keep);
      notes.lock();
      assert.strictEqual(await rx.restore(), false, 'lock 後は鍵が無い');
      ls.setItem(KEY, keep);
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(REG.length, baseLen + 2);
      rx.unload();

      // id が既にあれば足さない
      REG.push({ id: 'tx_call', label: 'x', short: 'x', role: 'defend', group: 'defend', source: { kind: 'grid', key: 'tx_a', weights: { C: 1 } } });
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(REG.filter(function (s) { return s.id === 'tx_call'; }).length, 1);
      rx.unload();
      REG.pop();
      assert.strictEqual(REG.length, baseLen);

      // ---- 壊れたデータ ----
      var broken = JSON.parse(JSON.stringify(enc));
      broken.ct = broken.ct.slice(0, -8) + 'AAAAAAAA';
      PD.rangesEnc = broken;
      assert.strictEqual(await rx.restore(), false, '改ざんは false');
      PD.rangesEnc = { v: 1, salt: 'x', iv: '!!', ct: '!!' };
      assert.strictEqual(await rx.restore(), false, '壊れた形でも例外を出さない');
      // 復号はできるが中身が不正（grid が短い）
      var badSrc = makeSrc(); badSrc.grids.tx_a.grid = 'CCC';
      PD.rangesEnc = notesB.encrypt(badSrc, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false, '検査に通らなければ false');
      assert.strictEqual(REG.length, baseLen, '失敗では何も足されない');
      assert.strictEqual(rx.isLoaded(), false);
      // 鍵が合わない（別の合言葉で作った暗号文）
      PD.rangesEnc = notesB.encrypt(makeSrc(), 'other', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false);
      assert.ok(ls.getItem(KEY), '失敗でも講座ノートの鍵は消さない');
      notes.lock();

      // ---- nodes／handGroups（場面と「残るハンド」のカード） ----
      var NODES = PD.rangeData.nodes;
      var nBase = NODES.length;
      var cardsBase = memo.CARDS.length;
      var baseIds = memo.CARDS.map(function (c) { return c.id; });
      var src2 = makeSrcNodes();
      var enc2 = rangesB.build(src2, 'open-sesame', notesEnc);
      // 検算：check とずれる／node が無い／ハンド名が違う／states が無い／id 重複
      function bad2(mut, msg) { var q = makeSrcNodes(); mut(q); assert.throws(function () { rangesB.validate(q); }, msg); }
      bad2(function (q) { q.nodes[0].check.raise += 5; }, 'check とずれたらエラー');
      bad2(function (q) { q.handGroups[0].node = 'nope'; }, 'handGroups の node が nodes に無い');
      bad2(function (q) { q.handGroups[0].hands = ['XX']; }, 'ハンド名が違う');
      bad2(function (q) { q.nodes[0].states = 'nope'; }, 'states が grids に無い');
      bad2(function (q) { q.nodes.push(q.nodes[0]); }, 'nodes の id 重複');
      // Wizard との照合（作り物）：同じなら通り、1文字違えば止まる
      var wizOk = { nodes: { tx_node: { grid: src2.grids.tx_n1.grid } } };
      src2.handGroups[0].conf = 'two';
      assert.strictEqual(rangesB.crossCheck(src2, wizOk), 4);
      assert.strictEqual(rangesB.crossCheck(src2, null), 0, 'Wizard の資料が無ければ照合しない');
      var wizNg = { nodes: { tx_node: { grid: src2.grids.tx_n1.grid.replace(/^R/, 'F') } } };
      assert.throws(function () { rangesB.crossCheck(src2, wizNg); }, '食い違いはエラー');
      src2.handGroups[0].conf = 'one';
      var txt2 = rangesB.toFileText(enc2);
      assert.ok(txt2.indexOf('tx_node') < 0 && txt2.indexOf('テスト用のメモ') < 0, '暗号文のみ');

      PD.rangesEnc = enc2;
      // 未解錠：何も足されず、既存のカードは変わらない
      assert.strictEqual(await rx.restore(), false);
      assert.strictEqual(NODES.length, nBase);
      assert.strictEqual(memo.CARDS.length, cardsBase, '未解錠なら既存のカードのまま');
      assert.strictEqual(memo.CARD_BY_ID.pick_hand_tx_node_AA, undefined);
      // 解錠
      assert.strictEqual(await notes.unlock('open-sesame'), true);
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(NODES.length, nBase + 1);
      assert.strictEqual(NODES[nBase].extra, true);
      assert.ok(hm.nodeById('tx_node'));
      assert.strictEqual(memo.CARDS.length, cardsBase + 4, 'カードが 4 枚増える');
      var cA = memo.CARD_BY_ID.pick_hand_tx_node_AA;
      assert.ok(cA && cA.deck === 'hands' && cA.kind === 'pick' && cA.grp === 90 && cA.extra === true && cA.hand === 'AA' && cA.node === 'tx_node');
      assert.deepStrictEqual(cA.opts, ['フォールド', 'コール', 'テストレイズ', '混合']);
      assert.strictEqual(cA.a, 'テストレイズ');
      assert.strictEqual(memo.CARD_BY_ID.pick_hand_tx_node_AKs.a, '混合');
      assert.strictEqual(memo.CARD_BY_ID.pick_hand_tx_node_72o.a, 'フォールド');
      assert.strictEqual(memo.CARD_BY_ID.pick_hand_tx_node_55.a, 'コール');
      // 出題に出る（新規の grp 順の末尾）
      var st0 = memo.defaultState();
      memo.CARDS.forEach(function (c) { if (c.deck === 'hands' && !c.extra) st0.cards[c.id] = { box: 1, due: '2027-01-01', reps: 1, lapses: 0, lastAt: '2026-12-01', note: '' }; });
      var today = memo.todaySet(st0, '2026-12-01', function () { return 0; });
      assert.ok(today.some(function (it) { return it.card.id === 'pick_hand_tx_node_AA'; }), '解錠で出題に出る');
      // grid の場面の stateOf
      assert.strictEqual(hm.stateOf('tx_node', 'AA'), 'raise');
      assert.strictEqual(hm.stateOf('tx_node', 'AKs'), 'mix');
      assert.strictEqual(hm.stateOf('tx_node', '55'), 'call');
      assert.strictEqual(hm.stateOf('tx_node', '72o'), 'fold');
      assert.strictEqual(hm.rangeWeights('tx_node', 'raise').AKs, 0.5);
      assert.strictEqual(hm.handView('tx_node', 'AA').label, 'テストレイズ');
      var bv = hm.bucketView('tx_node', 'raise', 'pocket');
      assert.strictEqual(bv.cells.length, 169);
      assert.ok(bv.hands.some(function (x) { return x.hand === 'AA'; }));
      var pc = hm.bucketPct('tx_node', 'call');
      assert.ok(pc.total > 0);
      assert.strictEqual(await rx.restore(), true, '2回目は足さない');
      assert.strictEqual(memo.CARDS.length, cardsBase + 4);
      // 学習記録は施錠しても消えない
      var st = memo.defaultState();
      st.cards['pick_hand_tx_node_AA'] = { box: 2, due: '2026-12-09', reps: 2, lapses: 0, lastAt: '2026-12-01', note: '' };
      rx.unload();
      assert.strictEqual(NODES.length, nBase, '施錠で場面が消える');
      assert.strictEqual(memo.CARDS.length, cardsBase, '施錠でカードが消える');
      assert.strictEqual(memo.CARD_BY_ID.pick_hand_tx_node_AA, undefined);
      assert.deepStrictEqual(memo.CARDS.map(function (c) { return c.id; }), baseIds, '既存カードの並びは変わらない');
      assert.strictEqual(hm.stateOf('tx_node', 'AA'), 'fold', '場面が無ければ fold（例外なし）');
      assert.strictEqual(PD.rangeData.handGroupsX, undefined);
      assert.strictEqual(st.cards['pick_hand_tx_node_AA'].box, 2, '学習記録はそのまま');
      assert.ok(!memo.todaySet(st, '2026-12-01', function () { return 0; }).some(function (it) { return it.card.id === 'pick_hand_tx_node_AA'; }), '消えている間は出ない');
      assert.doesNotThrow(function () { memo.dueCount(st, '2026-12-20'); });
      // もう一度解錠すれば戻る
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(memo.CARDS.length, cardsBase + 4);
      rx.unload();

      // ---- weights／overrides：同梱の場面のレンジを、ハンドごとの重みに置き換える（作り物の重み） ----
      var E = PD.est || require(path.join(APP, 'js', 'est.js'));
      var sit3 = E.sitById('btn_call_3bet');
      var srcBefore = sit3.source;
      var wBefore = E.weightsFor('btn_call_3bet');
      assert.ok(wBefore.AJs === 1 && !wBefore['72o'], '置き換え前は同梱の4状態');
      var ov = makeSrc();
      ov.weights = { tx_w: { updatedAt: '2026-12-01', source: 't', w: { AA: 0.25, '72o': 1, KQs: 0.03 } } };
      ov.overrides = [{ id: 'btn_call_3bet', source: { kind: 'hands', key: 'tx_w' }, check: { pct: (0.25 * 6 + 12 + 0.03 * 4) / 1326 * 100, tol: 0.01 } }];
      assert.doesNotThrow(function () { rangesB.validate(ov); });
      PD.rangesEnc = rangesB.build(ov, 'open-sesame', notesEnc);
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(E.sitById('btn_call_3bet'), sit3, '場面の入れ物は同じ（id・表示名・記録はそのまま）');
      assert.deepStrictEqual(sit3.source, { kind: 'hands', key: 'tx_w' });
      assert.strictEqual(sit3.exact, true);
      assert.ok(!sit3.extra, '同梱の場面のまま');
      var wAfter = E.weightsFor('btn_call_3bet');
      assert.strictEqual(wAfter.AA, 0.25);
      assert.strictEqual(wAfter['72o'], 1);
      assert.strictEqual(wAfter.KQs, 0.03);
      assert.strictEqual(wAfter.AJs, 0, '重みに無いハンドは 0');
      assert.strictEqual(Object.keys(wAfter).length, 169);
      assert.ok(Math.abs(E.weightedCombos('btn_call_3bet') - (0.25 * 6 + 12 + 0.03 * 4)) < 1e-9, '重み付きコンボ数');
      assert.strictEqual(await rx.restore(), true, '2回目も同じ');
      rx.unload();
      assert.strictEqual(sit3.source, srcBefore, '施錠で元のレンジに戻る');
      assert.strictEqual(sit3.exact, undefined);
      assert.strictEqual(PD.rangeData.tx_w, undefined, '足した重みは消える');
      assert.deepStrictEqual(E.weightsFor('btn_call_3bet'), wBefore);
      // 不正な形は取り込まない（重みが範囲外／weights に無い key）・ビルドの検査でも止まる
      var ovBad1 = makeSrc(); ovBad1.weights = { tx_w: { w: { AA: 1.5 } } }; ovBad1.overrides = [{ id: 'btn_call_3bet', source: { kind: 'hands', key: 'tx_w' }, check: { pct: 1, tol: 5 } }];
      assert.throws(function () { rangesB.validate(ovBad1); });
      PD.rangesEnc = notesB.encrypt(ovBad1, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false);
      assert.strictEqual(sit3.source, srcBefore);
      var ovBad2 = makeSrc(); ovBad2.overrides = [{ id: 'btn_call_3bet', source: { kind: 'hands', key: 'nope' }, check: { pct: 1, tol: 5 } }];
      assert.throws(function () { rangesB.validate(ovBad2); });
      PD.rangesEnc = notesB.encrypt(ovBad2, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false);
      var ovBad3 = JSON.parse(JSON.stringify(ov)); ovBad3.overrides[0].check = { pct: 50, tol: 0.5 };
      assert.throws(function () { rangesB.validate(ovBad3); }, /check と合いません/, '重みの合計が check と合わなければビルドで止まる');
      var ovBad4 = JSON.parse(JSON.stringify(ov)); ovBad4.weights.tx_w.w.XYZ = 1;
      assert.throws(function () { rangesB.validate(ovBad4); });
      // 登録簿に無い id の置き換えは何もしない（追加の場面は置き換えない）
      var ov2 = JSON.parse(JSON.stringify(ov)); ov2.overrides[0].id = 'tx_call';
      PD.rangesEnc = rangesB.build(ov2, 'open-sesame', notesEnc);
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(E.sitById('tx_call').source.kind, 'grid', '追加の場面は置き換えない');
      assert.strictEqual(sit3.source, srcBefore);
      rx.unload();

      // 古い形（nodes／handGroups が無い）でも動く。復号できても場面が不正なら何も足さない
      PD.rangesEnc = enc;
      assert.strictEqual(await rx.restore(), true, '古いバンドルでも true');
      assert.strictEqual(NODES.length, nBase);
      assert.strictEqual(memo.CARDS.length, cardsBase);
      rx.unload();
      var oddSrc = makeSrcNodes(); oddSrc.nodes[0].states = 'nope';
      PD.rangesEnc = notesB.encrypt(oddSrc, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false);
      assert.strictEqual(NODES.length, nBase);
      assert.strictEqual(memo.CARDS.length, cardsBase, '失敗ではカードも足されない');
      // 既存の場面 id は上書きしない
      var dup = makeSrcNodes(); dup.nodes[0].id = 'bb_vs_open'; dup.handGroups = [];
      PD.rangesEnc = notesB.encrypt(dup, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(NODES.length, nBase, '既存の id は足さない');
      assert.ok(!hm.nodeById('bb_vs_open').extra);
      rx.unload();
      notes.lock();
    } finally {
      rx.unload();
      PD.notesEnc = savedNotesEnc;
      PD.rangesEnc = savedRangesEnc;
      if (lsDesc) Object.defineProperty(root, 'localStorage', lsDesc); else delete root.localStorage;
    }
  }
};
