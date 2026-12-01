// PD.memo（M1）のテスト。SPEC-memo.md §6 の受入を1項目ずつ assert する。
//   node test/run.js memo
'use strict';

var fs = require('fs');
var path = require('path');
var memo = require(path.join(__dirname, '..', 'js', 'memo.js'));

var MEMO_PATH = path.join(__dirname, '..', 'js', 'memo.js');

/** localStorage スタブ（自分専用。他テストの残留に依存しない） */
function makeStub(seed) {
  var data = {};
  if (seed) for (var k in seed) data[k] = String(seed[k]);
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem: function (key, val) { data[key] = String(val); },
    removeItem: function (key) { delete data[key]; },
    _data: data
  };
}

function install(value) {
  Object.defineProperty(globalThis, 'localStorage', { value: value, configurable: true, writable: true });
}

/** cards のモック（checkBoard 用。実装に依存せず固定値を返す） */
function mockCardsFor(table) {
  return {
    classifyBoard: function (board) { return { cls: (table[board] && table[board].cls) || 'mid' }; },
    drawRanks: function (board) {
      var t = table[board] || {};
      return { gut: t.gut || [], oesd: t.oesd || [] };
    }
  };
}

module.exports = {
  name: 'memo (PD.memo)',
  run: function (assert) {
    var T0 = '2026-10-10';

    // ---------------------------------------------------------------- defaultState
    var d0 = memo.defaultState();
    assert.strictEqual(d0.version, 1);
    assert.deepStrictEqual(d0.cards, {});
    assert.deepStrictEqual(d0.decks, { pick: true, hands: true, alpha: true, anchor: false, eqgap: true, pf: true, board: true });
    assert.deepStrictEqual(d0.migr, { v26: true });
    assert.strictEqual(d0.daily.done, 0);
    assert.strictEqual(d0.daily.finished, false);

    // 契約の定数
    assert.strictEqual(memo.KEY, 'pd_memo_v1');
    assert.deepStrictEqual(memo.ALPHA_MEMO, { 33: 30, 50: 40, 75: 50, 125: 60 });
    assert.deepStrictEqual(memo.MEMO_INTERVALS, [1, 2, 4, 8, 16]);
    assert.strictEqual(memo.NEW_PER_DAY, 4);
    assert.strictEqual(memo.BOARD_PER_DAY, 3);
    assert.strictEqual(memo.CARDS.filter(function (c) { return c.deck === 'alpha'; }).length, 4);
    assert.strictEqual(memo.CARDS.filter(function (c) { return c.deck === 'eqgap'; }).length, 2);
    assert.strictEqual(memo.CARDS.filter(function (c) { return c.deck === 'anchor'; }).length, 12);
    assert.strictEqual(memo.CARDS.filter(function (c) { return c.deck === 'pf'; }).length, 8);

    // ---------------------------------------------------------------- todaySet（初日）
    var s1 = memo.defaultState();
    var rng = function () { return 0; };
    var set1 = memo.todaySet(s1, T0, rng);
    var byDeck = { pick: 0, hands: 0, alpha: 0, anchor: 0, eqgap: 0, pf: 0, board: 0 };
    set1.forEach(function (item) { byDeck[item.card.deck]++; });
    assert.strictEqual(byDeck.alpha, 4, '初日 alpha は4枚全部');
    assert.strictEqual(byDeck.pick, 8, '初日 pick は grp1+grp2 の8枚（grp3 を足すと12枚で10超）');
    assert.strictEqual(byDeck.hands, 10, '初日 hands は grp10 の10枚');
    assert.strictEqual(byDeck.anchor, 0, 'anchor は既定 OFF');
    assert.strictEqual(byDeck.eqgap, 2, '初日 eqgap は2枚全部');
    assert.strictEqual(byDeck.pf, 4, '初日 pf は NEW_PER_DAY=4 枚まで');
    assert.strictEqual(byDeck.board, 3, 'board は常に3枚');
    assert.strictEqual(set1.length, 31);
    assert.strictEqual(set1[0].card.deck, 'pick', 'pick は先頭');

    // deck off なら除外
    var s1b = memo.defaultState();
    s1b.decks.pf = false;
    s1b.decks.board = false;
    var set1b = memo.todaySet(s1b, T0, rng);
    assert.ok(!set1b.some(function (item) { return item.card.deck === 'pf'; }), 'pf オフは除外');
    assert.ok(!set1b.some(function (item) { return item.card.deck === 'board'; }), 'board オフは除外');
    assert.strictEqual(set1b.length, 24, 'pick8+hands10+alpha4+eqgap2のみ');
    var s1c = memo.defaultState();
    s1c.decks.anchor = true;
    assert.strictEqual(memo.todaySet(s1c, T0, rng).filter(function (i) { return i.card.deck === 'anchor'; }).length, 4, 'anchor を ON に戻せる');

    // ---------------------------------------------------------------- pick（タップ式）
    var picks = memo.CARDS.filter(function (c) { return c.deck === 'pick'; });
    assert.strictEqual(picks.length, 32, 'pick は32枚');
    var pickIds = {};
    picks.forEach(function (c) {
      assert.strictEqual(c.kind, 'pick');
      assert.ok(/^pick_/.test(c.id) && !pickIds[c.id], c.id + ' は pick_ で始まり一意');
      pickIds[c.id] = true;
      assert.strictEqual(c.opts.length, 4, c.id + ' の opts は4つ');
      assert.strictEqual(c.opts.filter(function (v, i) { return c.opts.indexOf(v) === i; }).length, 4, c.id + ' の opts に重複なし');
      assert.ok(c.opts.indexOf(c.a) >= 0, c.id + ' の opts に a がある');
      assert.ok(c.sit && c.sit.length > 0 && c.note && c.note.length > 0, c.id + ' に sit と note');
    });
    [1, 2, 3, 4].forEach(function (g) {
      var gs = picks.filter(function (c) { return c.grp === g; });
      assert.strictEqual(gs.length, 4, 'grp' + g + ' は4枚');
      // v42：選択肢は場面ごと。a が自分の opts に入っていることは上で確かめている
      assert.strictEqual(gs.filter(function (c) { return c.opts.indexOf(c.a) >= 0; }).length, 4, 'grp' + g + ' の a は各 opts の中');
    });
    var ps = memo.todaySet(memo.defaultState(), T0, rng).filter(function (i) { return i.card.deck === 'pick'; });
    assert.strictEqual(ps.length, 8, 'pick は grp 単位で10枚を超える手前まで（8枚）');
    for (var pi = 1; pi < ps.length; pi++) assert.ok(ps[pi - 1].card.grp <= ps[pi].card.grp, 'grp 昇順');
    assert.deepStrictEqual(ps.map(function (i) { return i.card.id; }), picks.slice(0, 8).map(function (c) { return c.id; }), '同じ grp 内は定義順');
    // 期日の来た pick と新規が混ざっても grp 順
    var ms = memo.defaultState();
    ms.cards.pick_air_k72b = { box: 0, due: T0, reps: 1, lapses: 1, lastAt: null, note: '' };
    var ps2 = memo.todaySet(ms, T0, rng).filter(function (i) { return i.card.deck === 'pick'; });
    for (var pj = 1; pj < ps2.length; pj++) assert.ok(ps2[pj - 1].card.grp <= ps2[pj].card.grp, '混在でも grp 昇順');
    assert.ok(ps2.some(function (i) { return i.card.id === 'pick_air_k72b'; }), '期日の来た pick も出る');
    // 翌日以降：grp1・2 を済ませた状態では grp3＋grp4（8枚）。grp5 を足すと12枚で超えるので止まる
    var msG = memo.defaultState();
    picks.filter(function (c) { return c.grp <= 2; }).forEach(function (c) {
      msG.cards[c.id] = { box: 1, due: '2099-01-01', reps: 1, lapses: 0, lastAt: null, note: '' };
    });
    var psG = memo.todaySet(msG, T0, rng).filter(function (i) { return i.card.deck === 'pick'; });
    assert.deepStrictEqual(psG.map(function (i) { return i.card.grp; }), [3, 3, 3, 3, 4, 4, 4, 4], 'grp を丸ごと足す（分けない）');
    assert.strictEqual(memo.dueCount(memo.defaultState(), T0).newAvail, 8 + 10 + 4 + 2 + 4, 'newAvail に pick8・hands10（grp 単位）を数える');

    // バケツのカードに map／v29 の id
    var pkById = {};
    picks.forEach(function (c) { pkById[c.id] = c; });
    ['pocket', 'ace', 'king', 'rest'].forEach(function (b) {
      ['bet3c', 'call3c', 'call4c', 'call'].forEach(function (s) { assert.ok(pkById['pick_' + b + '_' + s], b + ' の ' + s); });
      ['bet3', 'call3', 'call4', 'call4b'].forEach(function (s) { assert.ok(!pkById['pick_' + b + '_' + s], b + ' の旧 id ' + s + ' は無い'); });
    });
    var mapSits = [['bb_vs_open', 'call'], ['bb_vs_open', 'raise'], ['btn_vs_3bet', 'call'], ['bb_vs_4bet', 'call']];
    picks.filter(function (c) { return c.grp <= 4; }).forEach(function (c) {
      assert.ok(c.map && c.map.bucket, c.id + ' に map');
      assert.ok(mapSits.some(function (m) { return m[0] === c.map.node && m[1] === c.map.action; }), c.id + ' の map の場面');
    });
    // 古い id の記録が残っていても壊れない
    var oldSt = memo.defaultState();
    oldSt.cards.pick_ace_call4 = { box: 3, due: '2099-01-01', reps: 3, lapses: 0, lastAt: null, note: '' };
    assert.doesNotThrow(function () { memo.todaySet(oldSt, T0, rng); memo.dueCount(oldSt, T0); });
    assert.ok(memo.todaySet(oldSt, T0, rng).length > 0);

    // ---------------------------------------------------------------- hands（残るハンド）
    var hc = memo.CARDS.filter(function (c) { return c.deck === 'hands'; });
    assert.strictEqual(hc.length, 30, 'hands は30枚');
    var want = {
      bb_vs_4bet: { AA: '混合', QQ: 'ジャム', TT: '混合', AKo: 'ジャム', AQs: 'ジャム', A5s: 'ジャム', AJs: 'コール', AQo: '混合', '76s': 'コール', KQo: 'フォールド' },
      btn_vs_3bet: { AA: '4ベット', JJ: '4ベット', TT: '混合', '99': 'コール', '55': 'フォールド', AKo: '4ベット', AQo: '混合', AJs: 'コール', KQs: 'コール', KJo: 'フォールド' },
      bb_vs_open: { TT: '3ベット', AQs: '3ベット', KQs: '3ベット', '99': '混合', KQo: '混合', JTs: '混合', '77': 'コール', K9s: 'コール', K2s: 'コール', A6o: 'フォールド' }
    };
    var grpOf = { bb_vs_4bet: 10, btn_vs_3bet: 11, bb_vs_open: 12 };
    hc.forEach(function (c) {
      assert.strictEqual(c.kind, 'pick');
      assert.strictEqual(c.id, 'pick_hand_' + c.node + '_' + c.hand);
      assert.strictEqual(c.q, c.hand + ' はどうする？');
      assert.strictEqual(c.a, want[c.node][c.hand], c.id + ' の正解');
      assert.strictEqual(c.grp, grpOf[c.node]);
      assert.strictEqual(c.conf, c.node === 'bb_vs_open' ? 'two' : 'one', c.id + ' の conf');
      assert.strictEqual(c.opts.length, 4);
      assert.ok(c.opts.indexOf(c.a) >= 0, c.id + ' の opts に a');
      assert.strictEqual(c.opts[0], 'フォールド');
      assert.strictEqual(c.opts[3], '混合');
      assert.ok(c.sit && c.note, c.id + ' に sit と note');
    });
    // bb_vs_open は新しい10枚（この順）。外した4枚（88・AJs・AJo・A5s）は無い
    assert.deepStrictEqual(hc.filter(function (c) { return c.node === 'bb_vs_open'; }).map(function (c) { return c.hand; }),
      ['TT', 'AQs', 'KQs', '99', 'KQo', 'JTs', '77', 'K9s', 'K2s', 'A6o']);
    ['88', 'AJs', 'AJo', 'A5s'].forEach(function (h) {
      assert.ok(!hc.some(function (c) { return c.id === 'pick_hand_bb_vs_open_' + h; }), h + ' は外した');
    });
    assert.ok(hc.filter(function (c) { return c.node === 'bb_vs_open'; }).every(function (c) { return c.note.indexOf('ここでは聞きません') >= 0; }), 'bb_vs_open の note');
    // 外した4枚の古い id の記録が保存データに残っていても落ちない
    var oldHands = memo.defaultState();
    ['88', 'AJs', 'AJo', 'A5s'].forEach(function (h) {
      oldHands.cards['pick_hand_bb_vs_open_' + h] = { box: 2, due: '2000-01-01', reps: 2, lapses: 0, lastAt: null, note: '' };
    });
    assert.doesNotThrow(function () { memo.todaySet(oldHands, T0, rng); memo.dueCount(oldHands, T0); }, '古い hands id の記録があっても落ちない');
    assert.ok(!memo.todaySet(oldHands, T0, rng).some(function (i) { return /bb_vs_open_(88|AJs|AJo|A5s)$/.test(i.card.id); }), '古い id は出題されない');
    var hs = memo.todaySet(memo.defaultState(), T0, rng).filter(function (i) { return i.card.deck === 'hands'; });
    assert.deepStrictEqual(hs.map(function (i) { return i.card.grp; }), [10, 10, 10, 10, 10, 10, 10, 10, 10, 10], '初日は grp10 の10枚');
    var msH = memo.defaultState();
    hc.filter(function (c) { return c.grp === 10; }).forEach(function (c) {
      msH.cards[c.id] = { box: 1, due: '2099-01-01', reps: 1, lapses: 0, lastAt: null, note: '' };
    });
    var hs2 = memo.todaySet(msH, T0, rng).filter(function (i) { return i.card.deck === 'hands'; });
    assert.strictEqual(hs2[0].card.grp, 11, '次は grp11');
    assert.strictEqual(hs2.length, 10);
    var msOff = memo.defaultState();
    msOff.decks.hands = false;
    assert.ok(!memo.todaySet(msOff, T0, rng).some(function (i) { return i.card.deck === 'hands'; }), 'hands オフは除外');
    // 保存された decks に hands が無い古い状態は ON 扱い
    assert.strictEqual(memo.loadState().decks.hands, true);

    // わからない：lapses 据え置き・翌日 due・ng を増やさない
    var gu0 = memo.grade(memo.defaultState(), 'pick_hit_a', true, T0);
    var gu1 = memo.gradeUnknown(gu0, 'pick_hit_a', '2026-10-12');
    assert.strictEqual(gu1.cards.pick_hit_a.lapses, 0, 'lapses は増えない');
    assert.strictEqual(gu1.cards.pick_hit_a.due, '2026-10-13', '翌日 due');
    assert.strictEqual(gu1.cards.pick_hit_a.box, 0);
    var gu2 = memo.gradeUnknown(memo.defaultState(), 'pick_hit_a', T0);
    assert.strictEqual(gu2.daily.ng, 0, '当日の ng は増えない');
    assert.strictEqual(gu2.cards.pick_hit_a.lapses, 0);
    assert.strictEqual(gu2.cards.pick_hit_a.due, '2026-10-11');

    // 移行：印の無い状態は anchor OFF・pick ON にして印を付け、2回目は上書きしない
    install(makeStub({ pd_memo_v1: JSON.stringify({ version: 1, cards: {}, decks: { alpha: true, anchor: true, eqgap: true, pf: true, board: true } }) }));
    var mg1 = memo.loadState();
    assert.strictEqual(mg1.decks.anchor, false, '移行で anchor OFF');
    assert.strictEqual(mg1.decks.pick, true, '移行で pick ON');
    assert.deepStrictEqual(mg1.migr, { v26: true });
    mg1.decks.anchor = true;
    mg1.decks.pick = false;
    memo.saveState(mg1);
    var mg2 = memo.loadState();
    assert.strictEqual(mg2.decks.anchor, true, '2回目は設定を上書きしない（anchor）');
    assert.strictEqual(mg2.decks.pick, false, '2回目は設定を上書きしない（pick）');
    assert.deepStrictEqual(memo.exportState().migr, { v26: true }, 'export が印を持つ');
    // import：印付きはそのまま、印なし（旧バックアップ）は1回だけ移行
    memo.importState({ version: 1, cards: {}, decks: { pick: false, anchor: true }, migr: { v26: true } });
    var mg3 = memo.loadState();
    assert.strictEqual(mg3.decks.pick, false);
    assert.strictEqual(mg3.decks.anchor, true);
    assert.deepStrictEqual(mg3.migr, { v26: true });
    memo.importState({ version: 1, cards: {}, decks: { anchor: true } });
    assert.strictEqual(memo.loadState().decks.anchor, false, '印の無い import は移行する');
    install(makeStub());

    // ---------------------------------------------------------------- checkAnchor
    assert.strictEqual(memo.checkAnchor('anchor_base', '13 23 18 46').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_base', '13/23/18/46').ok, true, '区切りは何でもよい');
    assert.strictEqual(memo.checkAnchor('anchor_base', '13 23 18').ok, false, '個数不足は不正解');
    assert.strictEqual(memo.checkAnchor('anchor_base', '46 18 23 13').ok, false, '順序も見る');
    assert.strictEqual(memo.checkAnchor('anchor_except', '9 15').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_defend', '32 26 36').ok, true);
    assert.strictEqual(memo.checkAnchor('alpha_33', '30'), null, 'anchor 以外は null');
    assert.strictEqual(memo.anchorSteps().length, 4);
    assert.strictEqual(memo.checkAnchor('anchor_hit', '18 14 8 4').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_fd', '11 20 9').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_sd2', '0 7 26').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_sd2', '0 10 30').ok, false, '10 は 7 から3離れる');
    assert.strictEqual(memo.checkAnchor('anchor_sd2', '0 9 24').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_hi2', '20 15').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_hi2', '19 15').ok, false);
    assert.strictEqual(memo.checkAnchor('anchor_hi2', '22 15').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_air2', '60 54 30 10').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_air2', '60 50 30 10').ok, false);
    assert.strictEqual(memo.checkAnchor('anchor_air2', '62 54 30 12').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_sd', '0 7 26'), null, '旧 id は無い');
    assert.strictEqual(memo.checkAnchor('anchor_3bp_bet2', '19 38 17 26').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_3bp_call2', '26 33 22 19').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_4bp_call2', '17 32 18 32').ok, true);
    // ±2 まで正解（この3枚だけ）
    assert.strictEqual(memo.checkAnchor('anchor_3bp_bet2', '20 40 15 25').ok, true, '±2 ちょうどは ok');
    assert.strictEqual(memo.checkAnchor('anchor_3bp_bet2', '22 38 17 26').ok, false, '+3 は ng');
    assert.strictEqual(memo.checkAnchor('anchor_3bp_call2', '24 35 20 21').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_4bp_call2', '15 34 16 34').ok, true);
    assert.strictEqual(memo.checkAnchor('anchor_4bp_call2', '17 32 18 35').ok, false);
    assert.strictEqual(memo.checkAnchor('anchor_3bp_bet2', '19 38 17').ok, false, '個数が違えば ng');
    assert.strictEqual(memo.checkAnchor('anchor_hit', '17 14 8 4').ok, false, 'ほかのカードは完全一致');
    assert.strictEqual(memo.checkAnchor('anchor_base', '14 23 18 46').ok, false, 'anchor_base も完全一致');
    assert.strictEqual(memo.checkAnchor('anchor_3bp_bet', '19 38 17 26'), null, '旧 id は無い');
    ['anchor_3bp_bet2', 'anchor_3bp_call2', 'anchor_4bp_call2', 'anchor_base'].forEach(function (id) {
      var e = memo.checkAnchor(id, '').expect;
      assert.strictEqual(e.reduce(function (a, b) { return a + b; }, 0), id === 'anchor_4bp_call2' ? 99 : 100, id + ' の合計（4bp だけ四捨五入で99）');
    });
    // タップ式の数字カード：選択肢の差が4以上（差4は pick_hit_a／k9／85／4 の4枚だけ。今回の対象外）、a を含む、4つ、重複なし
    memo.CARDS.forEach(function (c) {
      if (c.deck !== 'pick' || typeof c.a !== 'number') return;
      var o = c.opts.slice().sort(function (x, y) { return x - y; });
      assert.strictEqual(o.length, 4, c.id + ' は4つ');
      assert.strictEqual(new Set(o).size, 4, c.id + ' に重複なし');
      assert.ok(o.indexOf(c.a) >= 0, c.id + ' の opts に a');
      for (var k = 1; k < o.length; k++) assert.ok(o[k] - o[k - 1] >= 4, c.id + ' の選択肢の差が4以上：' + o.join(','));
    });
    memo.CARDS.forEach(function (c) {
      if (c.deck === 'anchor' && c.kind === 'text') assert.ok(memo.checkAnchor(c.id, ''), c.id + ' に暗記値がある');
    });
    assert.ok(memo.anchorNote('anchor_hit').length > 0);
    assert.strictEqual(memo.anchorNote('alpha_33'), '');

    // ---------------------------------------------------------------- grade
    var g0 = memo.defaultState();
    var g1 = memo.grade(g0, 'alpha_33', true, T0);
    assert.strictEqual(g1.cards.alpha_33.box, 1, '○で box+1');
    assert.strictEqual(g1.cards.alpha_33.due, '2026-10-12', 'due = today + MEMO_INTERVALS[1]=2');
    assert.strictEqual(g1.cards.alpha_33.reps, 1);
    assert.strictEqual(g1.cards.alpha_33.lapses, 0);
    assert.strictEqual(g1.daily.date, T0);
    assert.strictEqual(g1.daily.done, 1);
    assert.strictEqual(g1.daily.ok, 1);
    assert.strictEqual(g1.daily.ng, 0);

    var g2 = memo.grade(g1, 'alpha_33', true, '2026-10-12');
    assert.strictEqual(g2.cards.alpha_33.box, 2, '2回目の○で box+1');
    assert.strictEqual(g2.cards.alpha_33.due, '2026-10-16', 'due = 2026-10-12 + MEMO_INTERVALS[2]=4');

    var g3 = memo.grade(g2, 'alpha_33', false, '2026-10-16');
    assert.strictEqual(g3.cards.alpha_33.box, 0, '×で box=0');
    assert.strictEqual(g3.cards.alpha_33.due, '2026-10-17', '×で due=明日');
    assert.strictEqual(g3.cards.alpha_33.lapses, 1);
    assert.strictEqual(g3.daily.date, '2026-10-16', '日付が変わったら daily はリセット');
    assert.strictEqual(g3.daily.done, 1);
    assert.strictEqual(g3.daily.ng, 1);
    assert.strictEqual(g3.daily.ok, 0, '新しい日の daily は前日の ok を持ち越さない');

    // gradeBoard は daily.boardOk/boardN のみ
    var gb0 = memo.defaultState();
    var gb1 = memo.gradeBoard(gb0, true, T0);
    assert.strictEqual(gb1.daily.boardN, 1);
    assert.strictEqual(gb1.daily.boardOk, 1);
    assert.strictEqual(gb1.daily.done, 0, 'gradeBoard は done を増やさない');
    var gb2 = memo.gradeBoard(gb1, false, T0);
    assert.strictEqual(gb2.daily.boardN, 2);
    assert.strictEqual(gb2.daily.boardOk, 1);

    // ---------------------------------------------------------------- onGap
    var og0 = memo.defaultState();
    // alpha の全カードに既存レコードを作る：1枚は未来 due、1枚は今日 due
    og0.cards.alpha_33 = { box: 2, due: '2026-10-20', reps: 2, lapses: 0, lastAt: null, note: '' };
    og0.cards.alpha_50 = { box: 0, due: T0, reps: 1, lapses: 1, lastAt: null, note: '' };
    var og1 = memo.onGap(og0, 'baseline', T0);
    assert.strictEqual(og1.cards.alpha_33.due, '2026-10-11', 'baseline→alpha：未来 due は明日に前倒し');
    assert.strictEqual(og1.cards.alpha_50.due, T0, '既に今日 due ならそのまま');
    assert.ok(!og1.cards.alpha_75, '未学習カードは変更しない（レコードを作らない）');
    // gap が対応しない種類は無変化
    var og2 = memo.onGap(og0, 'none', T0);
    assert.strictEqual(og2.cards.alpha_33.due, '2026-10-20', 'none は対象外のためそのまま');
    // range_state→pf, rule→eqgap の対応も確認
    var og3 = memo.defaultState();
    og3.cards.pf_As = { box: 1, due: '2026-10-25', reps: 1, lapses: 0, lastAt: null, note: '' };
    og3.cards.eqgap_more = { box: 1, due: '2026-10-25', reps: 1, lapses: 0, lastAt: null, note: '' };
    var og4 = memo.onGap(og3, 'range_state', T0);
    assert.strictEqual(og4.cards.pf_As.due, '2026-10-11');
    assert.strictEqual(og4.cards.eqgap_more.due, '2026-10-25', 'range_state は eqgap に影響しない');
    var og5 = memo.onGap(og3, 'rule', T0);
    assert.strictEqual(og5.cards.eqgap_more.due, '2026-10-11');
    assert.strictEqual(og5.cards.pf_As.due, '2026-10-25', 'rule は pf に影響しない');

    // ---------------------------------------------------------------- checkAlpha
    assert.strictEqual(memo.checkAlpha('alpha_33', 30), true);
    assert.strictEqual(memo.checkAlpha('alpha_33', 31), false);
    assert.strictEqual(memo.checkAlpha('alpha_50', 40), true);
    assert.strictEqual(memo.checkAlpha('alpha_75', 50), true);
    assert.strictEqual(memo.checkAlpha('alpha_125', 60), true);
    assert.strictEqual(memo.checkAlpha('alpha_999', 1), false, '未知のサイズは false');

    // ---------------------------------------------------------------- eqgapAnswer
    var more = memo.eqgapAnswer('eqgap_more');
    var alpha = memo.eqgapAnswer('eqgap_alpha');
    assert.strictEqual(more.length, 4, 'more は4件');
    assert.strictEqual(alpha.length, 2, 'alpha は2件');

    // ---------------------------------------------------------------- checkBoard（cards はモック注入）
    var mock1 = mockCardsFor({ 'Ks7d5c': { cls: 'dry_high', gut: [], oesd: [] } });
    var r1 = memo.checkBoard('Ks7d5c', 'ドライ', '無し', mock1);
    assert.strictEqual(r1.clsOk, true);
    assert.strictEqual(r1.ranksOk, true);

    var mock2 = mockCardsFor({ 'QsJd9c': { cls: 'bw_sd', gut: ['K', '8'], oesd: ['T'] } });
    var r2 = memo.checkBoard('QsJd9c', 'BW', 'K T 8', mock2);
    assert.strictEqual(r2.clsOk, true);
    assert.strictEqual(r2.ranksOk, true);
    assert.deepStrictEqual(r2.expect.ranks.slice().sort(), ['8', 'K', 'T']);

    var r3 = memo.checkBoard('QsJd9c', 'BW', 'KT', mock2);
    assert.strictEqual(r3.clsOk, true);
    assert.strictEqual(r3.ranksOk, false, "'KT' は '8' が無いので false");

    // ---------------------------------------------------------------- importState（note 保持）
    install(makeStub());
    var base = memo.defaultState();
    base.cards.pf_As = { box: 2, due: '2026-10-15', reps: 3, lapses: 0, lastAt: null, note: '自分のメモ' };
    memo.saveState(base);
    var imp = memo.importState({
      version: 1,
      cards: { pf_As: { box: 0, due: '2026-10-10', reps: 0, lapses: 0, lastAt: null, note: '上書きされるはずのメモ' } }
    });
    assert.strictEqual(imp.ok, true);
    var after = memo.loadState();
    assert.strictEqual(after.cards.pf_As.note, '自分のメモ', '既存 note が非空なら保持');
    assert.strictEqual(after.cards.pf_As.box, 0, 'note 以外は取り込んだ値で更新');

    var impBad = memo.importState({ version: 2, cards: {} });
    assert.strictEqual(impBad.ok, false, 'version 不一致は ok:false');

    // ---------------------------------------------------------------- localStorage スタブで save/load 往復
    install(makeStub());
    var rt = memo.defaultState();
    rt.cards.alpha_33 = { box: 1, due: '2026-10-12', reps: 1, lapses: 0, lastAt: '2026-10-10T00:00:00.000Z', note: '' };
    memo.saveState(rt);
    var rt2 = memo.loadState();
    assert.strictEqual(rt2.cards.alpha_33.box, 1);
    assert.strictEqual(rt2.cards.alpha_33.due, '2026-10-12');
    // 後始末：他のテストに影響しないよう空のスタブへ
    install(makeStub());

    // ---------------------------------------------------------------- addHandGroups／removeHandGroups（作り物の場面）
    var PDm = globalThis.PD;
    var n0 = memo.CARDS.length;
    assert.strictEqual(memo.addHandGroups([{ grp: 91, node: 'tx_none', hands: ['AA'], note: 'x' }]), 0, '場面が無ければ足さない');
    assert.strictEqual(memo.addHandGroups('x'), 0);
    PDm.rangeData.tx_mm = { v: 1, grid: new Array(170).join('C') };
    PDm.rangeData.nodes.push({ id: 'tx_mm', label: 'テスト', states: 'tx_mm', statesKind: 'grid', reach: null, raiseLabel: '3ベット' });
    try {
      assert.strictEqual(memo.addHandGroups([{ grp: 91, node: 'tx_mm', hands: ['AA', '72o'], conf: 'one', note: 'n' }]), 2);
      assert.strictEqual(memo.addHandGroups([{ grp: 91, node: 'tx_mm', hands: ['AA'], conf: 'one', note: 'n' }]), 0, '同じ id は足さない');
      assert.strictEqual(memo.CARD_BY_ID.pick_hand_tx_mm_AA.a, 'コール');
      assert.strictEqual(memo.CARDS.length, n0 + 2);
      assert.strictEqual(memo.removeHandGroups(), 2);
      assert.strictEqual(memo.CARDS.length, n0);
      assert.strictEqual(memo.CARDS.filter(function (c) { return c.deck === 'hands'; }).length, 30, '同梱の 30 枚は消えない');
    } finally {
      PDm.rangeData.nodes.pop();
      delete PDm.rangeData.tx_mm;
    }

    // ---------------------------------------------------------------- 禁止文字列 grep
    var src = fs.readFileSync(MEMO_PATH, 'utf8');
    var bannedTerms = new RegExp(['乾' + 'い', '濡' + 'れ', '高' + 'カード', '接' + '続'].join('|'));
    assert.ok(!bannedTerms.test(src), '用語はカタカナ正典（禁止語を含まない）');
    assert.ok(src.indexOf('note.com') < 0, 'note.com URL を含まない');
    assert.ok(!/https?:\/\//i.test(src), '生の URL を直接埋め込まない（wizard.BASE 経由のみ）');
  }
};
