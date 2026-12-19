// premise-drill: PD.ui.memo の純粋部分（html(ctx)）のテスト（M2）。jsdom 無し。
// 実行: node test/run.js ui-memo
'use strict';

var path = require('path');

var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

var memoUi = require(path.join(__dirname, '..', 'js', 'ui', 'memo.js'));

function card(id, deck, kind, q) {
  return { id: id, deck: deck, kind: kind, q: q };
}

function defaultItems() {
  return [
    { card: card('alpha_33', 'alpha', 'number', '33% ベットに対して、自レンジの何%を降りる？（暗記値）'), kind: 'number' },
    { card: card('pf_As', 'pf', 'text', 'BB が BTN 2.5bb オープンにコールする境界：suited A の底は？'), kind: 'text' },
    { card: card('eqgap_more', 'eqgap', 'lines', 'サイズ→fold% を α より多めに降りるスポットを全部挙げよ'), kind: 'lines' },
    {
      card: card('board_1', 'board', 'board', 'Ks7d5c：クラスは？ 1枚でストレートドローになるランクは？（無ければ「無し」）'),
      kind: 'board',
      boardSpot: { board: 'Ks7d5c' }
    }
  ];
}

function ctxWith(overrides) {
  overrides = overrides || {};
  var memo = {
    state: overrides.state || { cards: {}, daily: { ok: 1, ng: 2, boardOk: 1, boardN: 3 } },
    items: overrides.items || defaultItems(),
    idx: overrides.idx || 0,
    phase: overrides.phase || 'ask',
    input: overrides.input === undefined ? null : overrides.input,
    result: overrides.result || null
  };
  return { memo: memo };
}

function run(assert) {
  // ================= ask：各 kind の入力部と「答えを見る」 =================
  var h0 = memoUi.html(ctxWith({ idx: 0, phase: 'ask' }));
  assert.ok(h0.indexOf('答えを見る') >= 0, 'ask に「答えを見る」');
  assert.ok(/data-act="reveal"[^>]*disabled/.test(h0), '空入力では disabled');
  assert.ok(/<input[^>]*type="number"[^>]*inputmode="numeric"[^>]*data-k="value"/.test(h0), 'alpha は number input（inputmode=numeric）');
  assert.ok(h0.indexOf('1/4') >= 0, '進捗「1/4」が出る');
  assert.ok(h0.indexOf('pd-chip') < 0, 'ask にチップ要素が無い');

  // 入力があれば disabled が外れ、値が保持される
  var hFilled = memoUi.html(ctxWith({ idx: 0, phase: 'ask', input: { value: '30' } }));
  assert.ok(!/data-act="reveal"[^>]*disabled/.test(hFilled), '入力があれば答えを見るが押せる');
  assert.ok(hFilled.indexOf('value="30"') >= 0, '入力値が再描画でも保持される');

  // pf：1行テキスト
  var hPf = memoUi.html(ctxWith({ idx: 1, phase: 'ask' }));
  assert.ok(/<input[^>]*type="text"[^>]*data-k="value"/.test(hPf), 'pf は text input');
  assert.ok(/data-act="reveal"[^>]*disabled/.test(hPf), 'pf も空入力では disabled');

  // eqgap：複数行 textarea
  var hEq = memoUi.html(ctxWith({ idx: 2, phase: 'ask' }));
  assert.ok(/<textarea[^>]*data-k="value"/.test(hEq), 'eqgap は textarea');

  // board：選択式（種類7択＋ランク13択＋「無し」）。text input は無い
  var hBoard = memoUi.html(ctxWith({ idx: 3, phase: 'ask' }));
  assert.strictEqual((hBoard.match(/data-pick="cls"/g) || []).length, 7, 'board の種類チップは7つ');
  assert.strictEqual((hBoard.match(/data-pick="rank"/g) || []).length, 14, 'board のランクチップは13＋「無し」');
  assert.ok(hBoard.indexOf('<input') < 0 && hBoard.indexOf('<textarea') < 0, 'board に自由入力は無い');
  assert.ok(hBoard.indexOf('モノトーン') >= 0 && hBoard.indexOf('ドライ・ハイ') >= 0, '種類は日本語ラベル');

  // board：片方だけ選択では disabled のまま。選択済みチップは aria-pressed=true
  var hBoardHalf = memoUi.html(ctxWith({ idx: 3, phase: 'ask', input: { cls: 'dry_high', ranks: '' } }));
  assert.ok(/data-act="reveal"[^>]*disabled/.test(hBoardHalf), 'board は片方未選択で disabled');
  assert.ok(/data-pick="cls" data-v="dry_high" aria-pressed="true"/.test(hBoardHalf), '選択中の種類チップが押下表示');
  var hBoardFull = memoUi.html(ctxWith({ idx: 3, phase: 'ask', input: { cls: 'dry_high', ranks: 'KT' } }));
  assert.ok(!/data-act="reveal"[^>]*disabled/.test(hBoardFull), 'board は両方選択で押せる');
  assert.strictEqual((hBoardFull.match(/data-pick="rank" data-v="[KT]" aria-pressed="true"/g) || []).length, 2, 'K と T が押下表示');
  var hBoardNone = memoUi.html(ctxWith({ idx: 3, phase: 'ask', input: { cls: 'dry_high', ranks: '無し' } }));
  assert.ok(/data-v="無し" aria-pressed="true"/.test(hBoardNone), '「無し」が押下表示');

  // ================= reveal =================
  // 本物の PD.memo（M1）が読み込まれていても、ここでは差し替えて検証する（終了時に必ず元へ戻す）
  var realMemo = PD.memo;
  // PD.range（レンジ表）は「未入力」のスタブにして、pf の従来表示（Wizard リンク＋本人 ○×）を検証する
  var realRange = PD.range;
  PD.range = { load: function () { return { v: 1, cells: {} }; }, isFilled: function () { return false; } };
  PD.memo = {
    checkAlpha: function (id, v) { return id === 'alpha_33' && v === 30; },
    checkBoard: function (board, cls, ranks) {
      return { clsOk: cls === 'dry_high', ranksOk: ranks === '無し', expect: { cls: 'dry_high', ranks: [] } };
    },
    ALPHA_MEMO: { 33: 30 },
    pureAlpha: function (s) { return Math.round(s / (100 + s) * 100); },
    eqgapAnswer: function (id) {
      return id === 'eqgap_more' ? ['4bp', 'utg', 'capped', 'wide'] : ['btn', 'turn'];
    },
    wizardPfUrl: function () {
      return { url: 'https://app.gtowizard.com/solutions?x', verified: false, note: '要実機確認' };
    }
  };

  // alpha：補助照合バッジ（一致／不一致）
  var hRevealOk = memoUi.html(ctxWith({ idx: 0, phase: 'reveal', input: { value: '30' } }));
  assert.ok(hRevealOk.indexOf('一致') >= 0 && hRevealOk.indexOf('data-match="ok"') >= 0, 'alpha 一致バッジ');
  assert.ok(hRevealOk.indexOf('○ 覚えてた') >= 0 && hRevealOk.indexOf('× 忘れた') >= 0, 'reveal の下部バー文言');
  assert.ok(/data-act="ok"/.test(hRevealOk) && /data-act="ng"/.test(hRevealOk), 'ok/ng の data-act');

  var hRevealNg = memoUi.html(ctxWith({ idx: 0, phase: 'reveal', input: { value: '99' } }));
  assert.ok(hRevealNg.indexOf('不一致') >= 0 && hRevealNg.indexOf('data-match="ng"') >= 0, 'alpha 不一致バッジ');

  // pf：Wizard リンクと textarea（data-role="note"）
  var hRevealPf = memoUi.html(ctxWith({ idx: 1, phase: 'reveal', input: { value: 'A2s' } }));
  assert.ok(
    /<a[^>]*href="https:\/\/app\.gtowizard\.com\/solutions\?x"[^>]*target="_blank"[^>]*rel="noopener"/.test(hRevealPf),
    'Wizard リンクが target=_blank rel=noopener'
  );
  assert.ok(/<textarea[^>]*data-role="note"/.test(hRevealPf), 'メモ textarea（data-role=note）');
  assert.ok(hRevealPf.indexOf('未確認') >= 0, '前回メモが無ければ「未確認」');
  assert.ok(hRevealPf.indexOf('A2s') >= 0, '本人の入力が表示される');

  // pf：前回メモがあれば esc して表示
  var hRevealPfNote = memoUi.html(ctxWith({
    idx: 1, phase: 'reveal', input: { value: 'A2s' },
    state: { cards: { pf_As: { note: '<b>A2s</b>から' } }, daily: {} }
  }));
  assert.ok(hRevealPfNote.indexOf('&lt;b&gt;A2s&lt;/b&gt;から') >= 0, '前回メモは esc される');

  // eqgap：暗記値の一覧を表示
  var hRevealEq = memoUi.html(ctxWith({ idx: 2, phase: 'reveal', input: { value: '4bp\nutg' } }));
  assert.ok(hRevealEq.indexOf('4bp') >= 0 && hRevealEq.indexOf('capped') >= 0, 'eqgap の暗記一覧（EQGAP_MEMO 由来）が出る');

  // alpha：暗記値と純αを併記
  assert.ok(hRevealOk.indexOf('暗記値：') >= 0 && hRevealOk.indexOf('計算上の α 25%') >= 0, 'alpha の reveal に暗記値と計算上のα');

  // board：正解を表示し、自動判定（○／×）。下部バーは「次へ」のみ
  var hRevealBoard = memoUi.html(ctxWith({ idx: 3, phase: 'reveal', input: { cls: 'dry_high', ranks: '無し' } }));
  assert.ok(hRevealBoard.indexOf('正解：') >= 0 && hRevealBoard.indexOf('種類：ドライ・ハイ') >= 0, 'board は正解を表示');
  assert.ok(/data-ok="1"/.test(hRevealBoard) && hRevealBoard.indexOf('○ 正解') >= 0, 'board 両方正解で ○');
  assert.ok(/data-act="auto"/.test(hRevealBoard) && !/data-act="ok"/.test(hRevealBoard), 'board の下部バーは自動判定の「次へ」だけ');

  var hRevealBoardNg = memoUi.html(ctxWith({ idx: 3, phase: 'reveal', input: { cls: 'mono', ranks: 'KT8' } }));
  assert.ok(/data-ok="0"/.test(hRevealBoardNg) && hRevealBoardNg.indexOf('× 不正解') >= 0, 'board どちらか違えば ×');
  assert.ok(hRevealBoardNg.indexOf('ここが違う') >= 0, '違った項目に印');

  delete PD.memo;

  // PD.memo が無くてもエラーにならない（任意依存）
  var hNoMemoApi = memoUi.html(ctxWith({ idx: 0, phase: 'reveal', input: { value: '30' } }));
  assert.ok(hNoMemoApi.indexOf('本人の入力') >= 0, 'PD.memo 無しでも reveal は描画される');

  // 元の PD.memo（本物があれば本物）に戻す。他のテストファイルの状態を汚さない
  // pf：レンジ表が埋まっていれば自動判定（PD.range を埋まったスタブに差し替え）
  PD.range = {
    load: function () { return { v: 1, cells: { A2s: 'call' } }; },
    isFilled: function () { return true; },
    checkPf: function (range, id, text) {
      if (!/^pf_/.test(String(id)) || /3bet/.test(String(id))) return null;
      var got = String(text || '').trim();
      return { ok: got === 'A2s', expect: ['A2s'], got: [got] };
    },
    pfAnswer: function (range, id) { return /3bet/.test(String(id)) ? { expect: ['A5s', 'A4s'], kind: 'list' } : { expect: ['A2s'], kind: 'hand' }; }
  };
  var hPfAuto = memoUi.html(ctxWith({ idx: 1, phase: 'reveal', input: { value: 'A2s' } }));
  assert.ok(hPfAuto.indexOf('○ 正解') >= 0 && /data-act="auto"/.test(hPfAuto) && !/data-act="ok"/.test(hPfAuto), 'pf はレンジ表があれば自動判定で「次へ」');
  assert.ok(hPfAuto.indexOf('レンジ表の答え') >= 0, 'レンジ表の答えを表示');
  assert.ok(!/<a[^>]*app\.gtowizard\.com/.test(hPfAuto), '自動判定のときは Wizard リンクを出さない');
  var hPfAutoNg = memoUi.html(ctxWith({ idx: 1, phase: 'reveal', input: { value: 'A5s' } }));
  assert.ok(hPfAutoNg.indexOf('× 不正解') >= 0 && /data-ok="0"/.test(hPfAutoNg), 'pf 不正解');

  if (realMemo === undefined) { delete PD.memo; } else { PD.memo = realMemo; }
  if (realRange === undefined) { delete PD.range; } else { PD.range = realRange; }

  // ================= pick（タップ式） =================
  var realMemoForPick = require(path.join(__dirname, '..', 'js', 'memo.js'));
  var pickCards = realMemoForPick.CARDS.filter(function (c) { return c.deck === 'pick'; });
  assert.strictEqual(pickCards.length, 32, 'pick は32枚');
  var pk = pickCards[0]; // ポケット／BB が BTN のオープンにコール（a=13）
  function pickItems() { return pickCards.slice(0, 3).map(function (c) { return { card: c, kind: 'pick' }; }); }
  var hPickAsk = memoUi.html(ctxWith({ items: pickItems(), phase: 'ask' }));
  assert.strictEqual((hPickAsk.match(/class="pd-memo-opt /g) || []).length, 4, '選択肢ボタンは4つ');
  assert.ok(hPickAsk.indexOf(pk.sit) >= 0 && hPickAsk.indexOf('pd-memo-sit-chip') >= 0, 'sit のチップ');
  assert.ok(hPickAsk.indexOf(pk.q) >= 0, '問いが出る');
  assert.ok(hPickAsk.indexOf('data-act="unknown"') >= 0 && hPickAsk.indexOf('わからない') >= 0, '「わからない」ボタン');
  assert.ok(hPickAsk.indexOf('答えを見る') < 0 && !/data-act="(ok|ng|reveal)"/.test(hPickAsk), '答えを見る／○× は出ない');
  assert.ok(hPickAsk.indexOf('覚え方') < 0 && hPickAsk.indexOf('data-state') < 0, 'ask では答えも色も出さない');
  var hPickOk = memoUi.html(ctxWith({ items: pickItems(), phase: 'reveal', result: { pick: 13, ok: true, unknown: false } }));
  assert.ok(/data-v="13" data-state="correct"/.test(hPickOk), '正解ボタンが緑');
  assert.ok(hPickOk.indexOf('data-state="wrong"') < 0 && hPickOk.indexOf('○ 正解') >= 0, '正解時は赤なし');
  assert.ok(hPickOk.indexOf('覚え方：') >= 0 && hPickOk.indexOf('pd-memo-mnemo') >= 0, '覚え方を出す');
  assert.ok(/data-act="pick-next"/.test(hPickOk), '「次へ」が出る');
  var hPickNg = memoUi.html(ctxWith({ items: pickItems(), phase: 'reveal', result: { pick: 19, ok: false, unknown: false } }));
  assert.ok(/data-v="19" data-state="wrong"/.test(hPickNg) && /data-v="13" data-state="correct"/.test(hPickNg), '押した不正解が赤・正解が緑');
  var hPickUnk = memoUi.html(ctxWith({ items: pickItems(), phase: 'reveal', result: { pick: null, ok: false, unknown: true } }));
  assert.ok(/data-v="13" data-state="correct"/.test(hPickUnk) && hPickUnk.indexOf('data-state="wrong"') < 0, 'わからないは正解だけ示す');
  assert.ok(hPickUnk.indexOf('答え：') >= 0 && hPickUnk.indexOf('覚え方：') >= 0, 'わからないは答えと覚え方');
  // 前提と席（PD.util を用意して確かめる）
  var realUtil = require(path.join(__dirname, '..', 'js', 'util.js'));
  var hadUtil = PD.util;
  PD.util = PD.util && PD.util.premHtml ? PD.util : realUtil;
  assert.strictEqual(pk.sitId, 'call', 'call のカードに sitId');
  assert.ok(hPickAsk.indexOf('BTN 2.5bb オープン') >= 0 && hPickAsk.indexOf('100bb・NL50') >= 0, '前提の札');
  var hPremAsk = memoUi.html(ctxWith({ items: pickItems(), phase: 'ask' }));
  assert.ok(/pd-seat pd-seat-me"[^]*?<b>BB<\/b>/.test(hPremAsk) && /pd-seat pd-seat-op"[^]*?<b>BTN<\/b>/.test(hPremAsk), '自分 BB・相手 BTN の札');
  assert.ok(hPremAsk.indexOf('pd-seats') < hPremAsk.indexOf('pd-memo-sit-chip') && hPremAsk.indexOf('pd-memo-sit-chip') < hPremAsk.indexOf('pd-prem'), '席→場面→前提の順');
  assert.ok(hPickOk.indexOf('BTN 2.5bb オープン') >= 0 && hPickOk.indexOf('pd-seat-me') >= 0, '答えた後も前提と席が残る');
  assert.ok(/pd-stamp" data-ok="1"/.test(hPickOk) && /pd-stamp" data-ok="0"/.test(hPickNg) && hPickUnk.indexOf('pd-stamp') < 0, '判定のはんこ（わからないは無し）');
  assert.ok(/class="pd-memo-opt pd-keycap /.test(hPickAsk), '選択肢はキーキャップ');
  var c3 = realMemoForPick.CARDS.filter(function (c) { return c.id === 'pick_pocket_call3c'; })[0];
  var h3 = memoUi.html(ctxWith({ items: [{ card: c3, kind: 'pick' }], phase: 'ask' }));
  assert.ok(/pd-seat pd-seat-me"[^]*?<b>BTN<\/b>/.test(h3) && /pd-seat pd-seat-op"[^]*?<b>BB<\/b>/.test(h3), 'call3c は自分 BTN・相手 BB');
  assert.ok(h3.indexOf('BB 13bb に 3ベット') >= 0, 'call3c の前提');
  PD.util = hadUtil;
  var hPickRetry = memoUi.html(ctxWith({ items: [{ card: pk, kind: 'pick', retry: true }], phase: 'ask' }));
  assert.ok(hPickRetry.indexOf('もう一度') >= 0, '再出題の印');

  // クリックの結線：選択肢→ctx.memoPick(数)、わからない→ctx.memoPick(null)、次へ→ctx.memoNext
  var calls = [];
  var listeners = {};
  var pickRoot = {
    innerHTML: '',
    addEventListener: function (t, fn) { listeners[t] = fn; },
    querySelector: function () { return null; },
    contains: function () { return true; }
  };
  var pctx = ctxWith({ items: pickItems(), phase: 'ask' });
  pctx.memoPick = function (v) { calls.push(['pick', v]); };
  pctx.memoNext = function () { calls.push(['next']); };
  memoUi.render(pickRoot, pctx);
  function fakeBtn(act, v) {
    var b = { disabled: false, getAttribute: function (k) { return k === 'data-act' ? act : (k === 'data-v' ? v : null); } };
    b.closest = function (sel) { return sel === '[data-act]' ? b : null; };
    return b;
  }
  listeners.click({ target: fakeBtn('opt', '20') });
  listeners.click({ target: fakeBtn('unknown', null) });
  listeners.click({ target: fakeBtn('pick-next', null) });
  assert.deepStrictEqual(calls, [['pick', 20], ['pick', null], ['next']], 'pick のクリックが app へ渡る');

  // ---- map／hand カード（レンジ表） ----
  var mapCard = realMemoForPick.CARDS.filter(function (c) { return c.id === 'pick_ace_call4c'; })[0];
  assert.ok(mapCard && mapCard.map, 'map カードがある');
  function oneItem(c) { return [{ card: c, kind: 'pick' }]; }
  var hMapAsk = memoUi.html(ctxWith({ items: oneItem(mapCard), phase: 'ask' }));
  assert.ok(hMapAsk.indexOf('pd-hm-cell') < 0, 'ask にレンジ表は出ない');
  var hMap = memoUi.html(ctxWith({ items: oneItem(mapCard), phase: 'reveal', result: { pick: 32, ok: true, unknown: false } }));
  assert.strictEqual((hMap.match(/class="pd-hm-cell"/g) || []).length, 169, 'レンジ表は169セル');
  assert.ok(/data-kind="hit"/.test(hMap) && /data-kind="away"/.test(hMap) && /data-part="1"/.test(hMap), 'hit／away／part が出る');
  assert.ok(hMap.indexOf('Aハイ 32%（表のハンドだけで数えると 30）：AJs／一部：AQo') >= 0, 'ハンドの行：' + (hMap.match(/Aハイ[^<]*/) || [''])[0]);
  assert.ok(hMap.indexOf('ジャムに回る：') >= 0 && hMap.indexOf('AKs') >= 0, 'ジャムに回る行');
  assert.ok(hMap.indexOf('聞かれた部分') >= 0 && hMap.indexOf('一部だけ') >= 0, '凡例');
  assert.ok(hMap.indexOf('pd-hm-grid') < hMap.indexOf('覚え方：') && hMap.indexOf('○ 正解') < hMap.indexOf('pd-hm-grid'), '並び：○×→表→覚え方');
  var mapRaise = realMemoForPick.CARDS.filter(function (c) { return c.id === 'pick_pocket_bet3c'; })[0];
  var hMapR = memoUi.html(ctxWith({ items: oneItem(mapRaise), phase: 'reveal', result: { pick: null, ok: false, unknown: true } }));
  assert.ok(hMapR.indexOf('コールに回る') >= 0 && hMapR.indexOf('答え：') >= 0, 'raise のカードは「コールに回る」');

  var handCard = realMemoForPick.CARDS.filter(function (c) { return c.id === 'pick_hand_bb_vs_4bet_AJs'; })[0];
  assert.ok(handCard && handCard.hand === 'AJs');
  var hHandAsk = memoUi.html(ctxWith({ items: oneItem(handCard), phase: 'ask' }));
  assert.strictEqual((hHandAsk.match(/class="pd-memo-opt pd-keycap pd-memo-opt-text"/g) || []).length, 4, '文字の選択肢は pd-memo-opt-text');
  ['フォールド', 'コール', 'ジャム', '混合'].forEach(function (t) { assert.ok(hHandAsk.indexOf('>' + t + '<') >= 0, '選択肢 ' + t); });
  assert.ok(hHandAsk.indexOf('pd-hm-cell') < 0, 'ask にレンジ表は出ない');
  var hHand = memoUi.html(ctxWith({ items: oneItem(handCard), phase: 'reveal', result: { pick: 'ジャム', ok: false, unknown: false } }));
  assert.strictEqual((hHand.match(/class="pd-hm-cell"/g) || []).length, 169, 'ハンド表は169セル');
  assert.strictEqual((hHand.match(/data-target="1"/g) || []).length, 1, '聞かれたハンドに target の印');
  assert.ok(/data-state="call" data-target="1">AJs</.test(hHand), 'target は AJs');
  assert.ok(/data-v="コール" data-state="correct"/.test(hHand) && /data-v="ジャム" data-state="wrong"/.test(hHand), '文字の選択肢の正誤');
  assert.ok(hHand.indexOf('data-state="mix"') >= 0 && hHand.indexOf('data-state="none"') >= 0, 'mix／none の色');
  var hHandUnk = memoUi.html(ctxWith({ items: oneItem(handCard), phase: 'reveal', result: { pick: null, ok: false, unknown: true } }));
  assert.ok(hHandUnk.indexOf('答え：<span>コール</span>') >= 0, '文字の答え');

  // 出どころ（3種類）：pick の答え合わせの最後（覚え方の下）に1行
  var SRC_MAP = '出どころ：GTO Wizard の解の頻度から数えた値です（2026-12-01 に数え直し）。表は4段階に丸めてあり、低い頻度のハンドは出ません。';
  var SRC_TWO = '確かさ：2つのソルバーで同じ答えです。';
  var SRC_ONE = '確かさ：1つのソルバーで確認した答えです。境目のハンドは、ソルバーによって変わることがあります。';
  var SRC_PLAIN = '出どころ：同梱レンジから計算した値です。';
  var okRes = { pick: 'コール', ok: true, unknown: false };
  function srcOf(id) {
    var c = realMemoForPick.CARDS.filter(function (x) { return x.id === id; })[0];
    assert.ok(c, id);
    return memoUi.html(ctxWith({ items: oneItem(c), phase: 'reveal', result: okRes }));
  }
  var hSrcMap = memoUi.html(ctxWith({ items: oneItem(mapCard), phase: 'reveal', result: { pick: 30, ok: true, unknown: false } }));
  assert.ok(hSrcMap.indexOf('class="pd-src pd-small">' + SRC_MAP) >= 0, 'map カードの出どころ');
  assert.ok(hSrcMap.indexOf('覚え方：') < hSrcMap.indexOf('pd-src'), '出どころは覚え方の下');
  assert.ok(hSrcMap.indexOf(SRC_TWO) < 0 && hSrcMap.indexOf(SRC_PLAIN) < 0, 'map は他の文言を出さない');
  var hSrcTwo = srcOf('pick_hand_bb_vs_open_TT');
  assert.ok(hSrcTwo.indexOf('pd-src') >= 0 && hSrcTwo.indexOf(SRC_TWO) >= 0 && hSrcTwo.indexOf(SRC_ONE) < 0, 'conf=two');
  var hSrcOne = srcOf('pick_hand_btn_vs_3bet_AA');
  assert.ok(hSrcOne.indexOf(SRC_ONE) >= 0 && hSrcOne.indexOf(SRC_TWO) < 0, 'conf=one');
  var hSrcPlain = srcOf('pick_air_k72b');
  assert.ok(hSrcPlain.indexOf('class="pd-src pd-small">' + SRC_PLAIN) >= 0, 'それ以外の pick');
  assert.ok(hSrcPlain.indexOf('覚え方：') < hSrcPlain.indexOf('pd-src'), '出どころは覚え方の下（plain）');
  var hSrcAsk = memoUi.html(ctxWith({ items: oneItem(mapCard), phase: 'ask' }));
  assert.ok(hSrcAsk.indexOf('pd-src') < 0, 'ask には出さない');

  // 文字の選択肢のクリックは文字列のまま渡る
  var calls2 = [];
  var l2 = {};
  var root2 = { innerHTML: '', addEventListener: function (t, fn) { l2[t] = fn; }, querySelector: function () { return null; }, contains: function () { return true; } };
  var c2 = ctxWith({ items: oneItem(handCard), phase: 'ask' });
  c2.memoPick = function (v) { calls2.push(v); };
  memoUi.render(root2, c2);
  l2.click({ target: fakeBtn('opt', 'コール') });
  assert.deepStrictEqual(calls2, ['コール'], '文字列のまま ctx.memoPick へ');

  // ================= done =================
  var hDone = memoUi.html(ctxWith({ phase: 'done' }));
  assert.ok(/data-act="to-drill"/.test(hDone), '「ドリルへ」ボタン（data-act）');
  assert.ok(/data-go="home"/.test(hDone), '「ホーム」ボタン（data-go）');
  assert.ok(hDone.indexOf('○ 覚えてた：1') >= 0, 'ok 件数');
  assert.ok(hDone.indexOf('× 忘れた：2') >= 0, 'ng 件数');
  assert.ok(hDone.indexOf('ボード正答：1/3') >= 0, 'boardOk/boardN 件数');

  // items が空なら「今日の暗記はありません」＋ホーム
  var hEmpty = memoUi.html(ctxWith({ items: [] }));
  assert.ok(hEmpty.indexOf('ありません') >= 0 && /data-go="home"/.test(hEmpty), '出題なしの案内');

  // ================= board 以外はチップ・選択肢を出さない（思い出す練習） =================
  var nonBoard = [h0, hFilled, hPf, hEq,
    hRevealOk, hRevealNg, hRevealPf, hRevealPfNote, hRevealEq,
    hNoMemoApi, hDone, hEmpty].join('');
  assert.ok(nonBoard.indexOf('pd-chip') < 0, 'board 以外のフェーズに .pd-chip が無い');
  var all = nonBoard + [hBoard, hBoardHalf, hBoardFull, hRevealBoard, hRevealBoardNg].join('');
  assert.ok(all.indexOf('pd-keypad') < 0, 'キーパッドは無い');
  assert.ok(all.indexOf('<select') < 0, 'select は無い');

  // ================= render：DOM が無くても／簡易 DOM でも例外にならない =================
  assert.strictEqual(typeof memoUi.render, 'function', 'render は関数');
  var fakeRoot = {
    _html: '',
    set innerHTML(v) { this._html = v; },
    get innerHTML() { return this._html; },
    addEventListener: function () {},
    querySelector: function () { return null; },
    contains: function () { return true; }
  };
  memoUi.render(fakeRoot, ctxWith({ idx: 0, phase: 'ask' }));
  assert.ok(fakeRoot._html.indexOf('答えを見る') >= 0, 'render が html(ctx) と同じ内容を書き込む');
  memoUi.render(null, ctxWith()); // root が無ければ何もしない（例外にならない）
}

module.exports = { name: 'ui-memo', run: run };
