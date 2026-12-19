// 画面の枠・練習タブ・読むタブのテスト：下タブ／主ボタンの4状態／3行メニュー／ガイド一覧＋詳細／既読。
// 実行: node test/run.js ui-shell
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

module.exports = {
  name: 'ui-shell（下タブ・練習タブ・読むタブ）',
  run: function (assert) {
    var descLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: memStorage(), configurable: true, writable: true });
    try {
      require(path.join(JS, 'util.js'));
      var PD = globalThis.PD;
      PD.cards = require(path.join(JS, 'cards.js'));
      PD.rangeData = require(path.join(JS, 'range-data.js'));
      PD.range = require(path.join(JS, 'range.js'));
      PD.memo = require(path.join(JS, 'memo.js'));
      PD.gen = require(path.join(JS, 'generator.js'));
      PD.gaps = require(path.join(JS, 'gaps.js'));
      PD.store = require(path.join(JS, 'store.js'));
      var E = PD.est = require(path.join(JS, 'est.js'));
      PD.ui = PD.ui || {};
      PD.ui.est = require(path.join(JS, 'ui', 'est.js'));
      PD.ui.memo = require(path.join(JS, 'ui', 'memo.js'));
      var guide = PD.ui.guide = require(path.join(JS, 'ui', 'guide.js'));
      var home = PD.ui.home = require(path.join(JS, 'ui', 'home.js'));
      PD.ui.map = require(path.join(JS, 'ui', 'map.js'));
      var app = PD.app = require(path.join(JS, 'app.js'));
      var ctx = app.ctx;
      PD.store.resetAll();
      app.reload();

      // ---- 下タブ：index.html に4つ・ナビの約束・ヘッダーにナビが無い ----
      var idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      var nav = idx.match(/<nav class="pd-tabs"[^>]*aria-label="画面"[^>]*>([\s\S]*?)<\/nav>/);
      assert.ok(nav, '<nav aria-label="画面"> の下タブ');
      var tabs = nav[1].match(/<button[^>]*data-tab="[a-z]+"[^>]*>[^<]+<\/button>/g) || [];
      assert.strictEqual(tabs.length, 4, 'タブは4つ');
      assert.deepStrictEqual(tabs.map(function (t) { return t.match(/data-go="(\w+)"/)[1]; }), ['home', 'map', 'guide', 'settings']);
      assert.deepStrictEqual(tabs.map(function (t) { return t.replace(/<[^>]+>/g, ''); }), ['練習', '弱点', '読む', '設定']);
      var header = idx.match(/<header[\s\S]*?<\/header>/)[0];
      assert.ok(!/data-go=/.test(header), 'ヘッダーにナビのボタンが無い');
      assert.ok(header.indexOf('pd-streak') >= 0 && header.indexOf('data-act="feedback"') >= 0, 'ヘッダーは連続日数と✎');

      // ---- 下タブの出し分け ----
      ['home', 'map', 'guide', 'settings'].forEach(function (v) {
        var ts = app.tabState(v);
        assert.strictEqual(ts.visible, true, v + ' では出る');
        assert.strictEqual(ts.current, v, v + ' が現在地');
      });
      ['drill', 'truth', 'speed'].forEach(function (v) {
        assert.strictEqual(app.tabState(v).visible, false, v + ' では出ない');
      });
      app.estOpen();
      assert.strictEqual(app.tabState('est').visible, true, '見積もりの開始前は出る');
      assert.strictEqual(app.tabState('est').current, 'home', '見積もりは練習タブの内');
      app.estStart('random');
      assert.strictEqual(ctx.est.phase, 'ask');
      assert.strictEqual(app.tabState('est').visible, false, '見積もりの出題中は出ない');
      ctx.est.phase = 'reveal';
      assert.strictEqual(app.tabState('est').visible, false);
      ctx.est.phase = 'done';
      assert.strictEqual(app.tabState('est').visible, false, '見積もりの終了画面は出ない');
      app.memoStart();
      assert.ok(ctx.memo.items.length > 0);
      assert.strictEqual(app.tabState('memo').visible, false, '暗記の出題中は出ない');
      ctx.memo.phase = 'done';
      assert.strictEqual(app.tabState('memo').visible, false, '暗記の終了画面は出ない');
      ctx.memo = null;
      app.go('home');

      // ---- CSS の約束 ----
      var css = fs.readFileSync(path.join(ROOT, 'css', 'app.css'), 'utf8');
      assert.ok(/\.pd-tab\s*\{[^}]*height:\s*56px/.test(css), 'タブの高さ 56px');
      assert.ok(!/\.pd-tab[^{]*\{[^}]*outline/.test(css), 'タブのフォーカス表示を消さない');
      assert.ok(/\.pd-tabs\s*\{[^}]*padding-bottom:\s*env\(safe-area-inset-bottom\)/.test(css), 'safe-area を足す');
      assert.ok(/\.pd-tab\[aria-current="page"\]\s*\{[^}]*border-top-color:\s*var\(--lamp\)[^}]*color:\s*var\(--ink\)/.test(css), '現在地は上辺の --lamp と --ink');
      assert.ok(/body\[data-tabs="on"\] \.pd-app\s*\{[^}]*padding-bottom:\s*calc\(56px/.test(css), '本文の下にタブ分の余白');
      ['ui-home.css', 'ui-guide.css'].forEach(function (f) {
        var c = fs.readFileSync(path.join(ROOT, 'css', f), 'utf8');
        assert.ok(c.indexOf('outline: none') < 0 && c.indexOf('outline: 0') < 0, f + ' はフォーカス表示を消さない');
      });
      var gcss = fs.readFileSync(path.join(ROOT, 'css', 'ui-guide.css'), 'utf8');
      assert.ok(/\.pd-guide-item\s*\{[^}]*min-height:\s*(4[4-9]|[5-9]\d)px/.test(gcss), '一覧の項目は 44px 以上');
      assert.ok(/\.pd-guide-body\s*\{[^}]*font-size:\s*16px[^}]*line-height:\s*1\.8/.test(gcss), '本文 16px・行間 1.8');

      // ---- 練習タブ：主ボタン4状態 ----
      var base = { memo: { due: 0, newAvail: 0, boardLeft: 0, finished: false }, est: { n: 0, max: 10 }, solved: { n: 0, max: 10, available: true }, drill: { committedToday: 0 } };
      function plan(over) {
        var p = JSON.parse(JSON.stringify(base));
        Object.keys(over || {}).forEach(function (k) { Object.assign(p[k], over[k]); });
        return p;
      }
      var p1 = home.primaryInfo(plan({ memo: { due: 10, newAvail: 4, boardLeft: 3 } }));
      assert.deepStrictEqual([p1.label, p1.note, p1.act], ['暗記を始める', '17 枚・約 2 分', 'memo']);
      var p1b = home.primaryInfo(plan({ memo: { due: 0, newAvail: 0, boardLeft: 1 } }));
      assert.strictEqual(p1b.note, '1 枚・約 1 分', '切り上げ');
      var p2 = home.primaryInfo(plan({ est: { n: 4 } }));
      assert.deepStrictEqual([p2.label, p2.note, p2.act], ['見積もり 10問', '約1分', 'est-quick']);
      var p2b = home.primaryInfo(plan({ memo: { due: 5, finished: true } }));
      assert.strictEqual(p2b.label, '見積もり 10問', '暗記が終了済みなら次へ');
      var p3a = home.primaryInfo(plan({ est: { n: 10 } }));
      assert.deepStrictEqual([p3a.label, p3a.note, p3a.act], ['フォールド判断 10問', '約2分', 'fold-quick'], '見積もりの次はフォールド判断');
      var p3n = home.primaryInfo(plan({ est: { n: 10 }, solved: { available: false } }));
      assert.deepStrictEqual([p3n.label, p3n.act], ['じっくり1問', 'today'], '解いたデータが無い端末では、フォールド判断の段を飛ばす');
      var p3 = home.primaryInfo(plan({ est: { n: 10 }, solved: { n: 10 } }));
      assert.deepStrictEqual([p3.label, p3.note, p3.act], ['じっくり1問', '前提票・約5分', 'today']);
      var p4 = home.primaryInfo(plan({ est: { n: 12 }, solved: { n: 10 }, drill: { committedToday: 1 } }));
      assert.deepStrictEqual([p4.label, p4.note, p4.act], ['もう10問（見積もり）', '今日の分は終わりました', 'est-quick']);

      // 実際の画面：1つの主ボタンと3行メニュー、外したものが無い
      var h = home.html(ctx);
      assert.strictEqual((h.match(/class="[^"]*pd-home-start"/g) || []).length, 1, '主ボタンは1つ');
      assert.strictEqual((h.match(/class="[^"]*pd-home-menu-row(?: [^"]*)?"/g) || []).length, 3, '解いたデータが無い端末のメニューは3行（暗記・見積もり・じっくり）');
      assert.ok(h.indexOf('フォールド判断') < 0 && h.indexOf('data-act="fold"') < 0, 'データが無ければフォールド判断の行は出ない');
      // 解いたデータがある端末：5行・順番は 暗記 → 見積もり → フォールド判断 → ベット判断 → じっくり
      PD.solved = require(path.join(ROOT, 'js', 'solved.js'));
      PD.solved.setData('bb_call_btn', JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', 'bb_call_btn.json'), 'utf8')));
      var h4 = home.html(ctx);
      delete PD.solved;
      assert.strictEqual((h4.match(/class="[^"]*pd-home-menu-row(?: [^"]*)?"/g) || []).length, 5, 'メニューは5行（暗記・見積もり・フォールド判断・ベット判断・じっくり）');
      assert.ok(h4.indexOf('data-act="bet"') >= 0 && h4.indexOf('打つ側の席で、ベットかチェックかを答える') >= 0, 'ベット判断の行');
      assert.ok(h4.indexOf('data-act="fold"') >= 0, 'フォールド判断の行');
      assert.ok(h4.indexOf('>見積もり<') < h4.indexOf('>フォールド判断<') && h4.indexOf('>フォールド判断<') < h4.indexOf('>ベット判断<') && h4.indexOf('>ベット判断<') < h4.indexOf('>じっくり<'), '行の順番');
      assert.ok(h.indexOf('暗記を始める') >= 0, '初回は暗記から');
      assert.ok(h.indexOf('タップで答える・1問3秒') >= 0 && h.indexOf('ランダムなボードで内訳を当てる・1問5秒') >= 0 && h.indexOf('前提票を1問、欄を順に埋める・約5分') >= 0);
      ['Phase B', 'ロック', '速度モード', '実戦', '今日の順番', 'own.html', 'はじめに', '今日のボード'].forEach(function (w) {
        assert.ok(h.indexOf(w) < 0, 'ホームに「' + w + '」が無い');
      });
      assert.ok(h.indexOf('data-go="map"') >= 0 && h.indexOf('まだ記録がありません') >= 0, '弱点マップの入口（空の説明つき）');
      assert.ok(h.indexOf('data-go="guide"') < 0, 'ガイドへの行は無い（読むタブにある）');
      // 見積もりを10問ぶん記録すると、見積もり行が ✓ になり、主ボタンが次へ進む
      var it = { sit: 'bb_call_btn', type: 'A', cat: 'draw', bcls: 'mid' };
      var rec = E.loadRec();
      for (var i = 0; i < 10; i++) rec = E.recordAnswer(rec, it, { ok: true }, 1000);
      E.saveRec(rec);
      assert.strictEqual(app.todayPlan().est.n, 10, '今日の見積もり回答数');
      // estQuick は記録がある時は前回の選択、無い時はおまかせで始める
      E.clearRec();
      app.estQuick();
      assert.strictEqual(ctx.est.phase, 'ask');
      assert.strictEqual(ctx.est.sel, E.RANDOM_SEL, '記録が無ければおまかせ');
      var r2 = E.recordAnswer(E.emptyRec(), it, { ok: true }, 1000);
      r2.sel = 'bb_3bet_btn';
      E.saveRec(r2);
      app.estQuick();
      assert.strictEqual(ctx.est.sel, 'bb_3bet_btn', '前回の選択で始める');
      assert.strictEqual(ctx.est.phase, 'ask', '開始画面を飛ばす');
      E.clearRec();
      app.go('home');

      // ---- 読むタブ：一覧 ----
      var arts = guide.ARTICLES;
      var cols = arts.filter(function (a) { return a.group === 'column'; });
      var how = arts.filter(function (a) { return a.group === 'howto'; });
      assert.strictEqual(how.length, 9);
      assert.strictEqual(cols.length, 12);
      assert.deepStrictEqual(cols.slice(0, 5).map(function (a) { return a.isNew; }), [true, true, true, true, true], '新しい5本が上');
      assert.ok(cols.slice(5).every(function (a) { return !a.isNew; }));
      cols.forEach(function (a) { assert.ok(a.title.indexOf('コラム') !== 0, '接頭辞なし：' + a.title); assert.ok(a.summary.length > 0); });
      var gl = guide.html({ guideOpen: null });
      assert.strictEqual((gl.match(/data-act="guide-open"/g) || []).length, 21, '一覧は21項目');
      assert.strictEqual((gl.match(/class="pd-guide-new"/g) || []).length, 5, '新着の印は5つ');
      assert.strictEqual((gl.match(/class="pd-guide-dot"/g) || []).length, 21, '全部未読');
      assert.ok(gl.indexOf('>使い方<') >= 0 && gl.indexOf('>コラム<') >= 0 && gl.indexOf('使い方') < gl.indexOf('コラム'));
      assert.ok(gl.indexOf('考える順番は3段') < gl.indexOf('アンカーの話'), '新しい5本が既存より上');
      assert.ok(gl.indexOf('コラム：') < 0, '「コラム：」の接頭辞が無い');

      // ---- 詳細は1本だけ・既読の記録 ----
      assert.strictEqual(localStorage.getItem('pd_read_v1'), null);
      app.guideOpen('c-fund');
      assert.strictEqual(ctx.view, 'guide');
      assert.strictEqual(ctx.guideOpen, 'c-fund');
      var gd = guide.html(ctx);
      assert.strictEqual((gd.match(/<article/g) || []).length, 1, '詳細は1本だけ');
      assert.ok(gd.indexOf('<h1 class="pd-guide-title">降りる原資は、ボードのつながりで決まる</h1>') >= 0, '開いた記事の本文');
      assert.ok(gd.indexOf('ペア以上はだいたい 40%') >= 0 && gd.indexOf('ブラフの割合はサイズで決まる') < 0, '他の記事の本文は出ない');
      assert.ok(gd.indexOf('data-act="guide-back"') >= 0 && gd.indexOf('← 一覧') >= 0, '上に「← 一覧」');
      assert.ok(gd.indexOf('← 前へ') >= 0 && gd.indexOf('次へ →') >= 0, '下に前へ／次へ');
      assert.ok(gd.indexOf('data-id="c-three"') >= 0 && gd.indexOf('data-id="c-shape"') >= 0, '前後は一覧の並び');
      assert.ok(gd.indexOf('<strong>K72 で約 62、T72 で約 54、T86 で約 30、987 の2トーンで約 12</strong>') >= 0, '太字は strong');
      var rd = JSON.parse(localStorage.getItem('pd_read_v1'));
      assert.ok(rd.read['c-fund'] && Object.keys(rd.read).length === 1, '開いた記事が既読');
      var gl2 = guide.html({ guideOpen: null });
      assert.strictEqual((gl2.match(/class="pd-guide-dot"/g) || []).length, 20, '既読の点は消える');
      app.go('guide');
      assert.strictEqual(ctx.guideOpen, null, 'go("guide") は一覧に戻る');
      app.guideOpen('nope');
      assert.strictEqual(ctx.guideOpen, null, '不正な id は一覧');
      // バックアップに含まれ、リセットで消える
      var json = JSON.parse(PD.store.exportJSON());
      assert.ok(json.read && json.read.read['c-fund'], 'エクスポートに read');
      PD.store.resetAll();
      assert.strictEqual(Object.keys(guide.loadRead().read).length, 0, 'resetAll で既読も消える');
      PD.store.importJSON(JSON.stringify(json));
      assert.ok(guide.loadRead().read['c-fund'], 'インポートで既読が戻る');

      // 初回起動：使い方の最初の項目を開く形（guideFirst の間は始める導線が出る）
      ctx.guideFirst = true;
      app.guideOpen(guide.firstId());
      assert.strictEqual(ctx.guideOpen, 'order');
      assert.ok(guide.html(ctx).indexOf('data-act="guide-memo"') >= 0 && guide.html(ctx).indexOf('data-act="guide-drill"') >= 0);
      app.go('home');
      assert.strictEqual(ctx.guideFirst, false, '離れたら初回扱いを終える');
      assert.ok(ctx.state.settings.guideSeenAt, 'guideSeenAt が付く');
      assert.ok(guide.html({ guideOpen: 'order' }).indexOf('data-act="guide-memo"') < 0, '通常は導線なし');

      // 用語：新しい5本に「盤」「乾いた」「濡れた」を使わない
      cols.slice(0, 5).forEach(function (a) {
        var b = a.body() + a.title + a.summary;
        ['盤', '乾いた', '濡れた'].forEach(function (w) { assert.ok(b.indexOf(w) < 0, a.id + ' に「' + w + '」'); });
      });

      // 設定の一番下に own.html
      var set = (PD.ui.settings || (PD.ui.settings = require(path.join(JS, 'ui', 'settings.js')))).html(ctx);
      assert.ok(set.lastIndexOf('../own.html') > set.lastIndexOf('data-card='), '設定の一番下に own.html');
    } finally {
      if (descLS) Object.defineProperty(globalThis, 'localStorage', descLS); else delete globalThis.localStorage;
    }
  }
};
