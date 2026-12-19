// フォールド判断の画面（PD.ui.est の解いたボード部分）と app の進行、ホームの導線、読み込み・版・使い方の記事。
// 実行: node test/run.js ui-solved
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

module.exports = {
  name: 'ui-solved（フォールド判断の画面と進行）',
  run: function (assert) {
    var descLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: memStorage(), configurable: true, writable: true });
    var realSet = globalThis.setTimeout;
    var realClear = globalThis.clearTimeout;
    var timers = {};
    var seq = 0;
    globalThis.setTimeout = function (fn, ms) { seq++; timers[seq] = { fn: fn, ms: ms }; return seq; };
    globalThis.clearTimeout = function (id) { delete timers[id]; };
    var PD;
    function cleanup() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
      if (PD && PD.solved) { PD.solved.setFetch(null); delete PD.solved; }
      if (descLS) Object.defineProperty(globalThis, 'localStorage', descLS); else delete globalThis.localStorage;
    }
    var result;
    try {
      require(path.join(JS, 'util.js'));
      PD = globalThis.PD;
      PD.cards = require(path.join(JS, 'cards.js'));
      PD.rangeData = require(path.join(JS, 'range-data.js'));
      PD.range = require(path.join(JS, 'range.js'));
      PD.memo = require(path.join(JS, 'memo.js'));
      PD.gen = require(path.join(JS, 'generator.js'));
      PD.store = require(path.join(JS, 'store.js'));
      var E = PD.est = require(path.join(JS, 'est.js'));
      var S = PD.solved = require(path.join(JS, 'solved.js'));
      PD.ui = PD.ui || {};
      var ui = PD.ui.est = require(path.join(JS, 'ui', 'est.js'));
      var home = PD.ui.home = require(path.join(JS, 'ui', 'home.js'));
      var app = PD.app = require(path.join(JS, 'app.js'));
      var ctx = app.ctx;
      app.reload();
      E.clearRec();
      var SIT = 'bb_call_btn';
      var real = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', 'bb_call_btn.json'), 'utf8'));
      // 実データは何枚・何分割でもよい：総数は索引（＝各分割の合計）。旧形式のファイルは先頭の分割のコピー
      // 3ベットポットは暗号化した側に移したので、作り物の6枚（test/solved-fixture.js）を索引に足して確かめる
      var FXD = require('./solved-fixture');
      var realIdx = FXD.readData(ROOT, 'index.json');
      var nBoards = realIdx.sits[SIT].chunks.reduce(function (a, c) { return a + c.boards; }, 0);
      assert.strictEqual(realIdx.sits[SIT].boards, nBoards, '索引の総数＝各分割の合計');
      var NO_DATA = '解いたデータを読み込めませんでした。通信できる場所で開き直してください。';

      // ---- データが無いとき ----
      S.setData(SIT, null);
      S.setData('btn_call_3bet', null);
      app.estOpen('rank');
      var hn = ui.html(ctx);
      assert.ok(hn.indexOf(NO_DATA) >= 0, '読み込めなかった旨');
      assert.ok(/data-act="start"[^>]*disabled/.test(hn), '始めるを押せない');
      assert.ok(hn.indexOf('data-act="mode"') >= 0, '切り替えは残る（内訳に戻れる）');
      app.estStart(SIT, null, 'rank');
      assert.strictEqual(ctx.est.phase, 'setup', 'データが無ければ始まらない');
      assert.strictEqual(app.todayPlan().solved.available, false);
      app.estOpen();
      assert.strictEqual(ctx.est.mode, 'count', '前回が判断でもデータが無ければ内訳から');
      var hhn = home.html(ctx);
      assert.ok(hhn.indexOf('フォールド判断') < 0 && hhn.indexOf('data-act="fold"') < 0, 'ホームに行を出さない');
      assert.ok(hhn.indexOf('ベット判断') < 0 && hhn.indexOf('data-act="bet"') < 0, 'ベット判断の行も出さない');
      assert.strictEqual((hhn.match(/class="[^"]*pd-home-menu-row(?: [^"]*)?"/g) || []).length, 3);
      assert.strictEqual(app.todayPlan().bet.available, false);
      app.estOpen('bet');
      var hbn = ui.html(ctx);
      assert.ok(hbn.indexOf(NO_DATA) >= 0 && /data-act="start"[^>]*disabled/.test(hbn), 'ベット判断もデータが無ければ始められない');
      app.estStart(SIT, null, 'bet');
      assert.strictEqual(ctx.est.phase, 'setup');
      assert.ok(home.primaryInfo(app.todayPlan()).kind !== 'fold');

      // ---- 読み込み（差し替えた fetch）→ ホームを描き直す ----
      S.setFetch(function (url) {
        var fname = String(url).replace(/\?.*$/, '').replace(/^.*\//, '');
        var body = FXD.readData(ROOT, fname);
        return Promise.resolve({ ok: true, json: function () { return Promise.resolve(body); } });
      });
      app.go('home');
      var p = app.loadSolved();
      assert.ok(p && typeof p.then === 'function');
      result = p.then(function (ok) {
        S.setFetch(null);
        assert.strictEqual(ok, true);
        assert.strictEqual(S.has(SIT), true);
        assert.strictEqual(ctx.view, 'home');
        assert.strictEqual(app.todayPlan().solved.available, true);
        assert.strictEqual(app.todayPlan().solved.max, 10);

        // ---- 入口：開始画面の切り替え ----
        E.clearRec();
        app.estOpen('count');
        var hc = ui.html(ctx);
        assert.strictEqual((hc.match(/data-act="mode"/g) || []).length, 3, '切り替えは3つ');
        assert.ok(hc.indexOf('>内訳<') >= 0 && hc.indexOf('>フォールド判断<') >= 0 && hc.indexOf('>ベット判断<') >= 0);
        assert.ok(/data-v="bet"[^>]*aria-pressed="false"/.test(hc));
        assert.ok(/data-v="count"[^>]*aria-pressed="true"/.test(hc) && /data-v="rank"[^>]*aria-pressed="false"/.test(hc));
        assert.strictEqual((hc.match(/data-act="sel"/g) || []).length, 9, '内訳を当てる：全部＋おまかせ');
        assert.ok(hc.indexOf('線当て') < 0 && hc.indexOf('ボードごとに、自レンジの内訳を1つ当てます（10問）。') >= 0, '線当ての説明は無い');
        app.estMode('rank');
        assert.strictEqual(ctx.est.mode, 'rank');
        assert.strictEqual(E.loadRec().mode, 'rank', '選んだ方を覚える');
        var hs = ui.html(ctx);
        assert.ok(/data-v="rank"[^>]*aria-pressed="true"/.test(hs));
        assert.strictEqual((hs.match(/data-act="sel"/g) || []).length, 3, '解いたデータのある2場面＋おまかせ');
        assert.ok(hs.indexOf('BB コール vs BTN') >= 0 && hs.indexOf('BTN コール vs BB 3ベット') >= 0 && hs.indexOf('打つ側') < 0 && hs.indexOf('おまかせ（毎問ランダム）') >= 0);
        assert.ok(hs.indexOf('BB コール vs BTN') < hs.indexOf('BTN コール vs BB 3ベット') && hs.indexOf('受ける側') >= 0, '3ベットポットは BB コール系の後ろ');
        assert.ok(/data-v="bb_call_btn"[^>]*aria-pressed="true"/.test(hs), '記録が無ければ最初の場面');
        assert.ok(hs.indexOf('ソルバーで実際に解いたボードから出します。相手のベットに、このハンドでフォールドするか、コールするか、レイズするかを答えます。フォールドする量を当てる問題も混ざります（10問）。') >= 0, '説明文');
        assert.ok(hs.indexOf('解いたボード：<span class="pd-mono">' + nBoards + '</span> 枚（読み込み済み <span class="pd-mono">' + S.meta(SIT).loaded + '</span> 枚）') >= 0, '枚数（総数と読み込み済み）');
        assert.ok(S.meta(SIT).loaded >= 1 && S.meta(SIT).loaded <= nBoards, '読み込み済みは1以上・総数以下');
        assert.ok(hs.indexOf(real.note.replace(/&/g, '&amp;')) >= 0, 'データの note（前提）');
        // 場面を選ぶ：記録に残る。おまかせは合計の枚数と1行の前提
        app.estSelect('btn_call_3bet');
        assert.strictEqual(E.loadRec().rsel, 'btn_call_3bet', '選んだ場面を覚える');
        var h3 = ui.html(ctx);
        assert.ok(/data-v="btn_call_3bet"[^>]*aria-pressed="true"/.test(h3) && h3.indexOf('解いたボード：<span class="pd-mono">' + S.meta('btn_call_3bet').count + '</span> 枚') >= 0, '3ベットポットの枚数');
        assert.ok(h3.indexOf('3ベット 13bb') >= 0, '3ベットポットの前提');
        app.estSelect(E.RANDOM_SEL);
        assert.strictEqual(E.loadRec().rsel, E.RANDOM_SEL);
        var hr0 = ui.html(ctx);
        assert.ok(hr0.indexOf('解いたボード：<span class="pd-mono">' + (nBoards + S.meta('btn_call_3bet').count) + '</span> 枚') >= 0, 'おまかせは合計の枚数');
        assert.ok(hr0.indexOf('場面ごとの前提は、出題のときに表示します。') >= 0 && hr0.indexOf('BTN 2.5bb オープン vs BB コール') < 0, 'おまかせの前提は1行');
        app.estSelect('nosuch');
        assert.strictEqual(E.loadRec().rsel, E.RANDOM_SEL, '使えない選択は無視');
        // 記録の選択が使えない場面なら、使える最初の場面に寄せる
        var recx = E.loadRec(); recx.rsel = 'hj_open'; E.saveRec(recx);
        app.estOpen('rank');
        assert.strictEqual(ctx.est.sel, 'bb_call_btn', '使えない記録は最初の場面へ');
        recx = E.loadRec(); recx.rsel = undefined; E.saveRec(recx);
        app.estOpen('rank');
        assert.ok(/data-act="start"/.test(hs) && !/data-act="start"[^>]*disabled/.test(hs), '始められる');
        app.estSelect('btn_open');
        assert.notStrictEqual(E.loadRec().sel, 'btn_open', '判断の画面では選択を変えない');
        app.estOpen();
        assert.strictEqual(ctx.est.mode, 'rank', '開き直すと前回の方');
        app.estOpen('count');
        assert.strictEqual(E.loadRec().mode, 'count');

        // ---- 出題 ----
        app.estOpen('rank');
        var origRandom = Math.random;
        Math.random = mulberry(4242);
        try { app.estStart(SIT); } finally { Math.random = origRandom; }
        var m = ctx.est;
        assert.strictEqual(m.phase, 'ask');
        assert.strictEqual(m.mode, 'rank');
        assert.strictEqual(m.items.length, 10);
        assert.strictEqual(m.items.map(function (x) { return x.type; }).join(''), 'DDNDDPDDND');
        // D の出題
        var itD = m.items[0];
        var hD = ui.html(ctx);
        assert.ok(/data-phase="ask"/.test(hD) && hD.indexOf('わからない') >= 0 && hD.indexOf('aria-label="1/10"') >= 0, '上＝進捗、下＝わからない');
        assert.ok(hD.indexOf('data-go="home"') >= 0, '×');
        assert.ok(hD.indexOf('aria-label="BB が BTN のオープンにコール"') >= 0 && hD.indexOf('class="pd-table"') >= 0, 'シチュエーションの文は、テーブルのラベルに入る');
        assert.ok(hD.indexOf('class="pd-hand"') >= 0 && hD.indexOf('pd-est-herorow') < 0 && hD.indexOf('自分のハンド') < 0, '自分のハンドはテーブルの下（札に「自分」と出る）');
        // 前提・席・アクション
        assert.ok(hD.indexOf('class="pd-prem"') >= 0 && hD.indexOf('>BTN 2.5bb オープン<') >= 0 && hD.indexOf('>100bb・NL50<') >= 0, '前提の行');
        assert.ok(/pd-seat pd-seat-me">(?:(?!<\/span>).)*<b>BB<\/b>/.test(hD), '自分の席＝BB');
        assert.ok(/pd-seat pd-seat-op">(?:(?!<\/span>\s*<).)*<b>BTN<\/b>/.test(hD), '相手の席＝BTN');
        assert.ok(hD.indexOf('<p class="pd-table-act"><span class="pd-table-chip"></span>BTN が <b>' + itD.size + '%</b> ベット</p>') >= 0, '相手のアクション');
        assert.ok(hD.indexOf('pd-nodeal') < 0 && hD.indexOf('pd-est-res') < 0 && hD.indexOf('pd-hand-small') < 0, '答える前');
        assert.ok(hD.indexOf('pd-keycap') >= 0, '選択肢はキー');
        assert.strictEqual((hD.match(/pd-drill-cardface"/g) || []).length, 5, 'ボード3枚＋ハンド2枚');
        assert.ok(hD.indexOf('相手が ' + itD.size + '% ベット。このハンドは？') >= 0, 'D の問い');
        // データに a（コール／レイズの区別）が無ければ2択、あれば3択（再生成の前後どちらでも通す）
        var nOpts = itD.opts.length;
        assert.ok(nOpts === 2 || nOpts === 3);
        assert.strictEqual((hD.match(/data-act="opt"/g) || []).length, nOpts);
        if (nOpts === 2) assert.ok(hD.indexOf('>フォールド<') >= 0 && hD.indexOf('>続ける<') >= 0 && /data-opts="duo"/.test(hD), '横に2つ');
        else assert.ok(hD.indexOf('>フォールド<') >= 0 && hD.indexOf('>コール<') >= 0 && hD.indexOf('>レイズ<') >= 0 && /data-opts="trio"/.test(hD), '横に3つ');
        // 表示は入れ替え後のカード（元のボードとスートが違うことがある）。コンボ・ハンド名・コード類は画面に出ない
        ['pairPlus', 'kHigh', 'aHigh', 'rest', 'コンボ'].forEach(function (w) { assert.ok(hD.indexOf(w) < 0, '内部の言葉を出さない：' + w); });
        assert.ok(hD.indexOf('pd-hm-grid') < 0 && hD.indexOf('<table') < 0, '答える前は表を出さない');
        var firstCardFaces = hD.match(/aria-label="[^"]*(スペード|ハート|ダイヤ|クラブ)"/g) || [];
        assert.strictEqual(firstCardFaces.length, 5);
        // 正解 → reveal
        app.estPick(itD.answer);
        assert.strictEqual(m.phase, 'reveal');
        assert.strictEqual(m.result.ok, true);
        var hDR = ui.html(ctx);
        assert.ok(hDR.indexOf('pd-nodeal') >= 0 && hDR.indexOf('pd-est-res') >= 0 && hDR.indexOf('pd-hand-small') >= 0, '答えた後は配り直さない・結果の枠');
        assert.ok(/class="pd-est-verdict pd-stamp" data-ok="1"/.test(hDR), '正解のスタンプ');
        assert.strictEqual((hDR.match(/pd-drill-cardface"/g) || []).length, 5, '答えた後もカードは5枚');
        assert.ok(hDR.indexOf('○ 正解') >= 0 && hDR.indexOf('data-state="correct"') >= 0);
        assert.ok(hDR.indexOf('解：' + itD.hero.hand + ' は、ほぼ毎回' + ({ fold: 'フォールドします。', call: 'コールします。', raise: 'レイズします。', keep: '続けます。' }[itD.answer])) >= 0, '1行の解');
        // 区分ごとの表
        var rows = S.catRows(SIT, itD.board, itD.size);
        assert.ok(rows.length >= 3);
        assert.strictEqual((hDR.match(/<tr data-cat=/g) || []).length, rows.length, '行＝区分（レンジ比が0の区分は出さない）');
        assert.ok(hDR.indexOf('レンジに占める割合') >= 0 && hDR.indexOf('フォールドする割合') >= 0);
        assert.ok(hDR.indexOf('pd-est-foldtrack') >= 0, '横棒');
        var orderPos = rows.map(function (r) { return hDR.indexOf('data-cat="' + r.cat + '"'); });
        assert.ok(orderPos.every(function (x, i) { return x > 0 && (i === 0 || x > orderPos[i - 1]); }), '弱い方から');
        assert.ok(/data-cat="[A-Za-z]+" data-asked="1"/.test(hDR), '自分のハンドの区分に印');
        ['残り（Q以下）', 'Kハイ', 'Aハイ', 'ドロー', 'ペア以上'].some(function (w) { return hDR.indexOf('>' + w + '<') >= 0; });
        // レンジ表
        assert.strictEqual((hDR.match(/class="pd-hm-cell"/g) || []).length, 169, '169セル');
        assert.strictEqual((hDR.match(/data-target="1"/g) || []).length, 1, '太枠は1つ（D だけ）');
        assert.ok(hDR.indexOf('data-kind="fold"') >= 0 && hDR.indexOf('data-kind="keep"') >= 0);
        ['>フォールド<', '>コールかレイズ<', '>混ざる<', '自分のハンド（太枠）'].forEach(function (w) { assert.ok(hDR.indexOf(w) >= 0, '凡例：' + w); });
        assert.ok(hDR.indexOf('出どころ：ソルバーで解いた解（シングルレイズドポット・' + nBoards + ' 枚のうちの1枚）。混ざるハンドは出題していません。') >= 0, '出どころ');
        assert.ok(hDR.indexOf('GTO Wizard と3枚のボードで照合済みです（ハンドの種類ごとに比べて、はっきりした種類の向きは、すべて一致）。') >= 0, '出どころ：フォールド判断の照合枚数');
        assert.ok(hDR.indexOf('pd-est-premise') >= 0 && hDR.indexOf(real.note.replace(/&/g, '&amp;')) >= 0, '出どころの下に前提');
        assert.ok(hD.indexOf('シングルレイズドポット') >= 0, 'ポットの名前');
        assert.ok(hDR.indexOf('data-act="next"') >= 0);
        assert.strictEqual(Object.keys(timers).length, 0, '正解でも自動で送らない');
        var recK = Object.keys(E.loadRec().stats);
        assert.strictEqual(recK.length, 1);
        assert.strictEqual(recK[0], [SIT, 'D', itD.cat, itD.bcls].join('|'), '記録キー');
        assert.strictEqual(E.rankDailyN(E.loadRec()), 1);
        assert.strictEqual(E.dailyN(E.loadRec()), 0);
        app.estNext();
        // D・不正解
        var itD2 = m.items[1];
        var wrong = itD2.opts.filter(function (o) { return o !== itD2.answer; })[0];
        app.estPick(wrong);
        assert.strictEqual(m.result.ok, false);
        var hW = ui.html(ctx);
        assert.ok(hW.indexOf('× 不正解') >= 0 && hW.indexOf('data-state="wrong"') >= 0 && hW.indexOf('data-state="correct"') >= 0);
        assert.strictEqual(Object.keys(timers).length, 0);
        app.estNext();
        // N
        var itN = m.items[2];
        var hN = ui.html(ctx);
        assert.strictEqual(m.idx, 2);
        assert.ok(hN.indexOf('このボードで、BB は ' + itN.size + '% ベットに全体の何%をフォールドする？') >= 0, 'N の問い');
        assert.strictEqual((hN.match(/data-act="opt"/g) || []).length, 4);
        assert.ok(/data-opts="num"/.test(hN) && hN.indexOf('自分のハンド') < 0, '数値4択・ハンドは出さない');
        app.estPick(itN.answer);
        var tot = S.totals(SIT, itN.board, itN.size);
        var hNR = ui.html(ctx);
        assert.ok(hNR.indexOf('解：BB は全体の ' + tot.fold + '% をフォールドします（コール ' + tot.call + '%、レイズ ' + tot.raise + '%）。') >= 0, 'N の解');
        assert.strictEqual((hNR.match(/data-target="1"/g) || []).length, 0, 'N に太枠は無い');
        assert.ok(hNR.indexOf('自分のハンド（太枠）') < 0);
        assert.strictEqual((hNR.match(/class="pd-hm-cell"/g) || []).length, 169);
        app.estNext();
        app.estPick(null);   // 4問目（D）：わからない
        assert.strictEqual(m.result.unknown, true);
        assert.ok(ui.html(ctx).indexOf('わからない</p>') >= 0 && ui.html(ctx).indexOf('解：') >= 0, 'わからないでも答えを見せる');
        app.estNext();
        app.estNext && void 0;
        // P（6問目）まで進める
        app.estPick(m.items[4].answer); app.estNext();
        var itP = m.items[5];
        var hP = ui.html(ctx);
        assert.strictEqual(itP.type, 'P');
        assert.ok(hP.indexOf(S.CAT_LABEL[itP.cat] + 'のうち、フォールドするのは何割？') >= 0, 'P の問い');
        assert.strictEqual((hP.match(/data-act="opt"/g) || []).length, 4, '4つの帯');
        ['0〜25%', '25〜50%', '50〜75%', '75〜100%'].forEach(function (t) { assert.ok(hP.indexOf(t) >= 0, t); });
        assert.ok(/data-opts="num"/.test(hP));
        app.estPick(itP.answer);
        var hPR = ui.html(ctx);
        var shown = String(Math.round(itP.value * 10) / 10);
        assert.ok(hPR.indexOf('解：' + S.CAT_LABEL[itP.cat] + 'の ' + shown + '% をフォールドします。') >= 0, 'P の解');
        assert.ok(/data-cat="[A-Za-z]+" data-asked="1"/.test(hPR), '聞かれた区分に印');
        app.estNext();
        // 残りを答えて終了画面
        while (m.phase !== 'done') {
          if (m.phase === 'ask') app.estPick(m.items[m.idx].answer); else app.estNext();
        }
        var hDone = ui.html(ctx);
        assert.ok(/data-phase="done"/.test(hDone) && hDone.indexOf('10問 終了') >= 0, '終了画面');
        assert.ok(/正解 <span[^>]*>8<\/span>\/10/.test(hDone), '正解 8/10（不正解1・わからない1）');
        assert.ok(/判断<\/span><span class="pd-mono">\d+\/7</.test(hDone) && /量<\/span><span class="pd-mono">\d+\/3</.test(hDone), '判断 x/7・量 x/3');
        assert.ok(hDone.indexOf('data-act="again"') >= 0 && hDone.indexOf('>もう10問<') >= 0 && hDone.indexOf('data-go="home">ホーム<') >= 0);
        assert.ok(hDone.indexOf('again-weak') < 0, '区分の絞り込みは無い');
        // もう10問：判断のまま
        app.estStart(m.sel, m.filter, m.mode);
        assert.strictEqual(ctx.est.mode, 'rank');
        assert.strictEqual(ctx.est.items[0].type, 'D');
        // 見積もりの地図・要約・おまかせには混ざらない
        assert.strictEqual(E.mapData(E.loadRec()).total, 0);
        assert.ok(E.catSummary(E.loadRec()).every(function (c) { return c.n === 0; }));
        assert.strictEqual(S.summary(E.loadRec()).n, 10);
        // 見積もり側へ戻ると内訳当て10問
        app.estOpen('count');
        app.estStart('bb_call_btn');
        assert.strictEqual(ctx.est.mode, 'count');
        assert.ok(ctx.est.items.length === 10 && ctx.est.items.every(function (x) { return x.type === 'A'; }));
        assert.strictEqual(E.loadRec().mode, 'count');
        // 絞り込み（地図から）は内訳当て
        app.estOpen('rank');
        app.estStart('random', { cat: 'draw' });
        assert.strictEqual(ctx.est.mode, 'count');

        // ---- ベット判断（打つ側） ----
        E.clearRec();
        app.estOpen('bet');
        assert.strictEqual(ctx.est.mode, 'bet');
        var hb = ui.html(ctx);
        assert.ok(/data-v="bet"[^>]*aria-pressed="true"/.test(hb) && /data-v="rank"[^>]*aria-pressed="false"/.test(hb), '押してある状態が分かる');
        assert.strictEqual((hb.match(/data-act="sel"/g) || []).length, 2, '打つ席の場面1つ＋おまかせ（3ベットポットは出さない）');
        assert.ok(hb.indexOf('BB 3ベット vs BTN') < 0 && !/data-v="btn_call_3bet"/.test(hb) && hb.indexOf('おまかせ（毎問ランダム）') >= 0);
        assert.ok(hb.indexOf('BTN オープン') >= 0, '打つ側の名前');
        assert.ok(hb.indexOf('ソルバーで実際に解いたボードから出します。打つ側の席で、ベットするかチェックするかを答えます。相手が何をフォールドするかを見る問題も混ざります（10問）。') >= 0, '説明文');
        assert.ok(hb.indexOf('解いたボード：<span class="pd-mono">' + nBoards + '</span> 枚（読み込み済み') >= 0);
        assert.ok(hb.indexOf(real.note.replace(/&/g, '&amp;')) >= 0, 'note');
        assert.ok(!/data-act="start"[^>]*disabled/.test(hb));
        assert.strictEqual(E.loadRec().mode, 'bet', '選んだ方を覚える');
        app.estOpen();
        assert.strictEqual(ctx.est.mode, 'bet', '開き直すと前回の方');
        Math.random = mulberry(777);
        try { app.estStart(SIT); } finally { Math.random = origRandom; }
        var bm = ctx.est;
        assert.strictEqual(bm.mode, 'bet');
        assert.strictEqual(bm.items.map(function (x) { return x.type; }).join(''), 'JJHJJHJJHJ');
        var bcnt = 0;
        function bhtml() { return ui.html(ctx); }
        var seenTypes = {};
        var sawBl = false;
        while (bm.phase !== 'done') {
          var bi = bm.items[bm.idx];
          var ha = bhtml();
          seenTypes[bi.type] = true;
          assert.ok(ha.indexOf('BTN がオープン（BB がコール）') >= 0, 'チップは打つ側');
          ['pairPlus', 'kHigh', 'aHigh', 'コンボ'].forEach(function (w) { assert.ok(ha.indexOf(w) < 0, '内部の言葉を出さない：' + w); });
          if (bi.type === 'J') {
            assert.ok(ha.indexOf('BB がチェック。このハンドは？') >= 0 && ha.indexOf('>ベット<') >= 0 && ha.indexOf('>チェック<') >= 0 && /data-opts="duo"/.test(ha));
            assert.ok(ha.indexOf('class="pd-hand"') >= 0 && (ha.match(/pd-drill-cardface"/g) || []).length === 5);
            assert.ok(/pd-seat pd-seat-me">(?:(?!<\/span>).)*<b>BTN<\/b>/.test(ha) && /pd-seat pd-seat-op">(?:(?!<\/span>\s*<).)*<b>BB<\/b>/.test(ha), '自分＝BTN・相手＝BB');
            assert.ok(ha.indexOf('<p class="pd-table-act">BB がチェック</p>') >= 0 && ha.indexOf('pd-table-chip') < 0, 'BB がチェック');
            assert.ok(ha.indexOf('class="pd-prem"') >= 0 && ha.indexOf('>100bb・NL50<') >= 0);
          } else if (bi.type === 'Q') {
            assert.ok(ha.indexOf('このボードで、BTN は全体の何%をチェックする？') >= 0 && (ha.match(/data-act="opt"/g) || []).length === 4 && ha.indexOf('pd-hand') < 0);
          } else if (bi.type === 'R') {
            assert.ok(ha.indexOf('のうち、ベットするのは何割？') >= 0 && ha.indexOf('75〜100%') >= 0);
          } else {
            assert.ok(ha.indexOf('このハンドで 33% を打つ。相手がフォールドするハンドのうち、いま自分に勝っているのは何割？') >= 0 && ha.indexOf('class="pd-hand"') >= 0 && ha.indexOf('0〜25%') >= 0);
          }
          assert.ok(ha.indexOf('<table') < 0 && ha.indexOf('pd-hm-grid') < 0, '答える前は表を出さない');
          // 最初の J は正解、2問目は不正解、3問目の Q はわからない、他は正解
          var pick = bi.answer;
          if (bm.idx === 1) pick = bi.answer === 'bet' ? 'check' : 'bet';
          if (bm.idx === 2) pick = null;
          app.estPick(pick);
          var hr = bhtml();
          assert.strictEqual(Object.keys(timers).length, 0, '自動送りは働かない');
          assert.ok(hr.indexOf(bm.idx === 1 ? '× 不正解' : (bm.idx === 2 ? 'わからない</p>' : '○ 正解')) >= 0);
          assert.ok(hr.indexOf('<table class="pd-est-ctab">') >= 0 && hr.indexOf('レンジに占める割合') >= 0 && hr.indexOf('ベットする割合') >= 0 && hr.indexOf('pd-est-foldtrack') >= 0, '区分ごとの表');
          assert.strictEqual((hr.match(/class="pd-hm-cell"/g) || []).length, 169);
          // ボードによっては、ほぼ毎回ベット（またはチェック）のハンドが1つも無いことがある。どちらかがあればよい
          assert.ok(hr.indexOf('data-kind="bet"') >= 0 || hr.indexOf('data-kind="check"') >= 0);
          ['>ベット<', '>チェック<', '>混ざる<'].forEach(function (w) { assert.ok(hr.indexOf(w) >= 0, '凡例：' + w); });
          assert.strictEqual((hr.match(/data-target="1"/g) || []).length, bi.hero ? 1 : 0);
          assert.ok(hr.indexOf('出どころ：ソルバーで解いた解（シングルレイズドポット・' + nBoards + ' 枚のうちの1枚）。混ざるハンドは出題していません。') >= 0);
          assert.ok(hr.indexOf('10pt ほどずれることがあります') >= 0, '割合のずれの注記');
          assert.ok(hr.indexOf('GTO Wizard と3枚のボードで照合済みです（ハンドの種類ごとに比べて、はっきりした種類の向きは、すべて一致）。') >= 0, 'bb_call_btn は照合済み');
          var ex = hr.match(/<p class="pd-est-expect">([^<]*)<\/p>/)[1];
          if (bi.type === 'J') assert.strictEqual(ex, '解：' + bi.hero.hand + ' は、ほぼ毎回' + (bi.answer === 'bet' ? 'ベットします。' : 'チェックします。'));
          if (bi.type === 'Q') {
            var tq = S.ipTotals(SIT, bi.board);
            assert.strictEqual(ex, '解：BTN は全体の ' + tq.check + '% をチェックします（33% ベット ' + tq.bet33 + '%、75% ベット ' + tq.bet75 + '%）。');
          }
          if (bi.type === 'R') assert.strictEqual(ex, '解：' + S.CAT_LABEL[bi.cat] + 'の ' + bi.value + '% をベットします。');
          if (bi.type === 'H') assert.strictEqual(ex, '解：BB は 33% ベットに全体の ' + bi.value + '% をフォールドします。そのうち、いま ' + bi.hero.hand + ' に勝っているのは ' + S.BAND_LABEL[bi.answer] + ' です。');
          var more = hr.indexOf('相手のフォールドは少し増えます（相手が続けるハンドの一部を、自分が持っているため）。') >= 0;
          var less = hr.indexOf('相手のフォールドは少し減ります（相手がフォールドするハンドの一部を、自分が持っているため）。') >= 0;
          if (bi.hero) {
            assert.strictEqual(more, bi.hero.bl === '+');
            assert.strictEqual(less, bi.hero.bl === '-');
            if (more || less) sawBl = true;
          } else assert.ok(!more && !less, 'J・H 以外は出さない');
          assert.ok(hr.indexOf('data-act="flag"') >= 0 || hr.indexOf('調べたら違った') >= 0, '調べたら違った');
          bcnt++;
          app.estNext();
        }
        assert.strictEqual(bcnt, 10);
        assert.ok(seenTypes.J && seenTypes.H && !seenTypes.Q && !seenTypes.R, 'J・H だけが出た');
        var hbd = bhtml();
        assert.ok(hbd.indexOf('10問 終了') >= 0 && /判断<\/span><span class="pd-mono">\d+\/7</.test(hbd) && /降ろせるハンド<\/span><span class="pd-mono">\d+\/3</.test(hbd), '内訳 判断7・降ろせるハンド3');
        assert.ok(/正解 <span[^>]*>8<\/span>\/10/.test(hbd) || /正解 <span[^>]*>\d<\/span>\/10/.test(hbd));
        assert.ok(hbd.indexOf('>もう10問<') >= 0 && hbd.indexOf('data-go="home">ホーム<') >= 0);
        var brec = E.loadRec();
        assert.strictEqual(E.betDailyN(brec), 10, '今日のベット判断の回答数');
        assert.strictEqual(E.rankDailyN(brec), 0);
        assert.strictEqual(E.dailyN(brec), 0);
        assert.strictEqual(E.mapData(brec).total, 0, '地図に混ざらない');
        assert.strictEqual(S.summary(brec).n, 0, 'フォールド判断の集計に混ざらない');
        assert.strictEqual(S.ipSummary(brec).n, 10);
        assert.ok(Object.keys(brec.stats).every(function (k) { return /^bb_call_btn\|[JQRH]\|/.test(k); }));
        app.estStart(bm.sel, bm.filter, bm.mode);
        assert.strictEqual(ctx.est.mode, 'bet', 'もう10問は同じ種類');
        // 調べたら違った：ref は元のボードとハンド（スート入れ替え前）。種類はベット判断
        var F = PD.flags;
        var fitems = S.buildIpSession({ sit: SIT, rng: mulberry(21) });
        var suitT = function (x) { return F.suitText(x); };
        fitems.forEach(function (fi) {
          var fe = ui.flagEntry(fi);
          assert.strictEqual(fe.kind, 'bet');
          assert.ok(fe.ref.indexOf('BTN がオープン（BB がコール）｜' + suitT(fi.board) + '（元の並び）') === 0, fe.ref);
          if (fi.hero) assert.ok(fe.ref.indexOf('｜' + fi.hero.hand + '｜') > 0);
          assert.ok(fe.ref.indexOf('｜ベット判断｜' + { J: '判断', Q: '全体の量', R: '区分の割合', H: '降ろせるハンド' }[fi.type]) > 0, fe.ref);
          if (fi.type === 'H') assert.ok(fe.ref.indexOf('33% ベット') > 0);
          assert.ok(fe.shown.length > 0);
        });
        E.clearRec();

        // ---- 3ベットポット：出題・答え合わせ・おまかせ・ホーム ----
        E.clearRec();
        var S3 = 'btn_call_3bet';
        var n3 = S.meta(S3).count;
        app.estOpen('rank');
        app.estSelect(S3);
        Math.random = mulberry(31);
        try { app.estStart(ctx.est.sel, null, 'rank'); } finally { Math.random = origRandom; }
        assert.strictEqual(ctx.est.items.length, 10, '1枚しか無い場面でも10問');
        assert.ok(ctx.est.items.every(function (x) { return x.sit === S3; }));
        var h3a = ui.html(ctx);
        assert.ok(h3a.indexOf('BTN が BB の 3ベットにコール') >= 0 && h3a.indexOf('3ベットポット') >= 0, '受ける席のラベルとポット');
        var i3 = ctx.est.items[0];
        app.estPick(i3.answer);
        var h3r = ui.html(ctx);
        assert.ok(h3r.indexOf('GTO Wizard と3枚のボードで照合済みです（ハンドの種類ごとに比べて、はっきりした種類の向きは、すべて一致）。') >= 0 && h3r.indexOf('照合がまだ') < 0, '3ベット（フォールド判断）は3枚で照合済み');
        assert.ok(h3r.indexOf('出どころ：ソルバーで解いた解（3ベットポット・' + n3 + ' 枚のうちの1枚）。混ざるハンドは出題していません。') >= 0);
        assert.ok(h3r.indexOf('3ベット 13bb') >= 0, '前提（その場面の note）');
        assert.ok(ui.flagEntry(i3).ref.indexOf('BTN が BB の 3ベットにコール｜') === 0, ui.flagEntry(i3).ref);
        // ベット判断：3ベットポットは出さない（Wizard と向きが逆の種類が見つかった）。選べず、保存済みの選択が指していても既定の場面に戻る
        app.estOpen('bet');
        app.estSelect(S3);
        assert.notStrictEqual(E.loadRec().bsel, S3, '除外した場面は選べない');
        assert.deepStrictEqual(S.ipSits(), ['bb_call_btn']);
        assert.strictEqual(S.makeIpItem({ type: 'J', sit: S3 }, mulberry(5)), null);
        assert.strictEqual(S.buildIpSession({ sit: S3 }).length, 0);
        var recS = E.loadRec(); recS.bsel = S3; E.saveRec(recS);
        app.estOpen('bet');
        assert.strictEqual(ctx.est.sel, 'bb_call_btn', '保存済みの選択が除外した場面なら既定の場面へ');
        app.go('home');
        app.estQuick('bet');
        assert.strictEqual(ctx.est.sel, 'bb_call_btn', 'ホームの主ボタンも既定の場面');
        app.estOpen('rank');
        app.estSelect(E.RANDOM_SEL);
        app.go('home');
        app.estQuick('rank');
        assert.strictEqual(ctx.est.sel, E.RANDOM_SEL, '最後に選んだおまかせで始まる');
        // おまかせ：両方の場面から出る
        var seen3 = {};
        for (var q3 = 0; q3 < 6; q3++) {
          app.estStart(E.RANDOM_SEL, null, 'rank');
          ctx.est.items.forEach(function (x) { seen3[x.sit] = true; });
        }
        assert.ok(seen3.bb_call_btn && seen3[S3], 'おまかせは両方の場面');
        app.go('home');
        E.clearRec();

        // ---- ホーム ----
        E.clearRec();
        app.go('home');
        var hh = home.html(ctx);
        assert.strictEqual((hh.match(/class="[^"]*pd-home-menu-row(?: [^"]*)?"/g) || []).length, 5);
        assert.ok(hh.indexOf('data-act="fold"') >= 0 && hh.indexOf('>フォールド判断<') >= 0);
        assert.ok(hh.indexOf('>見積もり<') < hh.indexOf('>フォールド判断<') && hh.indexOf('>フォールド判断<') < hh.indexOf('>ベット判断<') && hh.indexOf('>ベット判断<') < hh.indexOf('>じっくり<'), '行の順');
        assert.ok(hh.indexOf('打つ側の席で、ベットかチェックかを答える') >= 0);
        assert.strictEqual(app.todayPlan().solved.n, 0);
        var rec = E.loadRec();
        var it0 = { sit: SIT, type: 'D', cat: 'draw', bcls: 'mid' };
        for (var i = 0; i < 10; i++) rec = E.recordAnswer(rec, it0, { ok: true }, 1000);
        E.saveRec(rec);
        assert.strictEqual(app.todayPlan().solved.n, 10, 'フォールド判断の今日の回答数');
        assert.strictEqual(app.todayPlan().est.n, 0, '見積もりは別');
        // 主ボタン：解いたデータがあれば始まる
        E.clearRec();
        app.estQuick('rank');
        assert.strictEqual(ctx.est.mode, 'rank');
        assert.strictEqual(ctx.est.phase, 'ask');
        assert.strictEqual(ctx.est.items[0].type, 'D');
        app.go('home');
        E.clearRec();

        // 主ボタン（ベット判断）
        E.clearRec();
        app.estQuick('bet');
        assert.strictEqual(ctx.est.mode, 'bet');
        assert.strictEqual(ctx.est.items[0].type, 'J');
        app.go('home');
        E.clearRec();
        assert.strictEqual(app.todayPlan().bet.available, true);
        var planB = app.todayPlan();
        var fill = JSON.parse(JSON.stringify(planB));
        fill.memo = { due: 0, newAvail: 0, boardLeft: 0, finished: true };
        fill.est.n = 10; fill.solved.n = 10;
        var pb = home.primaryInfo(fill);
        assert.deepStrictEqual([pb.kind, pb.label, pb.act], ['bet', 'ベット判断 10問', 'bet-quick'], '暗記 → 見積もり → フォールド → ベット');
        fill.bet.n = 10;
        assert.strictEqual(home.primaryInfo(fill).kind, 'drill', 'ベットが終われば じっくり');

        // ---- 版・読み込み・CSS・記事 ----
        var css = fs.readFileSync(path.join(CSS, 'ui-est.css'), 'utf8');
        assert.ok(/\.pd-est-opt-rank\s*\{[^}]*min-height:\s*(5[6-9]|[6-9]\d)px/.test(css), '帯の選択肢は 56px 以上');
        assert.ok(/\.pd-est-opt-duo\s*\{[^}]*min-height:\s*(5[6-9]|[6-9]\d)px/.test(css), '判断の選択肢は 56px 以上');
        assert.ok(/\.pd-est-mode-btn\s*\{[^}]*min-height:\s*(4[4-9]|[5-9]\d)px/.test(css), '切り替えは 44px 以上');
        assert.ok(/data-kind="bet"\]\s*\{[^}]*--hm-dots/.test(css), 'ベットは地紋つき（色だけに頼らない）');
        assert.ok(css.indexOf('outline: none') < 0 && css.indexOf('outline: 0') < 0);
        assert.ok(/data-kind="fold"\]\s*\{[^}]*--hm-stripe/.test(css), 'フォールドは地紋つき（色だけに頼らない）');
        var idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        var sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
        assert.ok(idx.indexOf('js/solved.js?v=44') >= 0 && idx.indexOf('?v=31') < 0, 'index.html は v=39');
        assert.ok(idx.indexOf('js/est.js?') < idx.indexOf('js/solved.js?') && idx.indexOf('js/solved.js?') < idx.indexOf('js/ui/memo.js?') && idx.indexOf('js/solved.js?') < idx.indexOf('js/ui/est.js?'), 'est の後・ui より前');
        assert.ok(sw.indexOf("'./js/solved.js'") >= 0 && /var V = '44'/.test(sw));
        assert.ok(idx.indexOf('rank.js') < 0 && sw.indexOf('rank.js') < 0, 'rank.js は外れている');
        assert.ok(!fs.existsSync(path.join(JS, 'rank.js')));
        var core = sw.slice(sw.indexOf('var CORE'), sw.indexOf('];', sw.indexOf('var CORE')));
        assert.ok(core.indexOf('data/solved') < 0, 'データはプリキャッシュに入れない');
        assert.ok(/pathname\.indexOf\('\/data\/solved\/'\)/.test(sw), 'data/solved/ を見分ける');
        var blk = sw.slice(sw.indexOf("'/data/solved/'"));
        blk = blk.slice(0, blk.indexOf('return;'));
        assert.ok(blk.indexOf('fetch(req)') >= 0 && blk.indexOf('.catch') >= 0 && blk.indexOf('c.match(req)') >= 0, 'ネットワーク優先・失敗したらキャッシュ');
        assert.ok(blk.indexOf('fetch(req)') < blk.indexOf('c.match(req)'), 'ネットワークが先');
        ['js', 'js/ui', 'css', 'test'].forEach(function (d) {
          fs.readdirSync(path.join(ROOT, d)).forEach(function (f) {
            if (!/\.(js|css)$/.test(f) || f === 'ui-solved.test.js') return;
            var txt = fs.readFileSync(path.join(ROOT, d, f), 'utf8');
            assert.ok(txt.indexOf('PD.rank') < 0, d + '/' + f + ' に PD.rank が残っている');
          });
        });
        var hadGuide = !!PD.ui.guide;
        var guide = require(path.join(JS, 'ui', 'guide.js'));
        if (!hadGuide) delete PD.ui.guide;
        assert.ok(!guide.ARTICLES.some(function (a) { return a.id === 'rank'; }), '順位当ての記事は無い');
        var art = guide.ARTICLES.filter(function (a) { return a.id === 'fold'; })[0];
        assert.ok(art && art.group === 'howto' && art.title === 'フォールド判断：解いたボードで練習する');
        var body = art.body();
        assert.ok(body.indexOf('場面は最初の画面で選べます。BTN 対 BB のシングルレイズドポットは、いつでも選べます。') >= 0, '記事に場面の説明（フォールド判断）');
        assert.ok(body.indexOf('講座ノートを開けていると、BB vs UTG・HJ・CO・SB の場面と、3ベットポット（BTN が BB の 3ベットにコール）も選べます。') >= 0 && body.indexOf('3ベットポットは3枚のボード') >= 0, '3ベットポットは解錠した端末だけ・3枚で照合');
        assert.ok(body.indexOf('ソルバーで解いた解') >= 0 && body.indexOf('混ざるハンド') >= 0 && body.indexOf('交互') >= 0 && body.indexOf('前提') >= 0);
        assert.ok(body.indexOf(real.note.replace(/&/g, '&amp;')) >= 0, '記事に前提（データの note）');
        var artB = guide.ARTICLES.filter(function (a) { return a.id === 'bet'; })[0];
        assert.ok(artB && artB.group === 'howto' && artB.title === 'ベット判断：打つ側の席で練習する');
        var bodyB = artB.body();
        assert.ok(bodyB.indexOf('場面は最初の画面で選べます。BTN 対 BB のシングルレイズドポットは、いつでも選べます。') >= 0 && bodyB.indexOf('シングルレイズドポットと 3ベットポットがあります') < 0, '記事に場面の説明（ベット判断）');
        assert.ok(bodyB.indexOf('ソルバーで解いた解') >= 0 && bodyB.indexOf('自分に勝っているものが少ない') >= 0 && bodyB.indexOf(real.note.replace(/&/g, '&amp;')) >= 0, '記事の中身');
        guide.ARTICLES.forEach(function (a) {
          var txt = a.body();
          assert.ok(txt.indexOf('順位当て') < 0 && txt.indexOf('線当て') < 0 && txt.indexOf('線がどの区分') < 0, '記事「' + a.title + '」に順位当て・線当てが残っている');
        });
      });
    } catch (e) {
      cleanup();
      throw e;
    }
    return result.then(function () { cleanup(); }, function (e) { cleanup(); throw e; });
  }
};
