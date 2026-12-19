// premise-drill: 「調べたら違った」の画面（暗記のタップ式・見積もり・フォールド判断の答え合わせ）と設定の「違った記録」のテスト。
// 実行: node test/run.js ui-flags
'use strict';

var path = require('path');
var fs = require('fs');

var ROOT = path.join(__dirname, '..');
var JS = path.join(ROOT, 'js');

function memStorage() {
  var d = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
    setItem: function (k, v) { d[k] = String(v); },
    removeItem: function (k) { delete d[k]; }
  };
}

function seq(vals) { var i = 0; return function () { var v = vals[i % vals.length]; i++; return v; }; }

/** 複数の listener を持てる最小の DOM もどき（flags.attach の結線を確かめる） */
function fakeRoot() {
  var L = {};
  var box = { innerHTML: '', attrs: {}, setAttribute: function (k, v) { this.attrs[k] = v; }, querySelector: function () { return null; } };
  var root = { addEventListener: function (t, fn) { (L[t] = L[t] || []).push(fn); }, contains: function () { return true; } };
  function fire(t, ev) { (L[t] || []).forEach(function (fn) { fn(ev); }); }
  var btn = { disabled: false, getAttribute: function (k) { return k === 'data-act' ? 'flag' : null; } };
  btn.closest = function (sel) { return sel === '[data-act="flag"]' ? btn : (sel === '[data-role="flag-box"]' ? box : (sel === '[data-act]' ? btn : null)); };
  return { root: root, box: box, btn: btn, fire: fire };
}

module.exports = {
  name: 'ui-flags（調べたら違った・3つの答え合わせと設定）',
  run: function (assert) {
    var descLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: memStorage(), configurable: true, writable: true });
    var PD;
    try {
      require(path.join(JS, 'util.js'));
      PD = globalThis.PD;
      PD.cards = require(path.join(JS, 'cards.js'));
      PD.rangeData = require(path.join(JS, 'range-data.js'));
      PD.range = require(path.join(JS, 'range.js'));
      var memo = PD.memo = require(path.join(JS, 'memo.js'));
      var F = PD.flags = require(path.join(JS, 'flags.js'));
      PD.gen = require(path.join(JS, 'generator.js'));
      PD.store = require(path.join(JS, 'store.js'));
      var E = PD.est = require(path.join(JS, 'est.js'));
      var S = PD.solved = require(path.join(JS, 'solved.js'));
      PD.ui = PD.ui || {};
      var memoUi = PD.ui.memo = require(path.join(JS, 'ui', 'memo.js'));
      var estUi = PD.ui.est = require(path.join(JS, 'ui', 'est.js'));
      var settings = PD.ui.settings = require(path.join(JS, 'ui', 'settings.js'));
      F.clear();
      var BTN = '調べたら違った';

      // ================= 暗記（pick） =================
      var card = memo.CARD_BY_ID.pick_ace_call4c;
      assert.ok(card, 'pick のカード');
      var mctx = { memo: { state: memo.defaultState(), items: [{ card: card, kind: 'pick' }], idx: 0, phase: 'ask', result: null } };
      assert.ok(memoUi.html(mctx).indexOf(BTN) < 0, '答える前は出ない');
      mctx.memo.phase = 'reveal'; mctx.memo.result = { pick: 30, ok: true, unknown: false };
      var mh = memoUi.html(mctx);
      assert.ok(mh.indexOf(BTN) >= 0, '答え合わせに出る');
      assert.ok(mh.indexOf('data-act="flag"') > mh.indexOf('pd-src'), '出どころ行の下');
      assert.ok(mh.indexOf('記録しました') < 0);
      // 手書きの kind の違うカード（alpha など）には出ない
      var ah = memoUi.html({ memo: { state: memo.defaultState(), items: [{ card: memo.CARD_BY_ID.alpha_33, kind: 'number' }], idx: 0, phase: 'reveal', result: { ok: true } } });
      assert.ok(ah.indexOf(BTN) < 0, 'タップ式以外には出さない');
      // hands デッキにも出る
      var hcard = memo.CARDS.filter(function (c) { return c.deck === 'hands'; })[0];
      var hh = memoUi.html({ memo: { state: memo.defaultState(), items: [{ card: hcard, kind: 'pick' }], idx: 0, phase: 'reveal', result: { pick: hcard.a, ok: true, unknown: false } } });
      assert.ok(hh.indexOf(BTN) >= 0, 'hands にも出る');

      // 押す：記録・表示の切り替え・出題の進行に触れない
      var held = 0;
      var fr = fakeRoot();
      var calls = [];
      mctx.flagHold = function () { held++; };
      mctx.memoNext = function () { calls.push('next'); };
      memoUi.render({ innerHTML: '', addEventListener: fr.root.addEventListener, contains: fr.root.contains }, mctx);
      fr.fire('click', { target: fr.btn, preventDefault: function () {} });
      var list = F.list();
      assert.strictEqual(list.length, 1, '1件記録');
      assert.strictEqual(list[0].kind, 'memo');
      assert.strictEqual(list[0].ref, card.sit + '｜' + card.q, 'ref は「場面｜問い」');
      assert.strictEqual(list[0].shown, card.a + '%');
      assert.strictEqual(held, 1, '自動で次へのタイマーを止める');
      assert.ok(fr.box.innerHTML.indexOf('記録しました') >= 0 && fr.box.innerHTML.indexOf('調べた値やメモ（任意）') >= 0, 'ボタンが「記録しました」＋メモ欄に変わる');
      assert.ok(fr.box.innerHTML.indexOf('data-act="flag"') < 0);
      assert.deepStrictEqual(calls, [], '進行は動かさない');
      assert.strictEqual(mctx.memo.phase, 'reveal');
      fr.fire('click', { target: fr.btn, preventDefault: function () {} });
      assert.strictEqual(F.list().length, 1, '2回押しても1件');
      assert.ok(memoUi.html(mctx).indexOf('記録しました') >= 0, '描き直しても記録済みの表示');
      // メモ：blur と Enter
      var note = { value: '調べたら 28%', getAttribute: function (k) { return k === 'data-role' ? 'flag-note' : (k === 'data-at' ? list[0].at : null); }, blur: function () { this.blurred = true; } };
      fr.fire('focusout', { target: note });
      assert.strictEqual(F.list()[0].note, '調べたら 28%', 'blur で保存');
      note.value = '28% でした';
      fr.fire('keydown', { key: 'Enter', target: note, preventDefault: function () {} });
      assert.strictEqual(F.list()[0].note, '28% でした', 'Enter で保存');
      assert.strictEqual(note.blurred, true);
      F.clear();

      // ================= 見積もり（内訳当て） =================
      var items = E.buildSession('btn_open', 3, seq([0.1, 0.5, 0.9, 0.3, 0.7, 0.2, 0.8, 0.4]));
      var it = items[0];
      var ectx = { est: { phase: 'reveal', mode: 'count', sel: 'btn_open', items: items, idx: 0, results: [{ ok: true }], result: { ok: true, unknown: false, pick: it.answer }, shownAt: 0 } };
      var eh = estUi.html(ectx);
      assert.ok(eh.indexOf(BTN) >= 0, '見積もりの答え合わせに出る');
      assert.ok(estUi.html({ est: Object.assign({}, ectx.est, { phase: 'ask', result: null }) }).indexOf(BTN) < 0, '答える前は出ない');
      var efr = fakeRoot();
      ectx.flagHold = function () { held++; };
      estUi.render({ innerHTML: '', addEventListener: efr.root.addEventListener, contains: efr.root.contains }, ectx);
      efr.fire('click', { target: efr.btn, preventDefault: function () {} });
      var el = F.list();
      assert.strictEqual(el.length, 1);
      assert.strictEqual(el[0].kind, 'est');
      var sitLab = E.sitById(it.sit).label;
      var boardTxt = F.suitText(it.board);
      assert.strictEqual(el[0].ref, sitLab + '｜' + boardTxt + '｜' + it.q, 'ref は「場面｜ボード｜問い」');
      assert.ok(/[♠♥♦♣]/.test(el[0].ref));
      assert.strictEqual(el[0].shown, it.shown + '%');
      assert.ok(efr.box.innerHTML.indexOf('記録しました') >= 0);
      F.clear();

      // ================= フォールド判断（解いたデータ） =================
      var real = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', 'bb_call_btn.json'), 'utf8'));
      S.setData('bb_call_btn', real);
      var seen = {};
      var rng = seq([0.13, 0.57, 0.91, 0.34, 0.76, 0.22, 0.68, 0.45, 0.05, 0.83, 0.39, 0.62]);
      ['D', 'N', 'P'].forEach(function (type) {
        var sit = null;
        for (var k = 0; k < 60 && !sit; k++) sit = S.makeItem({ type: type, sit: 'bb_call_btn' }, rng);
        assert.ok(sit && sit.type === type, type + ' の問いが作れる');
        var sctx = { est: { phase: 'reveal', mode: 'rank', items: [sit], idx: 0, results: [{ ok: true }], result: { ok: true, unknown: false, pick: sit.answer } } };
        var sh = estUi.html(sctx);
        assert.ok(sh.indexOf(BTN) >= 0, type + ' の答え合わせに出る');
        assert.ok(sh.indexOf('data-act="flag"') > sh.indexOf('pd-est-note'), '出どころ行の下');
        var fr2 = fakeRoot();
        estUi.render({ innerHTML: '', addEventListener: fr2.root.addEventListener, contains: fr2.root.contains }, sctx);
        fr2.fire('click', { target: fr2.btn, preventDefault: function () {} });
        var rec = F.list()[0];
        assert.strictEqual(rec.kind, 'solved');
        // ref は画面のスート入れ替え後ではなく、元のボード（item.board）とハンド（item.hero.hand）
        var orig = F.suitText(sit.board);
        assert.ok(rec.ref.indexOf(orig + '（元の並び）') >= 0, type + '：元のボード');
        assert.ok(rec.ref.indexOf(sit.size + '% ベット') >= 0);
        if (type === 'D') {
          assert.ok(rec.ref.indexOf('｜' + sit.hero.hand + '｜') >= 0, 'D：ハンド');
          assert.ok(rec.ref.slice(-3) === '｜判断');
          assert.strictEqual(rec.shown, { fold: 'フォールド', keep: '続ける', call: 'コール', raise: 'レイズ' }[sit.answer]);
          seen.D = rec;
        }
        if (type === 'N') { assert.ok(/｜全体の量$/.test(rec.ref)); assert.ok(/^\d+(\.\d)?%$/.test(rec.shown)); seen.N = rec; }
        if (type === 'P') { assert.ok(rec.ref.indexOf('｜区分の割合') >= 0); assert.ok(/^\d+(\.\d)?%$/.test(rec.shown)); seen.P = rec; }
        assert.ok(rec.ref.indexOf(E.sitById(sit.sit).label + '｜') === 0, '先頭は場面');
        // 画面に出す並びと元の並びが違うことがある（入れ替えを掛けたスートは ref に出ない）
        if (sit.display && sit.display.board !== sit.board) assert.ok(rec.ref.indexOf(F.suitText(sit.display.board)) < 0, '入れ替え後の並びは書かない');
      });
      assert.strictEqual(F.list().length, 3);
      F.clear();

      // ---- 3択（コール／レイズ）：ボタン・解の1行・「調べたら違った」の shown ----
      var base3 = null;
      for (var k3 = 0; k3 < 60 && !base3; k3++) base3 = S.makeItem({ type: 'D', sit: 'bb_call_btn' }, rng);
      ['fold', 'call', 'raise'].forEach(function (ans) {
        var it3 = JSON.parse(JSON.stringify(base3));
        it3.opts = ['fold', 'call', 'raise'];
        it3.answer = ans;
        var ask = estUi.html({ est: { phase: 'ask', mode: 'rank', items: [it3], idx: 0, results: [] } });
        assert.ok(/data-opts="trio"/.test(ask), '3択は trio');
        assert.strictEqual((ask.match(/data-act="opt"/g) || []).length, 3);
        assert.ok(ask.indexOf('>フォールド<') >= 0 && ask.indexOf('>コール<') >= 0 && ask.indexOf('>レイズ<') >= 0 && ask.indexOf('>続ける<') < 0);
        assert.ok(ask.indexOf('選択肢（フォールド・コール・レイズ）') >= 0);
        var sctx3 = { est: { phase: 'reveal', mode: 'rank', items: [it3], idx: 0, results: [{ ok: true }], result: { ok: true, unknown: false, pick: ans } } };
        var rh = estUi.html(sctx3);
        var verb = { fold: 'フォールドします', call: 'コールします', raise: 'レイズします' }[ans];
        assert.ok(rh.indexOf('解：' + it3.hero.hand + ' は、ほぼ毎回' + verb + '。') >= 0, '解の1行：' + verb);
        assert.ok(rh.indexOf('>コールかレイズ<') >= 0 && rh.indexOf('>続ける<') < 0, '凡例');
        var fr3 = fakeRoot();
        estUi.render({ innerHTML: '', addEventListener: fr3.root.addEventListener, contains: fr3.root.contains }, sctx3);
        fr3.fire('click', { target: fr3.btn, preventDefault: function () {} });
        assert.strictEqual(F.list()[0].shown, { fold: 'フォールド', call: 'コール', raise: 'レイズ' }[ans]);
        F.clear();
      });

      // ================= 設定：違った記録 =================
      var sctx2 = { state: {} };
      var sh0 = settings.html(sctx2);
      assert.ok(sh0.indexOf('data-card="flags"') >= 0 && sh0.indexOf('違った記録') >= 0, 'カードがある');
      assert.ok(sh0.indexOf('まだありません。答え合わせの画面の「調べたら違った」から記録できます。') >= 0, '0件の文言');
      assert.ok(/data-act="flags-copy"[^>]*disabled/.test(sh0) && /data-act="flags-clear"[^>]*disabled/.test(sh0), '0件ではコピー・全部消すを押せない');
      assert.ok(sh0.indexOf('data-card="feedback"') < sh0.indexOf('data-card="flags"') && sh0.indexOf('data-card="flags"') < sh0.indexOf('data-card="data"'), '開発コメントのあと');
      F.add({ at: '2026-11-05T12:34:56.000Z', kind: 'memo', ref: 'BB が BTN の 4ベットにコール｜Aハイは自レンジの何%？', shown: '30%', note: '25% だった<' });
      F.add({ at: '2026-11-06T01:02:03.000Z', kind: 'solved', ref: 'BB コール vs BTN｜A♠7♥2♣（元の並び）｜K5s｜33% ベット｜判断', shown: '続ける' });
      var sh1 = settings.html(sctx2);
      assert.ok(/data-role="flags-count">2</.test(sh1), '件数');
      assert.ok(sh1.indexOf('2026-11-05 12:34') >= 0 && sh1.indexOf('Aハイは自レンジの何%？') >= 0 && sh1.indexOf('>30%<') >= 0, '日付・ref・shown');
      assert.ok(sh1.indexOf('メモ：25% だった&lt;') >= 0, 'メモ（エスケープ）');
      assert.strictEqual((sh1.match(/data-act="flag-del"/g) || []).length, 2, '各行に消す');
      assert.ok(sh1.indexOf('全部コピー') >= 0 && sh1.indexOf('全部消す') >= 0);
      assert.ok(sh1.indexOf('data-role="flags-out"') >= 0, '選択できるテキスト欄（コピーできないとき用）がある');
      assert.ok(sh1.indexOf('まだありません。答え合わせの画面の') < 0 || sh1.indexOf('data-role="flags-count">2<') >= 0);
      // 先頭は新しい順
      assert.ok(sh1.indexOf('2026-11-06') < sh1.indexOf('2026-11-05'));
      F.clear();
    } finally {
      try { PD.flags.clear(); } catch (e) { /* 何もしない */ }
      if (PD && PD.solved) { try { PD.solved.setData('bb_call_btn', null); } catch (e) { /* 何もしない */ } delete PD.solved; }
      if (descLS) Object.defineProperty(globalThis, 'localStorage', descLS); else delete globalThis.localStorage;
    }
  }
};
