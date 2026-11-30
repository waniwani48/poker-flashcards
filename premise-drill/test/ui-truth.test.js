// premise-drill: PD.ui.truth の純粋部分（html(ctx) の文字列生成・判定）のテスト（T10）。jsdom 無し。
// 実行: node test/run.js ui-truth
// ブラウザ受入（遷移・クリック・localStorage 実機）は結合担当が別途行う。ここは node で返る文字列だけを検査する。
'use strict';

var path = require('path');
var sheet = require(path.join(__dirname, '..', 'js', 'sheet.js'));
var store = require(path.join(__dirname, '..', 'js', 'store.js'));
var gaps = require(path.join(__dirname, '..', 'js', 'gaps.js'));
var truth = require(path.join(__dirname, '..', 'js', 'ui', 'truth.js'));

// モック Spot（T2 のラベル文字列は使わない）
function mockSpot(over) {
  var sp = {
    id: 's_test', seed: 1, node: 'BTN2.5-BBcall-x-cb', villainPos: 'BTN', pre: 'F-F-F-R2.5-F-C',
    board: 'Ks7d5c', cls: 'dry_high', suit: 'rainbow', connected: false, hmsd: false,
    size: 33, pot: 5.5, bet: 1.82, hero: 'Ad4d', heroPool: 'A_lowkick_s', family: 'dry_high_33'
  };
  for (var k in (over || {})) sp[k] = over[k];
  return sp;
}

// 充足済みの票（暗記値の確認は gaps.BASELINE_FOLD を参照し、ここに数字を固定しない）
function filledValues() {
  var v = sheet.emptyValues();
  v.f1.foldPct = gaps.BASELINE_FOLD[33];
  v.f2 = { trash: 50, hi: 20, pairPlus: 30 };
  v.f3 = { noDraw: true, drawRanks: [], shiftPct: 0, examples: [] };
  v.f4 = { pureAirPct: 50, enough: true, foldList: ['J2o', 'T5o', 'Q7o'], nextLayer: [] };
  v.f5 = { bdfd: true, bdsd: true, gut: false, oesd: false, kickerNote: '', position: 'edge', action: 'fold', confidence: 80 };
  return v;
}

function mockEntry(over) {
  var e = {
    id: 'e_test', mode: 'drill', tempo: 'slow', spot: mockSpot(), sheet: filledValues(), hints: [],
    commit: { order: ['f1', 'f2', 'f3', 'f4', 'f5'], fieldTimes: { f1: 1, f2: 2, f3: 3, f4: 4, f5: 5 }, elapsedMs: 61000, confidence: 80 },
    truth: null, selfScore: null, gap: null
  };
  for (var k in (over || {})) e[k] = over[k];
  return e;
}

/** localStorage スタブ（他テストが残した pd_state_v1 に依存しないよう、run の冒頭で空のものを入れる） */
function makeStub() {
  var data = {};
  var stub = {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, val) { data[key] = String(val); },
    removeItem: function (key) { delete data[key]; },
    clear: function () { throw new Error('localStorage.clear() を呼んではいけない'); },
    key: function (i) { return Object.keys(data)[i] || null; },
    _data: data
  };
  Object.defineProperty(stub, 'length', { get: function () { return Object.keys(data).length; } });
  return stub;
}

function installStub(value) {
  Object.defineProperty(globalThis, 'localStorage', { value: value, configurable: true, writable: true });
}

function ctxWith(entry, over) {
  var st = store.loadState();
  var c = {
    state: st, log: [], view: 'truth', mode: 'drill', tempo: 'slow', reason: 'random',
    spot: entry ? entry.spot : null, fields: sheet.buildSheet([], 'slow'), sheet: entry ? entry.sheet : sheet.emptyValues(),
    hints: [], startedAt: 1, timer: null, pairNext: null, entry: entry, judgeState: 'nokey',
    go: function () {}, commit: function () {}, saveOutcome: function () {}, next: function () {}, toast: function () {}
  };
  for (var k in (over || {})) c[k] = over[k];
  return c;
}

function attrOf(html, re) {
  var m = html.match(re);
  return m ? m[1] : null;
}

module.exports = {
  name: 'ui-truth（PD.ui.truth の純粋部分）',
  run: function (assert) {
    // 他テスト（ui-settings 等）が localStorage スタブに残した設定（wizardBfacing:'ok' 等）に依存しない
    installStub(makeStub());
    store.resetAll();
    assert.strictEqual(store.loadState().settings.wizardBfacing, 'unknown', '既定の state から始める');
    // アプリ判定（PD.localjudge）は前半では「判定なし」のスタブにし、従来の Wizard 必須の挙動を検証する。末尾で本物に戻す
    var PDg = globalThis.PD;
    var realLJ = PDg.localjudge;
    PDg.localjudge = { judge: function () { return null; } };
    try {

    // ---- require と公開 API：document 無しで読み込め、html(ctx) が文字列を返す ----
    assert.strictEqual(typeof truth.render, 'function');
    assert.strictEqual(typeof truth.html, 'function');
    assert.strictEqual(typeof truth._pure, 'object');
    assert.strictEqual(truth.render(null, ctxWith(mockEntry())), undefined, 'render(null, ctx) は例外を出さない');

    // ---- entry 無し：案内カード（コミット前に真値へ入れない）----
    var hb = truth.html(ctxWith(null));
    assert.strictEqual(typeof hb, 'string');
    assert.ok(hb.indexOf('data-role="truth-blocked"') >= 0, 'entry 無しは案内カード');
    assert.ok(hb.indexOf('data-role="truth-view"') < 0);
    assert.ok(hb.indexOf('gtowizard') < 0, 'コミット前に Wizard リンクを出さない');
    assert.strictEqual(typeof truth.html(), 'string', 'ctx 無しでも文字列');

    // ---- 通常：封印票ヘッダに cls ラベル、Wizard 主（bbfacing・実機確認済 R1.8）／副（cb）----
    var ctx = ctxWith(mockEntry());
    var h = truth.html(ctx);
    assert.strictEqual(typeof h, 'string');
    assert.ok(h.indexOf('data-role="truth-view"') >= 0);
    assert.ok(/<h2 class="pd-truth-cls" data-role="cls">ドライ・ハイカード・レインボー<\/h2>/.test(h), 'cls ラベルを初表示');
    assert.ok(h.indexOf('確定済み') >= 0);
    assert.ok(h.indexOf('Ks7d5c') >= 0 && h.indexOf('Ad4d') >= 0);
    var mainHref = attrOf(h, /data-wizard="main" data-node="bbfacing" href="([^"]+)"/);
    assert.ok(mainHref, '主リンクは bbfacing（33/50 は実機確認済）');
    assert.strictEqual(mainHref,
      'https://app.gtowizard.com/solutions?gametype=Cash6m50zGeneral&amp;depth=100&amp;soltab=strategy&amp;preflop_actions=F-F-F-R2.5-F-C&amp;flop_actions=X-R1.8&amp;history_spot=8&amp;board=Ks7d5c',
      'href は実機確認した形式（& はエスケープ）');
    assert.ok(/data-wizard="main"[^>]*target="_blank" rel="noopener"/.test(h), '新規タブ・noopener');
    var subHref = attrOf(h, /data-wizard="sub" data-node="cb" href="([^"]+)"/);
    assert.ok(subHref && subHref.indexOf('flop_actions=X&amp;history_spot=7') >= 0, '副は cb ノード');
    assert.ok(/data-wizard="main"[\s\S]*?確認済/.test(h), '主リンクに確認済タグ');
    // ng を記録した場合は cb が主に戻る
    var ctxNg = ctxWith(mockEntry());
    ctxNg.state.settings.wizardBfacing = 'ng';
    var hNg = truth.html(ctxNg);
    assert.ok(attrOf(hNg, /data-wizard="main" data-node="cb" href="([^"]+)"/), 'ng 記録時は主リンクが cb');

    // ---- settings.wizardBfacing==='ok' → bbfacing が主。33/50 は桁設定に関わらず実ノード表記 R1.8 ----
    var ctxOk = ctxWith(mockEntry());
    ctxOk.state.settings.wizardBfacing = 'ok';
    ctxOk.state.settings.wizardBetDecimals = 2;
    var hOk = truth.html(ctxOk);
    var mainOk = attrOf(hOk, /data-wizard="main" data-node="bbfacing" href="([^"]+)"/);
    assert.ok(mainOk && mainOk.indexOf('X-R1.8&amp;') >= 0, 'ok 設定で bbfacing が主、実ノード表記 R1.8');
    assert.ok(/data-wizard="sub" data-node="cb"/.test(hOk));

    // ---- 真値未入力：保存バーは未入力・ボタン disabled ----
    assert.ok(/data-role="save-msg"[^>]*data-ok="0">未入力：正解・自己採点（残り 4 項目）/.test(h), '未入力の内訳');
    assert.ok(/data-act="save" disabled>/.test(h), '保存ボタン disabled');
    assert.ok(h.indexOf('data-role="hero-sum">自分のハンドの合計 —') >= 0);
    assert.ok(/data-role="truth-msg" aria-live="polite"><\/p>/.test(h), '触っていなければ未充足メッセージは空');

    // ---- 自己採点：○候補（暗記値基準）と真値差（参考）、合計 ----
    assert.ok(/data-score="sizeFold" data-val="2" aria-pressed="false" data-cand="1"/.test(h), '①＝暗記値 → サイズ2候補');
    assert.ok(h.indexOf('正解との差：—（正解が未入力）') >= 0);
    assert.ok(h.indexOf('data-role="cand-action">正解（自分のハンドのフォールド%）を入れると、候補が出ます。') >= 0);
    assert.ok(h.indexOf('data-role="self-total">—/10') >= 0);
    assert.ok(h.indexOf('入力順 ①→②→③→④→⑤') >= 0);

    // ---- Claude ブロック：キー無しは案内文 ----
    assert.ok(/data-role="claude" data-state="nokey"/.test(h));
    assert.ok(h.indexOf('data-role="claude-nokey"') >= 0, 'キー無し案内');
    assert.ok(h.indexOf('data-act="judge"') < 0, 'キー無しでは採点ボタンを出さない');

    // ---- 事後検算：④が非単調（J2o→T5o→Q7o）なら rank 注記なし、⑤の2枚チェックは一致 ----
    assert.ok(h.indexOf('data-role="post"') >= 0);
    assert.ok(h.indexOf('<li data-kind="rank">') < 0, '④ J2o→T5o→Q7o は非単調 → 注記なし');
    assert.ok(h.indexOf('<li data-kind="hero">') < 0, '⑤ bdfd/bdsd 一致なら差分なし');
    assert.ok(/<li data-kind="ok">/.test(h), '注記が無ければ「差分なし」');

    // ---- 型：手がかり無しなら none（初期値表示）。チップは GAP_TYPES 全件 ----
    gaps.GAP_TYPES.forEach(function (g) {
      assert.ok(h.indexOf('data-gap="' + g.id + '"') >= 0, '型チップ ' + g.id);
    });
    assert.ok(h.indexOf('data-role="gap-src">最初は「ズレなし」が選ばれています') >= 0);
    assert.strictEqual(ctx.entry.gap, 'none');

    // ---- ④が単調（Q7o→J2o→T5o）→ rank 注記、⑤の2枚チェック不一致 → hero 注記、型の初期値は手がかりから ----
    var vr = filledValues();
    vr.f4.foldList = ['Q7o', 'J2o', 'T5o'];
    vr.f5.bdfd = false; // Ad4d on Ks7d5c は BDFD 有 → 票と不一致
    var er = mockEntry({ sheet: vr });
    var hr = truth.html(ctxWith(er));
    assert.ok(/<li data-kind="rank">/.test(hr), '④ 単調 → 注記');
    assert.ok(/<li data-kind="hero">[^<]*BDFD（票：無／実際：有）/.test(hr), '⑤ の差を表示');
    assert.ok(hr.indexOf('<li data-kind="ok">') < 0);
    var expected = gaps.hintFor(er, []).suggest;
    assert.ok(expected, 'hintFor が手がかりを返す前提');
    assert.strictEqual(er.gap, expected, '初期値は hintFor の第1候補');
    assert.ok(hr.indexOf('data-role="gap-src">手がかりから選んだ型') >= 0);
    assert.ok(new RegExp('data-gap="' + expected + '" aria-pressed="true"').test(hr));
    assert.ok(hr.indexOf('<li><b>') >= 0, '手がかりの理由を列挙');

    // ---- 真値・自己採点を入れると保存できる。○候補 action、真値差 ±0 ----
    var e2 = mockEntry({
      truth: { used: true, rangeFoldPct: gaps.BASELINE_FOLD[33], heroFold: 60, heroCall: 40, heroRaise: 0, buckets: { trash: null, hi: null, pairPlus: null }, note: '<b>x</b>' },
      selfScore: { procedure: 3, sizeFold: 2, drawProtect: 4, action: 1, total: 10 }
    });
    var ctx2 = ctxWith(e2);
    var h2 = truth.html(ctx2);
    assert.ok(/data-role="save-msg"[^>]*data-ok="1">保存できます。</.test(h2), '保存できる');
    assert.ok(/data-act="save">保存する</.test(h2), '保存ボタン enabled');
    assert.ok(h2.indexOf('data-role="hero-sum">自分のハンドの合計 100%') >= 0);
    assert.ok(/data-score="action" data-val="1" aria-pressed="true" data-cand="1"/.test(h2), '⑤fold と真値 fold60 → 答え1候補');
    assert.ok(h2.indexOf('正解との差：±0 pt（参考）') >= 0);
    assert.ok(h2.indexOf('data-role="self-total">10/10') >= 0);
    assert.ok(h2.indexOf('&lt;b&gt;x&lt;/b&gt;') >= 0 && h2.indexOf('<b>x</b>') < 0, '学習者入力はエスケープ');
    assert.strictEqual(e2.gap, 'none', '手がかり無しの初期値は none');

    // ---- 真値の合計が 100±5 を外れる → 未充足表示・保存不可 ----
    var e3 = mockEntry({ truth: { used: true, rangeFoldPct: 30, heroFold: 60, heroCall: 60, heroRaise: 0, buckets: {}, note: '' } });
    var h3 = truth.html(ctxWith(e3));
    assert.ok(/pd-truth-sum pd-truth-sum-ng" data-role="hero-sum">自分のハンドの合計 120%/.test(h3));
    assert.ok(/data-role="truth-msg" aria-live="polite">入力を直してください。自分のハンドの合計が 100±5 に収まっていません（今は 120）。/.test(h3));
    assert.ok(/data-act="save" disabled>/.test(h3));

    // ---- Claude done：結果表示・自己採点と3点以上離れたら分岐カード ----
    var e4 = mockEntry({
      truth: { used: true, rangeFoldPct: 30, heroFold: 60, heroCall: 40, heroRaise: 0, buckets: {}, note: '' },
      selfScore: { procedure: 3, sizeFold: 2, drawProtect: 4, action: 1, total: 10 },
      claude: { score: 5, items: { procedure: 2, size_fold: 2, draw_protect: 0, action: 1 }, verdict: 'v', good: 'g', miss: 'm',
        fix_one_line: 'f', gap_type: 'strength_order', gap_reason: 'r', boundary_hand_named: false, villain_range_used: false }
    });
    var ctx4 = ctxWith(e4, { judgeState: 'done' });
    var h4 = truth.html(ctx4);
    assert.ok(/data-role="claude" data-state="done"/.test(h4));
    assert.ok(h4.indexOf('pd-truth-claude-score">5<small>/10</small>') >= 0);
    assert.ok(/data-role="branch-card"[\s\S]*?自己採点と Claude の採点が 5 点離れています/.test(h4), '3点差分岐');
    assert.ok(/name="scoreUsed" value="self" checked/.test(h4), '既定は自己採点');
    assert.strictEqual(e4.gap, 'strength_order', '初期値は Claude の型');
    assert.ok(h4.indexOf('data-role="gap-src">Claude が選んだ型') >= 0);
    assert.ok(/data-gap="strength_order" aria-pressed="true"/.test(h4));

    // ---- Claude error：分類ラベルと再試行 ----
    var h5 = truth.html(ctxWith(mockEntry(), { judgeState: 'error' }));
    assert.ok(/data-role="claude" data-state="error"/.test(h5));
    assert.ok(h5.indexOf('data-act="judge">もう一度試す') >= 0);
    // idle（キーあり相当）：store にキーが無い node では nokey に揃う（syncKeyState）
    var ctxIdle = ctxWith(mockEntry(), { judgeState: 'idle' });
    truth.html(ctxIdle);
    assert.strictEqual(ctxIdle.judgeState, 'nokey', 'キー無しなら idle→nokey');

    // ---- speed：スキップ可・真値無しでも保存可、自己採点未入力も可 ----
    var e6 = mockEntry({ mode: 'speed', tempo: 'speed' });
    var h6 = truth.html(ctxWith(e6, { mode: 'speed', tempo: 'speed' }));
    assert.ok(h6.indexOf('name="skip"') >= 0, '速度はスキップ欄');
    assert.ok(h6.indexOf('スピードの出題では、飛ばせます') >= 0);
    assert.ok(/data-role="save-msg"[^>]*data-ok="1">保存できます。</.test(h6), '速度は真値・自己採点無しで保存可');
    var hs = truth.html(ctxWith(mockEntry()));
    assert.ok(hs.indexOf('name="skip"') < 0, 'slow にスキップ欄は無い');

    // ---- 欄が増えましたカード（recordOutcome の先読み結果から）----
    var oc = truth._pure.outcomeCardHtml({ added: { id: 'pf_removed', gap: 'range_state' }, pending: null, retired: [], promoted: null }, mockEntry());
    assert.ok(oc.indexOf('欄が増えました') >= 0 && oc.indexOf('data-act="confirm"') >= 0);
    assert.strictEqual(truth._pure.outcomeCardHtml({ added: null, pending: null, retired: [], promoted: null }, mockEntry()), '', '何も無ければ空');

    // ---- 純粋ヘルパ ----
    assert.deepStrictEqual(truth._pure.heroSum({ heroFold: 60, heroCall: 40, heroRaise: 0 }), { text: '自分のハンドの合計 100%（100±5）', ng: false });
    assert.strictEqual(truth._pure.validateTruth({ rangeFoldPct: 30, heroFold: 50, heroCall: 50, heroRaise: 0, buckets: {} }, 'drill').ok, true);
    assert.strictEqual(truth._pure.validateTruth({ rangeFoldPct: 30, heroFold: 50, heroCall: 50, heroRaise: 0, buckets: { trash: 50 } }, 'drill').ok, false, '3バケツは3つ全てか空');
    assert.strictEqual(truth._pure.validateTruth({}, 'speed').truth.used, false, 'speed は未入力なら used:false');
    assert.strictEqual(truth._pure.saveBarState(mockEntry(), 'drill', { saved: true }).disabled, true);

    // ---- 用語：禁止語が無い（禁止語そのものをこのファイルに書かないよう連結で作る。⑫の用語 grep 対策）----
    var banned = new RegExp(['乾' + 'い', '濡' + 'れ', '高' + 'カード', '接' + '続性', '接' + '続ボード', '接' + '続した'].join('|'));
    [h, h2, h4, h6, hr].forEach(function (s) {
      assert.ok(!banned.test(s), '用語はカタカナ正典');
    });

    // ---- アプリ判定（PD.localjudge をスタブ）：カード・候補・保存条件 ----
    PDg.localjudge = { judge: function () {
      return {
        available: true, required: 30,
        f1: { ok: true, expect: 30, got: 30, diff: 0, tol: 5, pureAlpha: 25 },
        f2: { ok: false, expect: { trash: 40, hi: 20, pairPlus: 40 }, got: { trash: 50, hi: 20, pairPlus: 30 }, diff: {}, tol: 8 },
        f3: { ok: true, expect: { shiftPct: 0, ranks: [] }, got: { shiftPct: 0, ranks: [], noDraw: true }, missingRanks: [], extraRanks: [], tol: 6 },
        f4: { ok: false, expect: { pureAir: 35, enough: true }, got: { pureAirPct: 50, enough: 'yes', foldList: ['J2o'] }, tol: 8,
          invalid: [{ hand: 'J2o', why: 'コールレンジに居ない' }], orderOk: true, listJudged: true,
          solved: { fold: 38.4, call: 56.6, raise: 5, cats: [{ cat: 'rest', label: '残り（Q以下）', share: 30, fold: 70 }, { cat: 'aHigh', label: 'Aハイ', share: 10, fold: 20 }] } },
        f5: { judged: true, ok: true, predicted: { position: 'in', action: 'fold', state: 'F', mixed: false, percentile: null, cat: 'aHigh' }, got: { position: 'edge', action: 'fold' }, note: '自分のソルバーで解いた解です' },
        source: 'solved',
        stats: { total: 1 }, summary: { okCount: 3, total: 5, score: { size_fold: 2, draw_protect: 4, action: 1 } }
      };
    } };
    var ctxL = ctxWith(mockEntry());
    var hL = truth.html(ctxL);
    assert.ok(hL.indexOf('アプリ判定') >= 0 && hL.indexOf('3/5') >= 0, 'アプリ判定カードと ○ の数');
    assert.strictEqual((hL.match(/pd-truth-local-row" data-ok="1"/g) || []).length, 3, '○ の行が3つ');
    assert.ok(hL.indexOf('J2o（コールレンジに居ない）') >= 0, '④の無効な手を表示');
    assert.ok(hL.indexOf('解では全体の 38.4% がフォールドします。区分ごとのフォールド率：残り（Q以下） 70%・Aハイ 20%。') >= 0, '④：解の全体と区分ごとのフォールド率');
    assert.ok(hL.indexOf('解：フォールドするハンドの中・フォールド') >= 0, '⑤：解の答え');
    assert.ok(hL.indexOf('自分のソルバーで解いた解です。') >= 0);
    assert.ok(hL.indexOf('並びが弱い順') < 0, '並びの行は出さない');
    assert.ok(hL.indexOf('④ フォールドするハンドをハンド名で挙げる') >= 0);
    assert.ok(hL.indexOf('①〜③と④のエアーの量は、レンジ表からの計算です。④のハンド名と⑤は、自分のソルバーで解いた解で採点しています。') >= 0);
    assert.ok(hL.indexOf('Wizard で検算する（任意）') >= 0, 'Wizard は任意に格下げ');
    assert.ok(/data-role="save-msg"[^>]*data-ok="0">未入力：自己採点（残り 4 項目）/.test(hL), '真値は必須でなくなる');
    assert.ok(/data-score="drawProtect" data-val="4" aria-pressed="false" data-cand="1"/.test(hL), 'アプリ判定から drawProtect の候補');
    assert.ok(/data-score="action" data-val="1" aria-pressed="false" data-cand="1"/.test(hL), 'アプリ判定から action の候補');
    assert.ok(ctxL.entry.local && ctxL.entry.local.available === true && ctxL.entry.local.stats === undefined, 'entry.local に stats 抜きで残る');
    // 混合（f／k）：境界・混合の表示と、候補の文
    var lvBase = PDg.localjudge.judge();
    PDg.localjudge = { judge: function () {
      var v = JSON.parse(JSON.stringify(lvBase));
      v.f5.predicted = { position: 'edge', action: 'fold', state: 'f', mixed: true, percentile: null, cat: 'aHigh' };
      return v;
    } };
    var hM = truth.html(ctxWith(mockEntry()));
    assert.ok(hM.indexOf('解：境界・混合（フォールドとコールのどちらも正解）') >= 0, '混合の表示');
    var candM = truth._pure.candidates(mockEntry({ sheet: { f5: { action: 'call' } } }));
    assert.ok(candM.action.text.indexOf('解では、フォールドとコールのどちらもあります（Wizard を見たら、そちらを優先します）。') >= 0, candM.action.text);
    // 解が無い：判定なし（印は —）、④は「判定していません」、見出しは 4 問中
    PDg.localjudge = { judge: function () {
      var v = JSON.parse(JSON.stringify(lvBase));
      v.f4.listJudged = false; v.f4.solved = null;
      v.f5 = { judged: false, ok: null, predicted: null, got: { position: 'in', action: 'fold' }, positionOk: null, note: 'このボード・サイズの解はまだありません' };
      v.source = 'none'; v.summary.okCount = 2; v.summary.total = 4;
      return v;
    } };
    var ctxN = ctxWith(mockEntry());
    var hN = truth.html(ctxN);
    assert.ok(hN.indexOf('2/4') >= 0, '見出しは 2/4');
    assert.ok(hN.indexOf('このボード・サイズの解はまだ無いので、ハンド名は判定していません。') >= 0);
    assert.ok(hN.indexOf('このボード・サイズの解はまだありません。下の Wizard で確かめてください。') >= 0);
    assert.ok(hN.indexOf('④のハンド名と⑤は、このボード・サイズの解がまだ無いので判定していません。') >= 0);
    assert.ok(/data-ok=""[^>]*><span class="pd-truth-local-mark" aria-hidden="true">—<\/span>/.test(hN), '判定なしの印は —');
    var candN = truth._pure.candidates(mockEntry({ sheet: { f5: { action: 'fold' } } }));
    assert.ok(candN.action.cand === null && candN.action.text.indexOf('正解（自分のハンドのフォールド%）を入れると、候補が出ます。') >= 0, candN.action.text);
    // 解の読み込み前に作った判定はキャッシュしたままにしない
    var calls = 0;
    var loadedN = 0;
    var prevSolved = PDg.solved;
    PDg.solved = { loadedCount: function () { return loadedN; } };
    PDg.localjudge = { judge: function () { calls++; return { available: true, required: 30, f1: {}, f2: {}, f3: {}, f4: {}, f5: {}, summary: { okCount: 0, total: 4, score: {} } }; } };
    var eC = mockEntry();
    truth._pure.candidates(eC); truth._pure.candidates(eC);
    assert.strictEqual(calls, 1, '読み込み前は、同じ判定を使い回す');
    loadedN = 3;
    truth._pure.candidates(eC);
    assert.strictEqual(calls, 2, '読み込みが終わったら、判定し直す');
    truth._pure.candidates(eC); truth._pure.candidates(eC);
    assert.strictEqual(calls, 2, '読み込み後に判定し直したものは、キャッシュする');
    if (prevSolved === undefined) delete PDg.solved; else PDg.solved = prevSolved;
    // レンジ未入力（available:false）：案内カードと、真値が再び必須
    PDg.localjudge = { judge: function () { return { available: false, reason: 'レンジ表が未入力' }; } };
    var hU = truth.html(ctxWith(mockEntry()));
    assert.ok(hU.indexOf('設定でレンジ表を埋める') >= 0, 'レンジ未入力の案内');
    assert.ok(/data-role="save-msg"[^>]*data-ok="0">未入力：正解・/.test(hU), 'レンジ未入力なら真値は必須のまま');
    } finally {
      if (realLJ === undefined) { delete PDg.localjudge; } else { PDg.localjudge = realLJ; }
    }
  }
};
