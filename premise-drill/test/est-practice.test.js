// 見積もり・暗記 pick の出題画面（上＝進捗、中、下＝固定）／絞り込み・寄せ／見積もりの地図／設定2つのテスト。
// 実行: node test/run.js est-practice
'use strict';

var path = require('path');
var fs = require('fs');

var ROOT = path.join(__dirname, '..');
var JS = path.join(ROOT, 'js');
var CSS = path.join(ROOT, 'css');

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

/** 合成色（rgba を下地に重ねる）と文字色のコントラスト比 */
function lum(rgb) {
  var c = rgb.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function over(rgba, base) {
  return [0, 1, 2].map(function (i) { return rgba[i] * rgba[3] + base[i] * (1 - rgba[3]); });
}
function ratio(a, b) {
  var x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

module.exports = {
  name: 'est-practice（出題画面・絞り込み・地図・設定）',
  run: function (assert) {
    var descLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    var descNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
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
      var memoUi = PD.ui.memo = require(path.join(JS, 'ui', 'memo.js'));
      var mapUi = PD.ui.map = require(path.join(JS, 'ui', 'map.js'));
      var home = PD.ui.home = require(path.join(JS, 'ui', 'home.js'));
      var settings = PD.ui.settings = require(path.join(JS, 'ui', 'settings.js'));
      var app = PD.app = require(path.join(JS, 'app.js'));
      var ctx = app.ctx;
      app.reload();

      // ---------------- 絞り込み（cat・bcls・sit） ----------------
      var s1 = E.buildSessionInfo({ sit: 'bb_call_btn', cat: 'draw', n: 10 }, undefined, mulberry(1));
      assert.strictEqual(s1.items.length, 10);
      assert.ok(s1.items.every(function (x) { return x.type === 'A' && x.cat === 'draw' && x.sit === 'bb_call_btn'; }), 'cat=draw だけ（defend でも線当てを混ぜない）');
      assert.strictEqual(s1.note, '', '緩めていなければ注記なし');

      var s2 = E.buildSession({ sit: 'random', bcls: 'mono', n: 10 }, undefined, mulberry(2));
      assert.ok(s2.every(function (x) { return x.bcls === 'mono'; }), 'bcls=mono だけ');

      var s3 = E.buildSession({ sit: 'bb_call_btn', cat: 'pairPlus', bcls: 'low', n: 10 }, undefined, mulberry(3));
      assert.ok(s3.every(function (x) { return x.cat === 'pairPlus' && x.bcls === 'low' && x.type === 'A'; }), 'cat と bcls の両方');

      var s4 = E.buildSession({ sit: 'bb_call_btn', cat: 'line', n: 10 }, undefined, mulberry(4));
      assert.ok(s4.length === 10 && s4.every(function (x) { return x.type === 'B'; }), 'line は線当てだけ');
      var s4b = E.buildSession({ sit: 'random', cat: 'line', n: 12 }, undefined, mulberry(5));
      assert.ok(s4b.every(function (x) { return x.type === 'B' && E.sitById(x.sit).role === 'defend'; }), 'おまかせ＋line は受ける側だけ');

      var s5 = E.buildSessionInfo({ sit: 'bb_3bet_btn', cat: 'line', n: 10 }, undefined, mulberry(6));
      assert.ok(s5.items.length === 10 && s5.items.every(function (x) { return x.type === 'A'; }), 'attack では line が出ない');
      assert.ok(s5.note.indexOf('線当て') >= 0, '緩めたことを1行で伝える：' + s5.note);

      var s6 = E.buildSession({ sit: 'utg_open', n: 10 }, undefined, mulberry(7));
      assert.ok(s6.every(function (x) { return x.type === 'A' && x.sit === 'utg_open'; }), 'sit 指定');

      // 既存の「出さない」条件は守る（Aハイはボードに A が無い）
      var s7 = E.buildSession({ sit: 'btn_open', cat: 'aHigh', n: 10 }, undefined, mulberry(8));
      assert.ok(s7.every(function (x) { return x.cat === 'aHigh' && !/A/.test(x.board.replace(/[shdc]/g, '')); }), 'Aハイはボードに A が無い');
      var s8 = E.buildSession({ sit: 'btn_open', cat: 'kHigh', n: 10 }, undefined, mulberry(9));
      assert.ok(s8.every(function (x) { return x.cat === 'kHigh' && !/K/.test(x.board.replace(/[shdc]/g, '')); }), 'Kハイはボードに K が無い');

      // 旧い呼び方（sel, n, rng）は変わらない
      var old1 = E.buildSession('bb_call_btn', 10, mulberry(11));
      var old2 = E.buildSession('bb_call_btn', 10, mulberry(11));
      assert.deepStrictEqual(old1.map(function (x) { return x.board + x.q; }), old2.map(function (x) { return x.board + x.q; }));
      assert.ok(old1[0].type === 'A' && old1[1].type === 'B', 'defend は A→B 交互のまま');

      // ---------------- 寄せ ----------------
      function countCat(items) {
        var c = {};
        items.forEach(function (x) { if (x.type === 'A') c[x.cat] = (c[x.cat] || 0) + 1; });
        return c;
      }
      var recW = E.emptyRec();
      ['pairPlus', 'draw', 'air', 'aHigh', 'kHigh'].forEach(function (k) {
        for (var i = 0; i < 20; i++) {
          recW = E.recordAnswer(recW, { sit: 'bb_3bet_btn', type: 'A', cat: k, bcls: 'mid' }, k === 'draw' ? { ok: false } : { ok: true }, 1000);
        }
      });
      var w = E.catWeights(recW);
      assert.ok(Math.abs(w.draw - 21 / 22) < 1e-9 && Math.abs(w.pairPlus - 1 / 22) < 1e-9, '重み＝（外し＋1）÷（回答＋2）');
      assert.strictEqual(E.catWeights(E.emptyRec()), null, '記録が無ければ均等（重み無し）');
      var biased = countCat(E.buildSession({ sit: 'random', n: 60, rec: recW }, undefined, mulberry(21)));
      var flat = countCat(E.buildSession({ sit: 'random', n: 60 }, undefined, mulberry(21)));
      ['pairPlus', 'air', 'aHigh', 'kHigh'].forEach(function (k) {
        assert.ok((biased.draw || 0) > (biased[k] || 0), 'draw が ' + k + ' より多い：' + JSON.stringify(biased));
      });
      assert.ok((biased.draw || 0) >= 30, '外した区分が半数以上：' + biased.draw);
      assert.ok((biased.draw || 0) > (flat.draw || 0) * 1.5, '均等のときより増える');
      // わからない も外しに数える
      var recU = E.recordAnswer(E.emptyRec(), { sit: 'bb_3bet_btn', type: 'A', cat: 'kHigh', bcls: 'mid' }, { unknown: true }, 1000);
      assert.ok(E.catWeights(recU).kHigh > E.catWeights(recU).draw, 'わからないも外し');
      // 指定の区分があるときは寄せない
      var forced = E.buildSession({ sit: 'random', cat: 'pairPlus', n: 10, rec: recW }, undefined, mulberry(22));
      assert.ok(forced.every(function (x) { return x.cat === 'pairPlus'; }));

      // ---------------- 地図の集計 ----------------
      var rec = E.emptyRec();
      function add(sit, type, cat, bcls, oks, ngs, unk) {
        var it = { sit: sit, type: type, cat: type === 'B' ? 'line' : cat, answer: 'rest', bcls: bcls };
        var i;
        for (i = 0; i < oks; i++) rec = E.recordAnswer(rec, it, { ok: true }, 1000);
        for (i = 0; i < ngs; i++) rec = E.recordAnswer(rec, it, { ok: false }, 1000);
        for (i = 0; i < (unk || 0); i++) rec = E.recordAnswer(rec, it, { ok: false, unknown: true }, 1000);
      }
      add('bb_call_btn', 'A', 'draw', 'mid', 2, 4, 1);     // 2/7 ← いちばん外している
      add('bb_call_btn', 'A', 'pairPlus', 'low', 3, 1);    // 3/4 = 75%
      add('bb_3bet_btn', 'A', 'air', 'mono', 4, 0);        // 100%
      add('bb_call_btn', 'A', 'aHigh', 'paired', 1, 1);    // 2件（3件未満）
      add('bb_call_btn', 'B', 'line', 'dry_high', 2, 2);   // 2/4 = 50%（線当て）
      var md = E.mapData(rec);
      assert.strictEqual(md.rows.length, 6);
      assert.deepStrictEqual(md.rows.map(function (r) { return r.cat; }), ['pairPlus', 'draw', 'air', 'aHigh', 'kHigh', 'line']);
      assert.ok(md.rows.every(function (r) { return r.cells.length === 6; }));
      assert.deepStrictEqual(md.rows[0].cells.map(function (c) { return c.bcls; }), ['dry_high', 'bw_sd', 'mid', 'low', 'paired', 'mono']);
      var cDraw = md.rows[1].cells[2];
      assert.strictEqual(cDraw.n, 7);
      assert.strictEqual(cDraw.ok, 2);
      assert.strictEqual(cDraw.pct, 29);
      assert.strictEqual(cDraw.level, 'weak');
      assert.strictEqual(md.rows[0].cells[3].pct, 75);
      assert.strictEqual(md.rows[0].cells[3].level, 'mid');
      assert.strictEqual(md.rows[2].cells[5].pct, 100);
      assert.strictEqual(md.rows[2].cells[5].level, 'good');
      var cFew = md.rows[3].cells[4];
      assert.strictEqual(cFew.n, 2);
      assert.strictEqual(cFew.pct, null, '3件未満は%を出さない');
      assert.strictEqual(cFew.level, 'empty');
      assert.strictEqual(md.rows[4].cells[0].n, 0);
      assert.strictEqual(md.rows[5].cells[0].n, 4, '線当ては種類 B の回答');
      assert.strictEqual(md.rows[5].cells[0].pct, 50);
      assert.deepStrictEqual([md.worst.cat, md.worst.bcls, md.worst.ok, md.worst.n], ['draw', 'mid', 2, 7], 'いちばん外しているマス（正答率29% が最低。線当て25% は…）'.length ? ['draw', 'mid', 2, 7] : null);
      void 0;
      // 絞り込み
      var mdAtk = E.mapData(rec, 'bb_3bet_btn');
      assert.strictEqual(mdAtk.rows[2].cells[5].n, 4);
      assert.strictEqual(mdAtk.rows[1].cells[2].n, 0, 'シチュエーションで絞る');
      assert.deepStrictEqual([mdAtk.worst.cat, mdAtk.worst.bcls], ['air', 'mono'], '絞り込んだ中から選ぶ');
      assert.ok(E.lineBlocked('bb_3bet_btn') && E.lineBlocked('btn_open') && !E.lineBlocked('bb_call_btn') && !E.lineBlocked('all') && !E.lineBlocked('random'));
      assert.deepStrictEqual(E.recSits(rec), ['bb_call_btn', 'bb_3bet_btn']);
      assert.strictEqual(E.mapData(E.emptyRec()).worst, null);
      var cs = E.catSummary(rec);
      assert.strictEqual(cs.length, 6);
      assert.strictEqual(cs[0].pct, 75);
      assert.strictEqual(cs[3].pct, null, 'Aハイは2件＝—');

      // ---------------- 出題画面（見積もり） ----------------
      function idxOf(h, t) { return h.indexOf(t); }
      app.estStart('bb_call_btn');
      var m = ctx.est;
      var hA = ui.html(ctx);
      assert.ok(hA.indexOf('pd-bar') < 0, '出題中は旧い下部バーを出さない（二重にしない）');
      assert.strictEqual((hA.match(/class="pd-q-seg"/g) || []).length, 10, '進捗バーは問題数ぶんの区切り');
      assert.ok(/class="pd-q-prog"[^>]*aria-label="1\/10"/.test(hA), '進捗バーの aria-label に 1/10');
      assert.ok(/class="pd-q-x" data-go="home"/.test(hA) && hA.indexOf('練習タブへ戻る') >= 0, '×は練習タブへ');
      assert.ok(idxOf(hA, 'pd-q-top') < idxOf(hA, 'pd-q-mid') && idxOf(hA, 'pd-q-mid') < idxOf(hA, 'pd-q-dock'), '上・中・下の順');
      assert.ok(idxOf(hA, 'pd-q-dock') < idxOf(hA, 'data-act="opt"'), '選択肢は下の固定部分');
      assert.ok(idxOf(hA, 'pd-q-dock') < idxOf(hA, 'data-act="unknown"'), 'わからないも下の固定部分');
      assert.ok(idxOf(hA, 'pd-est-question') < idxOf(hA, 'pd-q-dock'), '問いは中');
      assert.strictEqual((hA.match(/data-act="opt"/g) || []).length, 4);
      assert.ok(/data-opts="num"/.test(hA));
      assert.ok(hA.indexOf('data-r="todo"') >= 0 && hA.indexOf('data-cur="1"') >= 0);

      // 正解 → 選択肢はその場に残り、わからないがあった場所に「次へ」
      var itA = m.items[0];
      app.estPick(itA.answer);
      var hR = ui.html(ctx);
      assert.strictEqual((hR.match(/data-act="opt"/g) || []).length, 4, '答えた後も選択肢は残る');
      assert.ok(hR.indexOf('data-state="correct"') >= 0);
      assert.ok(hR.indexOf('data-act="unknown"') < 0 && /class="pd-q-slot"><button[^>]*data-act="next"/.test(hR), '次へは同じ場所（slot）');
      assert.ok(idxOf(hR, 'pd-q-dock') < idxOf(hR, 'data-act="next"') && idxOf(hR, 'data-act="opt"') < idxOf(hR, 'data-act="next"'), '次へは選択肢の下');
      assert.ok(idxOf(hR, 'pd-est-verdict') < idxOf(hR, 'pd-q-dock') && idxOf(hR, 'pd-est-band') < idxOf(hR, 'pd-q-dock'), '答え合わせは中');
      assert.ok(hR.indexOf('data-r="ok"') >= 0, '正解の区切りは ok');
      assert.ok(/class="pd-q-slot"/.test(hA) && /class="pd-q-slot"/.test(hR));
      app.estNext();
      // 線当て：縦5行
      var hB = ui.html(ctx);
      assert.ok(/data-opts="cat"/.test(hB) && (hB.match(/data-act="opt"/g) || []).length === 5, '線当ては5区分');
      assert.ok(idxOf(hB, 'pd-q-dock') < idxOf(hB, 'data-act="opt"'));
      var itB = m.items[1];
      var wrongB = itB.opts.filter(function (c) { return c !== itB.answer && itB.zero.indexOf(c) < 0; })[0];
      app.estPick(wrongB);
      assert.ok(ui.html(ctx).indexOf('data-r="ng"') >= 0, '不正解の区切りは ng');
      app.estNext();
      app.estPick(null);
      assert.ok(ui.html(ctx).indexOf('data-r="unk"') >= 0, 'わからないの区切りは unk');
      app.estNext();
      assert.ok(/aria-label="4\/10"/.test(ui.html(ctx)));

      // 終了画面：外した区分があれば3ボタン（外した区分／もう10問／練習へ）
      while (m.phase !== 'done') { app.estPick(m.items[m.idx].answer); app.estNext(); }
      var hD = ui.html(ctx);
      var pWeak = idxOf(hD, '外した区分をもう10問'), pAgain = idxOf(hD, '>もう10問<'), pHome = idxOf(hD, '>練習へ<');
      assert.ok(pWeak > 0 && pWeak < pAgain && pAgain < pHome, '外した区分→もう10問→練習へ の順');
      assert.ok(/data-act="again-weak" data-cat="(pairPlus|draw|air|aHigh|kHigh|line)"/.test(hD));
      assert.ok(hD.indexOf('pd-q-dock') >= 0 && hD.indexOf('data-go="home">練習へ') >= 0);
      // 全問正解なら外した区分のボタンは出ない
      app.estStart('bb_3bet_btn');
      var m2 = ctx.est;
      while (m2.phase !== 'done') { app.estPick(m2.items[m2.idx].answer); app.estNext(); }
      var hD2 = ui.html(ctx);
      assert.ok(hD2.indexOf('外した区分をもう10問') < 0 && hD2.indexOf('もう10問') >= 0 && hD2.indexOf('練習へ') >= 0);
      // 外した区分に絞る（ボタン → ctx.estStart(sel, {cat})）
      app.estStart('bb_3bet_btn');
      var m3 = ctx.est;
      var wrongCat = m3.items[0].cat;
      app.estPick(null); app.estNext();
      while (m3.phase !== 'done') { app.estPick(m3.items[m3.idx].answer); app.estNext(); }
      assert.strictEqual(E.worstCat(m3.items, m3.results).cat, wrongCat, 'いちばん外した区分');
      var calls = [];
      var fakeRoot = {
        innerHTML: '', listeners: {},
        addEventListener: function (t, f) { this.listeners[t] = f; },
        contains: function () { return true; }
      };
      var wctx = Object.assign({}, ctx, { est: m3, estStart: function (a, b) { calls.push([a, b]); } });
      ui.render(fakeRoot, wctx);
      function fakeBtn(act, extra) {
        var attrs = Object.assign({ 'data-act': act }, extra || {});
        var el = { disabled: false, getAttribute: function (k) { return attrs[k] === undefined ? null : attrs[k]; } };
        el.closest = function () { return el; };
        return el;
      }
      fakeRoot.listeners.click({ target: fakeBtn('again-weak', { 'data-cat': wrongCat }), preventDefault: function () {} });
      fakeRoot.listeners.click({ target: fakeBtn('again'), preventDefault: function () {} });
      assert.deepStrictEqual(calls[0], ['bb_3bet_btn', { cat: wrongCat }]);
      assert.strictEqual(calls[1][0], 'bb_3bet_btn');

      // 絞り込みで始めると記録が残り、緩めたときは1行出る
      app.estStart('bb_3bet_btn', { cat: 'line' });
      assert.ok(ctx.est.items.every(function (x) { return x.type === 'A'; }));
      assert.ok(ui.html(ctx).indexOf('pd-q-relax') >= 0 && ui.html(ctx).indexOf('線当て') >= 0, '緩めた理由を画面に出す');
      app.estStart('bb_call_btn', { cat: 'draw', bcls: 'mid' });
      assert.ok(ctx.est.items.every(function (x) { return x.cat === 'draw' && x.bcls === 'mid'; }));
      assert.ok(ui.html(ctx).indexOf('pd-q-relax') < 0);
      assert.deepStrictEqual(ctx.est.filter, { cat: 'draw', bcls: 'mid' });

      // ---------------- 出題画面（暗記 pick） ----------------
      var pickCards = PD.memo.CARDS.filter(function (c) { return c.deck === 'pick'; });
      var mctx = { memo: { state: PD.memo.loadState(), items: pickCards.slice(0, 5).map(function (c) { return { card: c, kind: 'pick' }; }), idx: 2, phase: 'ask', input: { value: '' }, result: null, marks: ['ok', 'ng'] } };
      var hP = memoUi.html(mctx);
      assert.ok(hP.indexOf('pd-bar') < 0, 'pick は旧い下部バーを出さない');
      assert.strictEqual((hP.match(/class="pd-q-seg"/g) || []).length, 5);
      assert.ok(/class="pd-q-prog"[^>]*aria-label="3\/5"/.test(hP));
      assert.ok(hP.indexOf('data-r="ok"') >= 0 && hP.indexOf('data-r="ng"') >= 0 && hP.indexOf('data-cur="1"') >= 0);
      assert.ok(/class="pd-q-x" data-go="home"/.test(hP));
      assert.ok(idxOf(hP, 'pd-q-dock') < idxOf(hP, 'data-act="opt"') && idxOf(hP, 'pd-q-dock') < idxOf(hP, 'data-act="unknown"'));
      assert.ok(idxOf(hP, 'pd-memo-question') < idxOf(hP, 'pd-q-dock'));
      mctx.memo.phase = 'reveal';
      mctx.memo.result = { pick: pickCards[2].a, ok: true, unknown: false };
      var hPR = memoUi.html(mctx);
      assert.strictEqual((hPR.match(/data-act="opt"/g) || []).length, 4, '答えた後も選択肢が残る');
      assert.ok(/class="pd-q-slot"><button[^>]*data-act="pick-next"/.test(hPR) && hPR.indexOf('data-act="unknown"') < 0);

      // ---------------- CSS の約束 ----------------
      var appCss = fs.readFileSync(path.join(CSS, 'app.css'), 'utf8');
      var estCss = fs.readFileSync(path.join(CSS, 'ui-est.css'), 'utf8');
      var memoCss = fs.readFileSync(path.join(CSS, 'ui-memo.css'), 'utf8');
      var mapCss = fs.readFileSync(path.join(CSS, 'ui-map.css'), 'utf8');
      var dock = (appCss.match(/\.pd-q-dock\s*\{[^}]*\}/) || [''])[0];
      assert.ok(/position:\s*fixed/.test(dock) && /bottom:\s*0/.test(dock) && dock.indexOf('env(safe-area-inset-bottom)') >= 0, '下は画面下に固定＋safe-area');
      assert.ok(/\.pd-q-mid\s*\{[^}]*padding-bottom:[^;]*--dock-h[^;]*safe-area-inset-bottom/.test(appCss), '中の下に固定部分と同じ高さの余白');
      assert.ok(/--q-opt:\s*64px/.test(appCss) && /--q-row:\s*48px/.test(appCss), '4択 64px・線当て 48px');
      assert.ok(/\.pd-q\[data-opts="num"\] \.pd-q-opts\s*\{[^}]*repeat\(2,/.test(appCss), '4択は2×2');
      assert.ok(/\.pd-q-unknown\s*\{[^}]*min-height:\s*44px/.test(appCss), 'わからないは 44px 以上');
      assert.ok(/\.pd-memo-opt\s*\{[^}]*min-height:\s*64px/.test(memoCss), '暗記の選択肢も 64px 以上');
      [appCss.slice(appCss.indexOf('タップ式の出題画面')), estCss, memoCss, mapCss, fs.readFileSync(path.join(CSS, 'ui-home.css'), 'utf8'), fs.readFileSync(path.join(CSS, 'ui-settings.css'), 'utf8')].forEach(function (c) {
        assert.ok(c.indexOf('outline: none') < 0 && c.indexOf('outline: 0') < 0, 'フォーカス表示を消さない');
      });
      assert.ok(!/animation\s*:/.test(appCss.slice(appCss.indexOf('タップ式の出題画面'))), '出題画面に動きを足さない');

      // ---------------- 設定2つ ----------------
      var st = ctx.state.settings;
      assert.strictEqual(st.estAutoNext, true, '既定オン');
      assert.strictEqual(st.vibrate, true, '既定オン');
      assert.ok(settings.html(ctx).indexOf('data-id="estAutoNext"') >= 0 && settings.html(ctx).indexOf('正解したら自動で次へ') >= 0);
      assert.ok(settings.html(ctx).indexOf('data-id="vibrate"') >= 0 && settings.html(ctx).indexOf('振動で知らせる') >= 0);
      assert.ok(/data-id="estAutoNext" checked/.test(settings.html(ctx)));
      var r1 = settings.apply(ctx, 'pref', { id: 'estAutoNext', enabled: false });
      assert.ok(r1.ok);
      assert.strictEqual(PD.store.loadState().settings.estAutoNext, false, '保存される');
      assert.ok(!/data-id="estAutoNext" checked/.test(settings.html(ctx)));
      assert.ok(settings.apply(ctx, 'pref', { id: 'vibrate', enabled: false }).ok);
      assert.strictEqual(PD.store.loadState().settings.vibrate, false);
      assert.strictEqual(settings.apply(ctx, 'pref', { id: 'nope', enabled: true }).ok, false);
      // 古い保存（キー無し）は既定オンで読める
      var oldState = PD.store.defaultState();
      delete oldState.settings.estAutoNext; delete oldState.settings.vibrate;
      var norm = PD.store.defaultState();
      assert.strictEqual(norm.settings.estAutoNext, true);
      localStorage.setItem('pd_state_v1', JSON.stringify(oldState));
      app.reload();
      assert.strictEqual(ctx.state.settings.estAutoNext, true, 'キーが無い保存は既定オン');
      assert.strictEqual(app.pref('vibrate'), true);

      // 自動で次へ：オフなら正解でもタイマーを張らない／オンなら張る
      settings.apply(ctx, 'pref', { id: 'estAutoNext', enabled: false });
      app.estStart('bb_3bet_btn');
      Object.keys(timers).forEach(function (k) { delete timers[k]; });
      app.estPick(ctx.est.items[0].answer);
      assert.strictEqual(ctx.est.result.ok, true);
      assert.strictEqual(Object.keys(timers).length, 0, '自動で次へがオフ：正解でも待つ');
      assert.ok(ui.html(ctx).indexOf('data-act="next"') >= 0);
      settings.apply(ctx, 'pref', { id: 'estAutoNext', enabled: true });
      app.estStart('bb_3bet_btn');
      app.estPick(ctx.est.items[0].answer);
      assert.strictEqual(Object.keys(timers).length, 1, 'オン：自動で次へ');
      app.go('home');
      // 暗記 pick も同じ設定
      settings.apply(ctx, 'pref', { id: 'estAutoNext', enabled: false });
      ctx.memo = { state: PD.memo.loadState(), items: pickCards.slice(0, 3).map(function (c) { return { card: c, kind: 'pick' }; }), idx: 0, phase: 'ask', input: { value: '' }, result: null };
      app.memoPick(pickCards[0].a);
      assert.strictEqual(Object.keys(timers).length, 0, '暗記 pick もオフなら待つ');
      assert.deepStrictEqual(ctx.memo.marks, ['ok'], '進捗バー用の印');
      settings.apply(ctx, 'pref', { id: 'estAutoNext', enabled: true });

      // 振動：正解 10、不正解 [30,40,30]。オフ・API 無し・例外でも落ちない
      var buzz = [];
      Object.defineProperty(globalThis, 'navigator', { value: { vibrate: function (p) { buzz.push(p); return true; } }, configurable: true, writable: true });
      settings.apply(ctx, 'pref', { id: 'vibrate', enabled: true });
      app.estStart('bb_3bet_btn');
      var it0 = ctx.est.items[0];
      app.estPick(it0.answer);
      app.estNext();
      var it1 = ctx.est.items[1];
      var bad = it1.opts.filter(function (v) { return v !== it1.answer; })[0];
      app.estPick(bad);
      assert.deepStrictEqual(buzz, [10, [30, 40, 30]], '正解 10ms／不正解 [30,40,30]');
      settings.apply(ctx, 'pref', { id: 'vibrate', enabled: false });
      app.estNext();
      app.estPick(ctx.est.items[2].answer);
      assert.strictEqual(buzz.length, 2, '振動オフなら鳴らさない');
      settings.apply(ctx, 'pref', { id: 'vibrate', enabled: true });
      Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
      app.estNext();
      app.estPick(ctx.est.items[3].answer);   // vibrate 関数が無い環境：何も起きない
      Object.defineProperty(globalThis, 'navigator', { value: { vibrate: function () { throw new Error('x'); } }, configurable: true, writable: true });
      app.estNext();
      app.estPick(ctx.est.items[4].answer);   // 例外でも進行は止まらない
      assert.strictEqual(ctx.est.phase, 'reveal');
      app.go('home');

      // ---------------- 見積もりの地図（画面） ----------------
      E.clearRec();
      var hE0 = mapUi.emapHtml(ctx);
      assert.ok(hE0.indexOf('見積もりを10問やると、ここに地図が出ます') >= 0 && hE0.indexOf('見積もりを始める') >= 0 && hE0.indexOf('ここを10問') < 0, '記録が無いとき');
      assert.strictEqual((hE0.match(/class="pd-emap-cell"/g) || []).length, 36, '6×6 のマス');
      assert.strictEqual((hE0.match(/data-level="empty"/g) || []).length >= 36, true);
      E.saveRec(rec);
      ctx.estMapSit = 'all';
      var hE = mapUi.emapHtml(ctx);
      assert.ok(hE.indexOf('いちばん外している：<b>ドロー × ミドル</b><span class="pd-mono">（2/7）</span>') >= 0, 'いちばん外している行');
      assert.ok(/data-act="emap-go" data-cat="draw" data-bcls="mid">ここを10問/.test(hE));
      ['ペア以上', 'ドロー', '降りる原資', 'Aハイ', 'Kハイ', '線当て', 'ドライ', 'BW', 'ミドル', 'ロー', 'ペア', 'モノ'].forEach(function (w) {
        assert.ok(hE.indexOf('>' + w + '<') >= 0, '行・列の名前：' + w);
      });
      assert.ok(/data-level="weak"[^>]*data-n="7"[^>]*data-cat="draw" data-bcls="mid"/.test(hE) && hE.indexOf('>29<span class="pd-emap-unit">%</span>') >= 0, '3件以上は%を数字で');
      assert.ok(hE.indexOf('>2件<') >= 0 && /data-level="empty" data-n="2"/.test(hE), '1〜2件は小さく件数');
      assert.ok(/data-level="good"/.test(hE) && /data-level="mid"/.test(hE));
      assert.ok(hE.indexOf('50%未満') >= 0 && hE.indexOf('80%以上') >= 0 && hE.indexOf('pd-emap-legend') >= 0, '凡例');
      assert.ok(hE.indexOf('data-v="all"') >= 0 && hE.indexOf('data-v="bb_call_btn"') >= 0 && hE.indexOf('data-v="bb_3bet_btn"') >= 0 && hE.indexOf('data-v="btn_open"') < 0, '絞り込みは「すべて」＋記録のあるシチュエーション');
      assert.ok(!/data-cat="line"[^>]*disabled/.test(hE), 'すべて：線当ても押せる');
      ctx.estMapSit = 'bb_3bet_btn';
      var hE3 = mapUi.emapHtml(ctx);
      assert.ok(/data-cat="line" data-bcls="[a-z_]+" disabled aria-disabled="true"/.test(hE3), 'attack だけの絞り込みでは線当ての行が押せない');
      assert.strictEqual((hE3.match(/data-cat="line"[^>]*disabled/g) || []).length, 6);
      assert.strictEqual((hE3.match(/data-cat="draw"[^>]*disabled/g) || []).length, 0);
      ctx.estMapSit = 'bb_call_btn';
      assert.ok(!/data-cat="line"[^>]*disabled/.test(mapUi.emapHtml(ctx)), 'defend なら押せる');
      assert.ok(/class="pd-emap-grid"/.test(hE) && /grid-template-columns:\s*68px repeat\(6, minmax\(0, 1fr\)\)/.test(mapCss), '横にはみ出さない格子（375px）');
      // 全体のHTMLでは弱点マップの上に出る
      var fullMap = mapUi.html(ctx);
      assert.ok(fullMap.indexOf('pd-emap') >= 0 && fullMap.indexOf('pd-emap') < fullMap.indexOf('pd-map-top'), '今の弱点マップの上');
      // 操作：マス → estStart(絞り込みの sit, { cat, bcls })、すべて → おまかせ、絞り込みチップで描き直し
      var mapCalls = [];
      var mroot = {
        innerHTML: '', listeners: {}, card: { outerHTML: '' },
        addEventListener: function (t, f) { this.listeners[t] = f; },
        contains: function () { return true; },
        querySelector: function (sel) { return sel === '.pd-emap' ? this.card : null; }
      };
      var mctx2 = { state: ctx.state, log: [], estMapSit: 'all', estStart: function (a, b) { mapCalls.push([a, b]); }, estQuick: function () { mapCalls.push(['quick']); } };
      mapUi.render(mroot, mctx2);
      function mapBtn(act, attrs, disabled) {
        var a = Object.assign({ 'data-act': act }, attrs || {});
        var el = { disabled: !!disabled, getAttribute: function (k) { return a[k] === undefined ? null : a[k]; } };
        el.closest = function (sel) { return /emap/.test(sel) ? el : null; };
        return el;
      }
      mroot.listeners.click({ target: mapBtn('emap-go', { 'data-cat': 'draw', 'data-bcls': 'mid' }), preventDefault: function () {} });
      assert.deepStrictEqual(mapCalls[0], ['random', { cat: 'draw', bcls: 'mid' }], 'すべて＝おまかせ');
      mroot.listeners.click({ target: mapBtn('emap-sit', { 'data-v': 'bb_call_btn' }), preventDefault: function () {} });
      assert.strictEqual(mctx2.estMapSit, 'bb_call_btn');
      assert.ok(mroot.card.outerHTML.indexOf('pd-emap') >= 0 && mroot.card.outerHTML.indexOf('aria-pressed="true"') >= 0, '絞り込みでその場に描き直す');
      mroot.listeners.click({ target: mapBtn('emap-go', { 'data-cat': 'line', 'data-bcls': 'low' }), preventDefault: function () {} });
      assert.deepStrictEqual(mapCalls[1], ['bb_call_btn', { cat: 'line', bcls: 'low' }], '絞り込みのシチュエーションで始める');
      mroot.listeners.click({ target: mapBtn('emap-go', { 'data-cat': 'line', 'data-bcls': 'low' }, true), preventDefault: function () {} });
      assert.strictEqual(mapCalls.length, 2, '押せないマスは何も始めない');
      mroot.listeners.click({ target: mapBtn('emap-start'), preventDefault: function () {} });
      assert.deepStrictEqual(mapCalls[2], ['quick']);
      // 地図から始めると app が絞り込みどおりのセッションを作る
      app.estStart('random', { cat: 'draw', bcls: 'mid' });
      assert.ok(ctx.est.items.every(function (x) { return x.cat === 'draw' && x.bcls === 'mid'; }));
      app.go('home');

      // 地図の地と文字のコントラスト（--ink #f5f5f5、下地は --surface #1f1f1f）
      var tok = fs.readFileSync(path.join(CSS, 'tokens.css'), 'utf8');
      var weak = /--est-weak-bg:\s*rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tok);
      var good = /--est-good-bg:\s*rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(tok);
      assert.ok(weak && good, '薄い地の変数は2つ');
      [weak, good].forEach(function (mm) {
        var bg = over([+mm[1], +mm[2], +mm[3], +mm[4]], [0x1f, 0x1f, 0x1f]);
        assert.ok(ratio([0xf5, 0xf5, 0xf5], bg) >= 4.5, '地と --ink のコントラスト 4.5:1 以上：' + ratio([0xf5, 0xf5, 0xf5], bg).toFixed(2));
      });
      assert.ok(ratio([0xf5, 0xf5, 0xf5], [0x36, 0x36, 0x36]) >= 4.5, '中間（--surface-3）');

      // ---------------- ホーム：地図の要約 ----------------
      E.clearRec();
      var hh0 = home.html(ctx);
      assert.ok(hh0.indexOf('まだ記録がありません') >= 0 && hh0.indexOf('pd-home-ebars') < 0, '記録が無いときは今のカード');
      E.saveRec(rec);
      var hh = home.html(ctx);
      assert.ok(hh.indexOf('pd-home-ebars') >= 0 && hh.indexOf('まだ記録がありません') < 0, '見積もりの記録があれば要約に置き換わる');
      assert.strictEqual((hh.match(/class="pd-home-ebar"/g) || []).length, 6, '区分6つ');
      assert.ok(hh.indexOf('data-go="map"') >= 0, '押すと弱点タブ');
      assert.ok(/pd-home-ebar-val pd-mono">—</.test(hh) && /pd-home-ebar-val pd-mono">75%</.test(hh), '3件未満は—、それ以外は%');
      E.clearRec();

      // ---------------- バージョン ----------------
      var idxHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      var swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
      assert.ok(idxHtml.indexOf('?v=26') < 0, 'index.html に ?v=26 が残っていない');
      assert.ok(idxHtml.indexOf('?v=30') >= 0 && /var V = '30'/.test(swJs));
    } finally {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
      if (descLS) Object.defineProperty(globalThis, 'localStorage', descLS); else delete globalThis.localStorage;
      if (descNav) Object.defineProperty(globalThis, 'navigator', descNav); else delete globalThis.navigator;
    }
  }
};
