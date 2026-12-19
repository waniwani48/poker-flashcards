// 見積もり画面（PD.ui.est.html）と app の進行（estOpen／estStart／estPick／estNext）のテスト。
// 実行: node test/run.js ui-est
'use strict';

var path = require('path');
var fs = require('fs');

var JS = path.join(__dirname, '..', 'js');
var CSS = path.join(__dirname, '..', 'css');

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

module.exports = {
  name: 'ui-est（見積もり画面と進行）',
  run: function (assert) {
    var descLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: memStorage(), configurable: true, writable: true });
    var realSet = globalThis.setTimeout;
    var realClear = globalThis.clearTimeout;
    var timers = {};
    var seq = 0;
    globalThis.setTimeout = function (fn, ms) { seq++; timers[seq] = { fn: fn, ms: ms }; return seq; };
    globalThis.clearTimeout = function (id) { delete timers[id]; };
    try {
      require(path.join(JS, 'util.js'));
      var PD = globalThis.PD;
      PD.cards = require(path.join(JS, 'cards.js'));
      PD.rangeData = require(path.join(JS, 'range-data.js'));
      PD.range = require(path.join(JS, 'range.js'));
      PD.memo = require(path.join(JS, 'memo.js'));
      PD.gen = require(path.join(JS, 'generator.js'));
      PD.store = require(path.join(JS, 'store.js'));
      var E = PD.est = require(path.join(JS, 'est.js'));
      PD.ui = PD.ui || {};
      var ui = PD.ui.est = require(path.join(JS, 'ui', 'est.js'));
      var home = PD.ui.home = require(path.join(JS, 'ui', 'home.js'));
      var app = PD.app = require(path.join(JS, 'app.js'));
      var ctx = app.ctx;
      app.reload();

      assert.ok(app.VIEWS.indexOf('est') >= 0, 'VIEWS に est');
      assert.strictEqual(typeof ui.render, 'function');
      assert.ok(PD.ui.home.html(ctx).indexOf('data-act="est"') >= 0, 'ホームに入口');
      assert.ok(PD.ui.home.html(ctx).indexOf('ランダムなボードで内訳を当てる・1問5秒') >= 0);

      // ---- 開始画面：8チップ＋おまかせ。前回の選択を覚える（解いたデータが無い端末では切り替えも出ない） ----
      app.estOpen();
      assert.strictEqual(ctx.est.phase, 'setup');
      var hs = ui.html(ctx);
      assert.strictEqual((hs.match(/data-act="sel"/g) || []).length, 9, '8つのシチュエーション＋おまかせ');
      assert.ok(hs.indexOf('受ける側') >= 0 && hs.indexOf('打つ側') >= 0, '2グループの見出し');
      assert.ok(hs.indexOf('受ける側') < hs.indexOf('打つ側') && hs.lastIndexOf('data-v="random"') > hs.indexOf('data-v="sb_open"'), 'おまかせは一番下');
      assert.ok(hs.indexOf('おまかせ') >= 0 && hs.indexOf('data-act="start"') >= 0);
      app.estSelect('btn_open');
      assert.strictEqual(E.loadRec().sel, 'btn_open', '選択を保存');
      app.estOpen();
      assert.strictEqual(ctx.est.sel, 'btn_open', '開き直すと前回の選択');
      assert.ok(/data-v="btn_open"[^>]*aria-pressed="true"/.test(ui.html(ctx)));

      // ---- 出題（BB コール：10問すべて A） ----
      var origRandom = Math.random;
      var rg = mulberry(99);
      Math.random = rg;
      try { app.estStart('bb_call_btn'); } finally { Math.random = origRandom; }
      var m = ctx.est;
      assert.strictEqual(m.phase, 'ask');
      assert.strictEqual(m.items.length, 10);
      var hA = ui.html(ctx);
      assert.ok(/data-phase="ask"/.test(hA) && hA.indexOf('わからない') >= 0);
      assert.strictEqual((hA.match(/data-act="opt"/g) || []).length, 4, 'A は4択');
      assert.ok(hA.indexOf('pd-drill-cardface') >= 0, 'ボードは既存のカード表示');
      assert.ok(hA.indexOf('class="pd-prem"') >= 0 && hA.indexOf('>100bb・NL50<') >= 0, '見積もりも前提の行を出す');
      assert.ok(/pd-seat pd-seat-me">(?:(?!<\/span>).)*<b>BB<\/b>/.test(hA) && hA.indexOf('pd-table-act') < 0, '自分の席・アクションの吹き出しは無し');
      assert.ok(hA.indexOf('pd-keycap') >= 0 && hA.indexOf('pd-nodeal') < 0);
      assert.ok(hA.indexOf('1/10') >= 0 && hA.indexOf('aria-label="1/10"') >= 0, '進捗は 1/10（aria-label にも）');
      assert.ok(m.items.every(function (x) { return x.type === 'A'; }), '10問すべて内訳当て（線当ては出ない）');
      assert.ok(hA.indexOf('線当て') < 0);

      // 正解 → reveal・約1.1秒の自動タイマー・記録
      var startedAt = m.shownAt;
      assert.ok(startedAt > 0);
      app.estPick(m.items[0].answer);
      assert.strictEqual(m.phase, 'reveal');
      assert.strictEqual(m.result.ok, true);
      var hR = ui.html(ctx);
      assert.ok(hR.indexOf('pd-nodeal') >= 0 && hR.indexOf('pd-est-res') >= 0 && hR.indexOf('pd-stamp') >= 0, '答えた後');
      assert.ok(hR.indexOf('○') >= 0 && hR.indexOf('pd-est-band') >= 0 && hR.indexOf('実際の値') >= 0, '正解の答え合わせ');
      assert.strictEqual(Object.keys(timers).length, 1, '正解は自動で次へのタイマー');
      assert.strictEqual(timers[seq].ms, 1100);
      // 画面を離れたらタイマーが止まる
      app.go('home');
      assert.strictEqual(Object.keys(timers).length, 0, 'go でタイマーが止まる');
      // 再度の解答は無視（reveal 中）
      app.estPick(m.items[0].answer);
      assert.strictEqual(E.loadRec().stats[E.statKey(m.items[0])].n, 1, '二重記録なし');
      app.estNext();
      assert.strictEqual(m.idx, 1);
      assert.strictEqual(m.phase, 'ask');

      // 2問目：不正解（押した選択肢が赤×、正解が緑○）→ タイマー無し・次へで進む
      var itB = m.items[1];
      var hB = ui.html(ctx);
      assert.strictEqual((hB.match(/data-act="opt"/g) || []).length, 4, 'A は4択');
      var wrong = itB.opts.filter(function (c) { return c !== itB.answer; })[0];
      app.estPick(wrong);
      assert.strictEqual(m.result.ok, false);
      assert.strictEqual(Object.keys(timers).length, 0, '不正解は自動で進まない');
      var hW = ui.html(ctx);
      assert.ok(hW.indexOf('data-state="wrong"') >= 0 && hW.indexOf('data-state="correct"') >= 0 && hW.indexOf('×') >= 0);
      assert.ok(hW.indexOf('pd-est-band') >= 0 && hW.indexOf('pd-est-line') < 0 && hW.indexOf('data-act="next"') >= 0, '帯と次へ（線は無い）');
      app.estNext();

      // わからない（A）
      assert.strictEqual(m.items[2].type, 'A');
      app.estPick(null);
      assert.strictEqual(m.result.unknown, true);
      assert.strictEqual(m.result.ok, false);
      assert.ok(ui.html(ctx).indexOf('実際の値') >= 0, 'わからないでも正解を見せる');
      var stA = E.loadRec().stats[E.statKey(m.items[2])];
      assert.strictEqual(stA.unknown, 1);
      assert.strictEqual(stA.ok, 0);
      app.estNext();

      // 残りを全部不正解／正解で流して終了
      var streakBefore = (ctx.state.counters.streak || {}).last;
      while (m.phase !== 'done') {
        var it = m.items[m.idx];
        app.estPick(it.answer);
        app.estNext();
      }
      assert.strictEqual(m.phase, 'done');
      var hD = ui.html(ctx);
      assert.ok(hD.indexOf('もう10問') >= 0 && hD.indexOf('data-go="home"') >= 0);
      assert.ok(/正解 <span[^>]*>8<\/span>\/10/.test(hD), '正解数 8/10（不正解1・わからない1）：' + (hD.match(/正解 <span[^>]*>\d+<\/span>\/10/) || [''])[0]);
      assert.ok(/ドロー|ペア以上|Aハイ|Kハイ|ペアもドローも無いハンド/.test(hD) && hD.indexOf('線当て') < 0 && /\d\/\d/.test(hD), '区分ごとの正答');
      assert.strictEqual(ctx.state.counters.streak.last, PD.util.today(), '終了で今日やった扱い');
      assert.ok(ctx.state.counters.streak.n >= 1);
      var total = 0;
      var rec = E.loadRec();
      Object.keys(rec.stats).forEach(function (k) { total += rec.stats[k].n; });
      assert.strictEqual(total, 10, '10回答ぶんの記録');
      assert.strictEqual(Object.keys(timers).length, 0);
      assert.ok(streakBefore !== undefined || true);

      // もう10問
      app.estStart(m.sel);
      assert.strictEqual(ctx.est.phase, 'ask');
      assert.strictEqual(ctx.est.idx, 0);
      assert.notStrictEqual(ctx.est, m);

      // attack も A だけ
      app.estStart('bb_3bet_btn');
      assert.ok(ctx.est.items.every(function (x) { return x.type === 'A'; }));

      // エクスポートに est が入り、インポートで戻る
      var json = JSON.parse(PD.store.exportJSON());
      assert.ok(json.est && json.est.stats, 'エクスポートに est');
      var keys = Object.keys(json.est.stats);
      E.clearRec();
      assert.deepStrictEqual(E.loadRec().stats, {});
      var r = PD.store.importJSON(JSON.stringify(json));
      assert.ok(r.ok);
      assert.deepStrictEqual(Object.keys(E.loadRec().stats).sort(), keys.sort(), 'インポートで est が戻る');
      PD.store.resetAll();
      assert.deepStrictEqual(E.loadRec().stats, {}, 'resetAll で est も消える');

      // ---- CSS の約束 ----
      var css = fs.readFileSync(path.join(CSS, 'ui-est.css'), 'utf8');
      assert.ok(/\.pd-est-opt\s*\{[^}]*min-height:\s*(4[8-9]|[5-9]\d)px/.test(css), '選択肢は高さ 48px 以上');
      assert.ok(/\.pd-est-opt-num\s*\{[^}]*min-height:\s*(6[4-9]|[7-9]\d)px/.test(css), '4択は 64px 以上');
      assert.ok(css.indexOf('outline: none') < 0 && css.indexOf('outline: 0') < 0, 'フォーカス表示を消さない');
      var idx = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
      var sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
      assert.ok(idx.indexOf('css/ui-est.css?v=44') >= 0 && idx.indexOf('js/est.js?v=44') >= 0 && idx.indexOf('js/ui/est.js?v=44') >= 0);
      assert.ok(sw.indexOf("'./css/ui-est.css'") >= 0 && sw.indexOf("'./js/est.js'") >= 0 && sw.indexOf("'./js/ui/est.js'") >= 0 && sw.indexOf("var V = '44'") >= 0);
      void home;
    } finally {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
      if (descLS) Object.defineProperty(globalThis, 'localStorage', descLS); else delete globalThis.localStorage;
    }
  }
};
