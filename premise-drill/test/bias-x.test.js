// premise-drill: PD.biasX（偏りカードの取り込み）・tools/build-bias.js・PD.memo.addDeck／removeDeck のテスト。node test/run.js bias-x
// 小さなデータをテスト内で暗号化する（iter を小さく）。本物の合言葉・本物の暗号文には依存しない。
'use strict';

var path = require('path');

var APP = path.join(__dirname, '..');
var notesB = require(path.join(APP, 'tools', 'build-notes.js'));
var biasB = require(path.join(APP, 'tools', 'build-bias.js'));

var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
var notes = require(path.join(APP, 'js', 'notes.js'));
var memo = PD.memo = require(path.join(APP, 'js', 'memo.js'));
var bx = require(path.join(APP, 'js', 'bias-x.js'));
var memoUi = require(path.join(APP, 'js', 'ui', 'memo.js'));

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

function makeSrc() {
  var cards = [];
  [[1, 3], [2, 4], [3, 4], [4, 5]].forEach(function (g) {
    for (var i = 0; i < g[1]; i++) {
      cards.push({ id: 'bt_' + g[0] + '_' + i, grp: g[0], sit: 'テスト場面' + g[0], q: 'テスト問' + g[0] + '-' + i, opts: [10, 20, 30, 40], a: 20, note: 'テスト' });
    }
  });
  cards.push({ id: 'bt_txt', grp: 5, sit: 'テスト場面', q: '文字の選択肢', opts: ['あ', 'い', 'う', 'え'], a: 'い', note: 'テスト' });
  return { v: 1, deck: { id: 'bias', label: '偏りカード（講座）' }, cards: cards };
}

module.exports = {
  name: 'bias-x（偏りカードの暗号化・取り込み・デッキの足し引き）',
  run: async function (assert) {
    var savedNotesEnc = PD.notesEnc;
    var savedBiasEnc = PD.biasEnc;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage');
    var ls = makeStub();
    Object.defineProperty(root, 'localStorage', { value: ls, configurable: true, writable: true });
    var baseCards = memo.CARDS.length;
    var baseDecks = memo.DECKS.length;
    try {
      var notesEnc = notesB.encrypt([{ id: 'a1', title: 't', summary: 's', html: '<p>x</p>' }], 'open-sesame', FAST);
      var src = makeSrc();
      var enc = biasB.build(src, 'open-sesame', notesEnc);
      assert.strictEqual(enc.salt, notesEnc.salt, '講座ノートと同じ salt');
      assert.strictEqual(enc.iter, notesEnc.iter);
      assert.notStrictEqual(enc.iv, notesEnc.iv, 'IV は新しく作る');
      assert.strictEqual(enc.count, src.cards.length);
      assert.deepStrictEqual(notesB.decrypt(enc, 'open-sesame'), src, 'build 側で復号して一致');
      var txt = biasB.toFileText(enc);
      assert.ok(txt.indexOf('PD.biasEnc = {') > 0 && txt.indexOf('テスト問') < 0 && txt.indexOf('open-sesame') < 0, '暗号文のみ');

      // ---- 入力の検査 ----
      function bad(mut, msg) {
        var s = makeSrc(); mut(s);
        assert.throws(function () { biasB.validate(s); }, msg);
      }
      bad(function (s) { s.cards[1].id = s.cards[0].id; }, 'id 重複');
      bad(function (s) { s.cards[0].a = 99; }, 'a が opts に無い');
      bad(function (s) { s.cards[0].opts = [10, 20, 30]; }, 'opts が3つ');
      bad(function (s) { s.cards[0].opts = [10, 20, 30, 40, 50]; }, 'opts が5つ');
      bad(function (s) { s.cards = []; }, 'cards が空');
      bad(function (s) { delete s.deck; }, 'deck が無い');

      // ---- 未設定・鍵なし ----
      PD.notesEnc = notesEnc;
      PD.biasEnc = undefined;
      assert.strictEqual(bx.available(), false);
      assert.strictEqual(await bx.restore(), false);
      PD.biasEnc = enc;
      assert.strictEqual(bx.available(), true);
      assert.strictEqual(bx.isLoaded(), false);
      assert.strictEqual(await bx.restore(), false, '鍵が無ければ false');
      assert.strictEqual(memo.CARDS.length, baseCards, '何も足されない');
      assert.strictEqual(memo.DECKS.length, baseDecks);

      // ---- 解錠 → 取り込み ----
      assert.strictEqual(await notes.unlock('open-sesame'), true);
      var cardsRef = memo.CARDS;
      var decksRef = memo.DECKS;
      assert.strictEqual(await bx.restore(), true);
      assert.strictEqual(bx.isLoaded(), true);
      assert.strictEqual(memo.CARDS, cardsRef, '同じ配列のまま');
      assert.strictEqual(memo.DECKS, decksRef);
      assert.strictEqual(memo.CARDS.length, baseCards + src.cards.length);
      assert.strictEqual(memo.DECKS.length, baseDecks + 1);
      var ids = memo.DECKS.map(function (d) { return d.id; });
      assert.ok(ids.indexOf('bias') >= 0 && ids.indexOf('bias') < ids.indexOf('board'), 'デッキ一覧では「ボード」の前');
      var c0 = memo.CARD_BY_ID.bt_1_0;
      assert.ok(c0 && c0.deck === 'bias' && c0.kind === 'pick' && c0.extra === true && c0.grp === 1);
      assert.ok(memo.CARDS.slice(0, baseCards).every(function (c) { return !c.extra; }), '既存には extra を付けない');
      assert.strictEqual(await bx.restore(), true, '2回目も true');
      assert.strictEqual(memo.CARDS.length, baseCards + src.cards.length, '2回目は足さない');

      // ---- 今日のセット：新規は grp まるごと・1日10枚まで、このデッキ専用の枠 ----
      var st = memo.defaultState();
      var today = '2026-11-10';
      var set = memo.todaySet(st, today, function () { return 0.5; });
      var bias = set.filter(function (x) { return x.card.deck === 'bias'; });
      assert.deepStrictEqual(bias.map(function (x) { return x.card.grp; }).filter(function (g, i, a) { return a.indexOf(g) === i; }), [1, 2], 'grp 1・2（7枚）まで。3 を足すと 11 枚で超える');
      assert.strictEqual(bias.length, 7);
      assert.ok(bias.every(function (x) { return x.kind === 'pick'; }));
      assert.strictEqual(set.filter(function (x) { return x.card.deck === 'pick'; }).length > 0, true, '既存の pick の枠は別');
      var pickN = set.filter(function (x) { return x.card.deck === 'pick'; }).length;
      var plain = memo.dueCount(st, today);
      assert.ok(plain.newAvail >= 7 + pickN, 'dueCount の新規にも数える');
      // 外すと（unload 後の dueCount と比べて）7 枚ぶん減る
      // 有効・無効：既定 ON、OFF にすると出ない
      var off = JSON.parse(JSON.stringify(st)); off.decks.bias = false;
      assert.strictEqual(memo.todaySet(off, today, function () { return 0.5; }).filter(function (x) { return x.card.deck === 'bias'; }).length, 0);
      // 学習記録がある grp は期日どおり：grp 1 を覚えたら次は grp 2 が出る
      var st2 = st;
      bias.filter(function (x) { return x.card.grp === 1; }).forEach(function (x) { st2 = memo.grade(st2, x.card.id, true, today); });
      var set2 = memo.todaySet(st2, today, function () { return 0.5; }).filter(function (x) { return x.card.deck === 'bias'; });
      assert.deepStrictEqual(set2.map(function (x) { return x.card.grp; }).filter(function (g, i, a) { return a.indexOf(g) === i; }), [2, 3], '新規は次の grp（2・3＝8枚）');
      var later = memo.todaySet(st2, '2026-11-12', function () { return 0.5; }).filter(function (x) { return x.card.deck === 'bias' && x.card.grp === 1; });
      assert.strictEqual(later.length, 3, '期日が来たら復習に出る');

      // ---- 答え合わせ：出どころ行・デッキ名 ----
      var item = { card: memo.CARD_BY_ID.bt_1_0, kind: 'pick' };
      var h = memoUi.html({ memo: { state: st, items: [item], idx: 0, phase: 'reveal', result: { pick: 20, ok: true, unknown: false } } });
      assert.ok(h.indexOf('出どころ：講座のノート（講師の発言と、画面に出ていた数字）です。') >= 0, '出どころ');
      assert.ok(h.indexOf('同梱レンジから計算') < 0);
      var ha = memoUi.html({ memo: { state: st, items: [item], idx: 0, phase: 'ask' } });
      assert.ok(ha.indexOf('data-act="opt"') >= 0 && ha.indexOf('テスト場面1') >= 0);
      var hq = memoUi.html({ memo: { state: st, items: [{ card: memo.CARD_BY_ID.bt_txt, kind: 'pick' }], idx: 0, phase: 'reveal', result: { pick: 'い', ok: true, unknown: false } } });
      assert.ok(hq.indexOf('文字の選択肢') >= 0);

      // ---- 設定画面のデッキ一覧 ----
      var settings = require(path.join(APP, 'js', 'ui', 'settings.js'));
      var sh = settings.html({ state: {} });
      assert.ok(sh.indexOf('data-id="bias"') >= 0 && sh.indexOf('偏りカード（講座）') >= 0, 'デッキ一覧に出る');
      assert.strictEqual(settings.apply({ state: {} }, 'memo-deck', { id: 'bias', enabled: false }).ok, true, '切り替えられる');
      assert.strictEqual(memo.loadState().decks.bias, false, 'OFF が保存される');
      assert.strictEqual(settings.apply({ state: {} }, 'memo-deck', { id: 'bias', enabled: true }).ok, true);

      // ---- unload：デッキとカードが消える。記録は残る ----
      memo.saveState(st2);
      bx.unload();
      assert.strictEqual(bx.isLoaded(), false);
      assert.strictEqual(memo.CARDS.length, baseCards);
      assert.strictEqual(memo.DECKS.length, baseDecks);
      assert.strictEqual(memo.CARD_BY_ID.bt_1_0, undefined);
      assert.strictEqual(memo.NEW_PER_DAY_BY.bias, undefined);
      assert.ok(settings.html({ state: {} }).indexOf('data-id="bias"') < 0, '設定の一覧からも消える');
      assert.strictEqual(settings.apply({ state: {} }, 'memo-deck', { id: 'bias', enabled: false }).ok, false, '無いデッキは切り替えない');
      var kept = memo.loadState();
      assert.ok(kept.cards.bt_1_0 && kept.cards.bt_1_0.reps === 1, '学習記録は消さない');
      var after = memo.todaySet(kept, '2026-11-12', function () { return 0.5; });
      assert.ok(after.every(function (x) { return x.card.deck !== 'bias'; }), 'カードは出ない（落ちない）');
      assert.ok(typeof memo.dueCount(kept, '2026-11-12').due === 'number');
      memo.saveState(memo.grade(kept, 'pick_ace_call', true, '2026-11-12'));
      assert.ok(memo.loadState().cards.bt_1_0, '別のカードを採点して保存しても、記録は残る');
      assert.ok(memo.onGap(memo.loadState(), 'baseline', '2026-11-12').cards.bt_1_0);
      bx.unload(); // 何度呼んでも落ちない
      assert.strictEqual(memo.CARDS.length, baseCards);
      assert.strictEqual(memo.removeDeck('pick'), false, '同梱のデッキは外せない');
      assert.strictEqual(memo.removeDeck('nope'), false);
      assert.strictEqual(memo.DECKS.length, baseDecks);

      // 外していた間に保存した OFF の印は、戻ったら効く
      var s3 = memo.loadState(); s3.decks.bias = false; memo.saveState(s3);
      assert.strictEqual(memo.loadState().decks.bias, false, '知らないデッキの印も保存データに残る');
      assert.strictEqual(await bx.restore(), true);
      assert.strictEqual(memo.todaySet(memo.loadState(), '2026-11-20', function () { return 0.5; }).filter(function (x) { return x.card.deck === 'bias'; }).length, 0, 'OFF のまま');
      bx.unload();

      // addDeck：id が既にあれば足さない・不正な形は何もしない
      assert.strictEqual(memo.addDeck({ id: 'tmp', label: 'T' }, [{ id: 'pick_ace_call', grp: 1, q: 'x', opts: [1, 2, 3, 4], a: 1 }, { id: 'tmp_1', grp: 1, q: 'x', opts: [1, 2, 3, 4], a: 1 }]), 1, '既存の id は足さない');
      assert.strictEqual(memo.CARD_BY_ID.pick_ace_call.deck, 'pick', '既存のカードは変えない');
      assert.strictEqual(memo.addDeck({ id: 'tmp', label: 'T' }, [{ id: 'tmp_1', grp: 1, q: 'x', opts: [1, 2, 3, 4], a: 1 }]), 0, '同じ id は2回足さない');
      assert.strictEqual(memo.DECKS.filter(function (d) { return d.id === 'tmp'; }).length, 1);
      assert.strictEqual(memo.addDeck(null, []), 0);
      assert.strictEqual(memo.addDeck({ id: 'pick', label: 'x' }, [{ id: 'zzz', grp: 1, q: 'x', opts: [1, 2, 3, 4], a: 1 }]), 0, '同梱のデッキには足さない');
      assert.strictEqual(memo.removeDeck('tmp'), true);
      assert.strictEqual(memo.CARDS.length, baseCards);

      // ---- 壊れたデータ ----
      var broken = JSON.parse(JSON.stringify(enc));
      broken.ct = broken.ct.slice(0, -8) + 'AAAAAAAA';
      PD.biasEnc = broken;
      assert.strictEqual(await bx.restore(), false, '改ざんは false');
      PD.biasEnc = { v: 1, salt: 'x', iv: '!!', ct: '!!' };
      assert.strictEqual(await bx.restore(), false, '壊れた形でも例外を出さない');
      var badSrc = makeSrc(); badSrc.cards[0].opts = [1, 2];
      PD.biasEnc = notesB.encrypt(badSrc, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await bx.restore(), false, '検査に通らなければ false');
      var noDeck = makeSrc(); delete noDeck.deck;
      PD.biasEnc = notesB.encrypt(noDeck, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await bx.restore(), false);
      assert.strictEqual(memo.CARDS.length, baseCards, '失敗では何も足されない');
      assert.strictEqual(bx.isLoaded(), false);
      PD.biasEnc = notesB.encrypt(makeSrc(), 'other', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await bx.restore(), false, '鍵が合わない');
      assert.ok(ls.getItem(KEY), '失敗でも講座ノートの鍵は消さない');

      // ---- 鍵を消したら（lock）、読み込み直しは false ----
      PD.biasEnc = enc;
      notes.lock();
      assert.strictEqual(await bx.restore(), false);
    } finally {
      bx.unload();
      PD.notesEnc = savedNotesEnc;
      PD.biasEnc = savedBiasEnc;
      notes.lock();
      if (lsDesc) Object.defineProperty(root, 'localStorage', lsDesc); else delete root.localStorage;
    }
  }
};
