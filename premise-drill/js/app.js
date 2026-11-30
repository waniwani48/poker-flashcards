// premise-drill: PD.app（T0 骨格 → T14a で完成）。
// ルータ（view 名 → PD.ui[view].render(root, ctx)）と Ctx の器、状態機械 home→drill→truth→home。
//   init         : state / log を store から読み、ナビを結線して home へ
//   go(view)     : 遷移前に ctx.timer?.stop()。body[data-view] を更新して描画
//   start(...)   : 出題を開始（sheet を buildSheet で組み、票を空にする）。speed は 'speed'、それ以外は 'drill' へ
//   commit()     : 票を凍結し LogEntry を作る（_ts → commit.fieldTimes、postCheck に PD.cards を注入）→ truth へ
//   saveOutcome(): mode!=='speed' なら gaps.recordOutcome → store.saveState。全 mode で store.appendLog → home
//   next()       : gen.nextSpot → start（slow・drill）。解の読み込み中は最長3秒待ってから出題（Promise を返す）
// 純粋ロジック（commit / saveOutcome / next）は document 無しでも動く（node の静的スモークで検証）。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
PD.ui = PD.ui || {};

PD.app = (function () {
  'use strict';

  var VIEWS = ['home', 'drill', 'truth', 'map', 'settings', 'speed', 'import', 'review', 'memo', 'guide', 'est'];
  var TOAST_MS = 2400;
  var SAVE_FAIL_MSG = '保存できませんでした。エクスポートしてから、古い記録を整理してください。';
  var BASE_FIELDS = ['f1', 'f2', 'f3', 'f4', 'f5'];

  function has(obj, fn) { return !!obj && typeof obj[fn] === 'function'; }

  function esc(s) {
    return has(PD.util, 'esc') ? PD.util.esc(s) : String(s == null ? '' : s);
  }

  /** 記録の時刻（UTC の ISO 文字列）→ ローカル日付。PD.util.dateOf が無ければ自前で変換 */
  function dateOfAt(at) {
    if (has(PD.util, 'dateOf')) return PD.util.dateOf(at);
    var t = Date.parse(String(at || ''));
    if (isNaN(t)) return String(at || '').slice(0, 10);
    var d = new Date(t);
    var m = String(d.getMonth() + 1), day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
  }

  function todayStr() {
    if (has(PD.util, 'today')) return PD.util.today();
    var d = new Date();
    var m = String(d.getMonth() + 1), day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
  }

  function newId(prefix) {
    if (has(PD.util, 'id')) return PD.util.id(prefix);
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function clone(x) {
    if (x === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(x)); } catch (e) { return x; }
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  /** store が無い環境向けの最小 State。正規の既定は PD.store.defaultState / loadState */
  function fallbackState() {
    if (has(PD.store, 'defaultState')) return PD.store.defaultState();
    return {
      version: 1,
      stage: 1,
      settings: {
        wizardNode: 'cb',
        wizardBfacing: 'unknown',
        wizardBetDecimals: 1,
        sizes: [33, 50],
        extraFields: [],
        pendingExtra: [],
        speedUnlockedAt: null,
        estAutoNext: true,
        vibrate: true
      },
      recurrence: {},
      familyStats: {},
      counters: { committed: 0, live: 0, speed: 0, liveToday: { date: todayStr(), n: 0 }, streak: { n: 0, last: null, best: 0 } }
    };
  }

  /** sheet が無い環境向けの最小 SheetValues。正規の既定は PD.sheet.emptyValues */
  function emptySheet() {
    if (has(PD.sheet, 'emptyValues')) return PD.sheet.emptyValues();
    return { f1: {}, f2: {}, f3: {}, f4: {}, f5: {}, extra: {}, _ts: {} };
  }

  /** 有効な追加欄（enabled かつ未退役）の slot id */
  function activeExtraIds(state) {
    var list = (state && state.settings && state.settings.extraFields) || [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (x && x.enabled && !x.retiredAt && x.id) out.push(x.id);
    }
    return out;
  }

  // ---- Ctx（SPEC ⑫ typedef の全項目。UI はここ以外の状態を持たない） ----
  var ctx = {
    state: null,
    log: [],
    view: 'home',
    mode: null,          // 'drill'|'speed'|'live'|null
    tempo: 'slow',       // 'slow'|'normal'|'speed'
    reason: null,        // 'srs'|'random'|'stable'|'manual'|null
    spot: null,
    fields: [],
    sheet: null,
    hints: [],
    startedAt: null,
    timer: null,         // { stop() } speed のみ
    pairNext: null,      // Phase C 用に予約。A/B では常に null
    entry: null,
    judgeState: 'nokey', // 'nokey'|'idle'|'loading'|'error'|'done'
    live: null,          // Phase B（Import）が入れる { villainPos, myAction, memo }。A では null
    lastOutcome: null,   // 直前の saveOutcome の recordOutcome 結果（added 等）。UI の「欄が増えました」表示用
    memo: null,          // 暗記レーン（Memo）が使う { state, items, idx, phase, input, result }。home 以外では go で保持
    // メソッドは PD.app に委譲
    go: function (view) { return PD.app.go(view); },
    commit: function (opts) { return PD.app.commit(opts); },
    saveOutcome: function () { return PD.app.saveOutcome(); },
    next: function () { return PD.app.next(); },
    toast: function (msg) { return PD.app.toast(msg); },
    memoStart: function () { return PD.app.memoStart(); },
    memoAnswer: function (input) { return PD.app.memoAnswer(input); },
    memoGrade: function (ok) { return PD.app.memoGrade(ok); },
    memoNext: function () { return PD.app.memoNext(); },
    memoPick: function (v) { return PD.app.memoPick(v); },
    memoFinish: function () { return PD.app.memoFinish(); },
    flagHold: function () { return PD.app.flagHold(); },   // 「調べたら違った」を押したとき（自動で次へ進むタイマーを止める）
    est: null,           // 見積もり練習の { phase:'setup'|'ask'|'reveal'|'done', mode:'count'|'rank'|'bet', sel, items, idx, results, shownAt, result }（mode＝内訳当て／フォールド判断／ベット判断。フォールド判断は 'rank' の名前のまま記録に残る）
    estOpen: function (mode) { return PD.app.estOpen(mode); },
    estSelect: function (sel) { return PD.app.estSelect(sel); },
    estMode: function (mode) { return PD.app.estMode(mode); },
    estStart: function (sel, filter, mode) { return PD.app.estStart(sel, filter, mode); },
    estMapSit: 'all',    // 弱点タブの「見積もりの地図」のシチュエーション絞り込み（'all' か id）
    estPick: function (v) { return PD.app.estPick(v); },
    estNext: function () { return PD.app.estNext(); },
    guideFirst: false,
    guideOpen: null,     // 読むタブで開いている記事の id（null＝一覧）。go('guide') で一覧に戻る
    guideOpenItem: function (id) { return PD.app.guideOpen(id); },
    estQuick: function (mode) { return PD.app.estQuick(mode); },
    guideSeen: function () { return PD.app.guideSeen(); }
  };

  function rootEl() {
    return (typeof document !== 'undefined') ? document.getElementById('pd-root') : null;
  }

  function renderUnimplemented(el, view) {
    el.innerHTML =
      '<section class="pd-card pd-unimpl">' +
        '<h2>まだ使えません</h2>' +
        '<p class="pd-mute">「' + esc(view) + '」の画面はまだ使えません。</p>' +
        '<p><button type="button" class="pd-btn pd-btn-ghost" data-go="home">ホームに戻る</button></p>' +
      '</section>';
  }

  /** 解放条件を初めて満たしたら speedUnlockedAt を記録する（Home のカードは1回だけ出る） */
  function markSpeedUnlock() {
    var st = ctx.state;
    if (!st || !st.settings || st.settings.speedUnlockedAt) return;
    if (!has(PD.gaps, 'speedUnlocked')) return;
    var info;
    try { info = PD.gaps.speedUnlocked(st, ctx.log); } catch (e) { return; }
    if (!info || !info.ok) return;
    st.settings.speedUnlockedAt = new Date().toISOString();
    if (has(PD.store, 'saveState')) PD.store.saveState(st);
  }

  // ---- 下タブ（練習／弱点／読む／設定） ----

  /** view（と進行状態）から、下タブを出すかと現在地を決める（純粋）。
   *  練習の最中（drill／truth／speed／import／review、暗記の出題中〜終了、見積もりの出題中〜終了）は出さない。
   *  暗記は出題が0件の案内画面だけ、見積もりは開始前（setup）だけ出す。 */
  function tabState(view) {
    var v = view || ctx.view;
    var visible = false;
    var current = null;
    if (v === 'home') { visible = true; current = 'home'; }
    else if (v === 'map' || v === 'guide' || v === 'settings') { visible = true; current = v; }
    else if (v === 'est') { visible = !!(ctx.est && ctx.est.phase === 'setup'); current = 'home'; }
    else if (v === 'memo') { visible = !!(ctx.memo && Array.isArray(ctx.memo.items) && ctx.memo.items.length === 0); current = 'home'; }
    return { visible: visible, current: visible ? current : null };
  }

  /** 連続日数（今日か昨日まで続いていれば n、それ以外は 0） */
  function streakDays() {
    var s = ctx.state && ctx.state.counters && ctx.state.counters.streak;
    var n = s ? Number(s.n) || 0 : 0;
    if (!n) return 0;
    var today = todayStr();
    return (s.last === today || s.last === prevDayStr(today)) ? n : 0;
  }

  /** 下タブの表示・現在地、ヘッダーの「連続 N 日」を DOM に反映（document 無しなら何もしない） */
  function updateChrome() {
    if (typeof document === 'undefined' || !document.body) return;
    var ts = tabState(ctx.view);
    document.body.setAttribute('data-tabs', ts.visible ? 'on' : 'off');
    var tabs = document.querySelectorAll ? document.querySelectorAll('.pd-tab') : [];
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].getAttribute('data-tab') === ts.current) tabs[i].setAttribute('aria-current', 'page');
      else tabs[i].removeAttribute('aria-current');
    }
    var el = document.getElementById('pd-streak');
    if (el) {
      var n = streakDays();
      if (n) { el.textContent = '連続 ' + n + ' 日'; el.hidden = false; }
      else { el.textContent = ''; el.hidden = true; }
    }
  }

  // ---- ルータ ----
  function go(view, keepGuide) {
    clearMemoTimer();
    if (ctx.timer && typeof ctx.timer.stop === 'function') {
      try { ctx.timer.stop(); } catch (e) { /* 停止失敗は無視 */ }
    }
    ctx.timer = null;
    ctx.view = VIEWS.indexOf(view) >= 0 ? view : 'home';
    if (ctx.view !== 'guide' || !keepGuide) ctx.guideOpen = null;
    if (ctx.view !== 'guide' && ctx.guideFirst) guideSeen();

    if (typeof document !== 'undefined' && document.body) {
      document.body.setAttribute('data-view', ctx.view);
    }
    updateChrome();
    var el = rootEl();
    if (!el) return;
    // 各 UI の render は root に listener を足すので、再描画のたびに積み重ならないよう空の同一ノードへ差し替える
    // （トグル系の操作が2回発火して打ち消し合うのを防ぐ）
    if (el.parentNode && typeof el.cloneNode === 'function') {
      var fresh = el.cloneNode(false);
      el.parentNode.replaceChild(fresh, el);
      el = fresh;
    }

    var ui = PD.ui[ctx.view];
    if (ui && typeof ui.render === 'function') {
      ui.render(el, ctx);
    } else {
      renderUnimplemented(el, ctx.view);
    }
    if (ctx.view === 'home') markSpeedUnlock();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try { window.scrollTo(0, 0); } catch (e) { /* 一部環境で未対応 */ }
    }
  }

  /** data-go="<view>" を持つ要素のクリックで遷移（全 UI 共通のナビ） */
  function bindNav() {
    if (typeof document === 'undefined') return;
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var fb = t.closest('[data-act="feedback"]');
      if (fb) { ev.preventDefault(); openFeedback(); return; }
      var a = t.closest('[data-go]');
      if (!a) return;
      ev.preventDefault();
      go(a.getAttribute('data-go'));
    });
  }

  // ---- 開発コメント（✎）：どの画面からでも一言書き残す。設定からまとめてコピー ----
  function feedbackCtxInfo() {
    var sp = (ctx.entry && ctx.entry.spot) || ctx.spot || null;
    var card = null;
    if (ctx.view === 'memo' && ctx.memo && Array.isArray(ctx.memo.items)) {
      var it = ctx.memo.items[ctx.memo.idx];
      card = (it && it.card && it.card.id) || null;
    }
    return { view: ctx.view, board: sp ? sp.board : null, hero: sp ? sp.hero : null, card: card };
  }

  function openFeedback() {
    if (typeof document === 'undefined') return;
    if (document.querySelector('.pd-fb-overlay')) return;
    var ov = document.createElement('div');
    ov.className = 'pd-fb-overlay';
    ov.innerHTML =
      '<div class="pd-fb-sheet pd-card" role="dialog" aria-label="開発コメント">' +
        '<h2>開発コメント</h2>' +
        '<p class="pd-small pd-mute">気づいた不具合、分かりにくい所、欲しい機能を一言書いてください。画面とボードは自動で付きます。設定の「開発コメント」からまとめてコピーし、Claude に貼ると、修正に回せます。</p>' +
        '<textarea class="pd-input pd-fb-text" rows="4" placeholder="例：③の文言が分かりにくい"></textarea>' +
        '<div class="pd-fb-btns">' +
          '<button type="button" class="pd-btn pd-btn-ghost" data-fb="cancel">やめる</button>' +
          '<button type="button" class="pd-btn pd-btn-primary" data-fb="save">保存する</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    var ta = ov.querySelector('.pd-fb-text');
    if (ta) ta.focus();
    ov.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t === ov) { ov.remove(); return; }
      if (!t || typeof t.closest !== 'function') return;
      var b = t.closest('[data-fb]');
      if (!b) return;
      if (b.getAttribute('data-fb') === 'save') {
        var r = has(PD.store, 'addFeedback') ? PD.store.addFeedback(ta ? ta.value : '', feedbackCtxInfo()) : { ok: false };
        if (!r.ok) { toast(r.msg || '保存できませんでした。もう一度試してください。'); return; }
        toast('コメントを保存しました。設定からまとめてコピーできます。');
      }
      ov.remove();
    });
  }

  // ---- ライフサイクル ----
  function reload() {
    ctx.state = has(PD.store, 'loadState') ? PD.store.loadState() : fallbackState();
    ctx.log = has(PD.store, 'loadLog') ? (PD.store.loadLog() || []) : [];
    var hasKey = has(PD.store, 'getApiKey') && !!PD.store.getApiKey();
    if (!hasKey) ctx.judgeState = 'nokey';
    else if (ctx.judgeState === 'nokey') ctx.judgeState = 'idle';
  }

  function clearDrill() {
    ctx.spot = null;
    ctx.mode = null;
    ctx.reason = null;
    ctx.fields = [];
    ctx.sheet = emptySheet();
    ctx.hints = [];
    ctx.startedAt = null;
    ctx.entry = null;
    ctx.pairNext = null;
    ctx.live = null;
  }

  /** 「はじめに」を見た印（state.settings.guideSeenAt）。初回起動だけ自動表示する */
  function guideSeen() {
    ctx.guideFirst = false;
    var st = ctx.state;
    if (!st || !st.settings) return;
    if (!st.settings.guideSeenAt) {
      st.settings.guideSeenAt = new Date().toISOString();
      if (has(PD.store, 'saveState')) PD.store.saveState(st);
    }
  }

  /** 読むタブで記事を開く（既読にする）。id が不正なら一覧 */
  function guideOpen(id) {
    var g = PD.ui && PD.ui.guide;
    var ok = g && (typeof g.canOpen === 'function' ? g.canOpen(id) : (typeof g.hasId === 'function' && g.hasId(id)));
    if (!id || !ok) { go('guide'); return; }
    if (typeof g.markRead === 'function') g.markRead(id);
    ctx.guideOpen = id;
    go('guide', true);
  }

  /** 講座ノートの鍵を、保存済みの鍵で開き直す。終わって「読む」の一覧を見ていたら描き直す。失敗は何も出さない */
  function restoreNotes() {
    var n = PD.notes;
    if (!n || typeof n.available !== 'function' || !n.available() || typeof n.restore !== 'function') return;
    var p;
    try { p = n.restore(); } catch (e) { return; }
    if (!p || typeof p.then !== 'function') return;
    p.then(function (ok) {
      if (ok && ctx.view === 'guide' && !ctx.guideOpen) go('guide');
    }).catch(function () { /* 何も出さない */ });
  }

  /** 追加レンジ（PD.rangesX）を保存済みの鍵で取り込む。成功したら home／est（開始画面だけ）／map を描き直す。出題中は描き直さない */
  function restoreRanges() {
    var x = PD.rangesX;
    if (!x || typeof x.available !== 'function' || !x.available() || typeof x.restore !== 'function') return;
    var p;
    try { p = x.restore(); } catch (e) { return; }
    if (!p || typeof p.then !== 'function') return;
    p.then(function (ok) {
      if (!ok) return;
      var v = ctx.view;
      var memoIdle = !ctx.memo || !Array.isArray(ctx.memo.items) || !ctx.memo.items.length;
      if (v === 'home' || v === 'map' || (v === 'memo' && memoIdle) || (v === 'est' && ctx.est && ctx.est.phase === 'setup')) go(v);
      loadSolvedEnc(); // 追加レンジが入ったので、暗号化された解の場面も読む（読めたら描き直す）
    }).catch(function () { /* 何も出さない */ });
  }

  /** 偏りカード（PD.biasX）を保存済みの鍵で取り込む。成功したら home（と暗記の開始前）を描き直す。出題中は描き直さない */
  function restoreBias() {
    var x = PD.biasX;
    if (!x || typeof x.available !== 'function' || !x.available() || typeof x.restore !== 'function') return;
    var p;
    try { p = x.restore(); } catch (e) { return; }
    if (!p || typeof p.then !== 'function') return;
    p.then(function (ok) {
      if (!ok) return;
      var v = ctx.view;
      var idle = !ctx.memo || !Array.isArray(ctx.memo.items) || !ctx.memo.items.length;
      if (v === 'home' || (v === 'memo' && idle)) go(v);
    }).catch(function () { /* 何も出さない */ });
  }

  function init() {
    reload();
    clearDrill();
    bindNav();
    restoreNotes();
    restoreRanges();
    restoreBias();
    loadSolved();
    var seen = !!(ctx.state && ctx.state.settings && ctx.state.settings.guideSeenAt);
    var hasLog = Array.isArray(ctx.log) && ctx.log.length > 0;
    if (!seen && !hasLog && PD.ui.guide && typeof PD.ui.guide.render === 'function') {
      ctx.guideFirst = true;
      // 初回は「使い方」の最初の項目を開く
      guideOpen(typeof PD.ui.guide.firstId === 'function' ? PD.ui.guide.firstId() : null);
      return;
    }
    go('home');
  }

  /** 出題を開始して Drill（speed は Speed 画面）へ */
  function start(spot, mode, tempo, reason) {
    ctx.spot = spot || null;
    ctx.mode = mode || 'drill';
    ctx.tempo = tempo || 'slow';
    ctx.reason = reason || null;
    ctx.fields = has(PD.sheet, 'buildSheet') ? PD.sheet.buildSheet(activeExtraIds(ctx.state), ctx.tempo) : [];
    ctx.sheet = emptySheet();
    ctx.hints = [];
    ctx.startedAt = Date.now();
    ctx.entry = null;
    ctx.pairNext = null;
    ctx.lastOutcome = null;
    if (ctx.mode !== 'live') ctx.live = null;
    ctx.judgeState = (ctx.judgeState === 'nokey') ? 'nokey' : 'idle';
    go(ctx.mode === 'speed' ? 'speed' : 'drill');
  }

  // ---- コミット：票の凍結と LogEntry の作成 ----

  /** 完了時刻（_ts）の昇順に欄 id を並べる（未完了の欄は含めない） */
  function orderOf(fields, ts) {
    var ids = [];
    var i;
    for (i = 0; i < fields.length; i++) {
      var id = fields[i] && fields[i].id;
      if (id && isNum(ts[id])) ids.push(id);
    }
    if (!ids.length) {
      for (var k in ts) if (Object.prototype.hasOwnProperty.call(ts, k) && isNum(ts[k])) ids.push(k);
    }
    ids.sort(function (a, b) { return ts[a] - ts[b]; });
    return ids;
  }

  /**
   * commit(opts?) -> LogEntry|null
   *   opts.timedOut（speed のタイムアップ）。未充足でも speed なら incomplete:true で封印する。
   *   slow/normal/live は canCommit ok のときだけ封印する（UI 側でも弾いているが防御）。
   */
  function commit(opts) {
    opts = opts || {};
    if (!ctx.spot || !ctx.sheet) {
      toast('出題がありません。');
      return null;
    }
    var S = PD.sheet;
    var fields = Array.isArray(ctx.fields) ? ctx.fields : [];
    var cc = has(S, 'canCommit') ? S.canCommit(fields, ctx.sheet, ctx.spot) : { ok: true, missing: [] };
    var timedOut = opts.timedOut === true;
    if (!cc.ok && !timedOut && ctx.tempo !== 'speed') {
      toast('入力が足りない欄：' + cc.missing.join('、') + '。');
      return null;
    }

    var now = Date.now();
    var startedAt = isNum(ctx.startedAt) ? ctx.startedAt : now;
    var ts = (ctx.sheet && ctx.sheet._ts) || {};
    var fieldTimes = {};
    var i;
    for (i = 0; i < fields.length; i++) {
      var fid = fields[i] && fields[i].id;
      if (fid && isNum(ts[fid])) fieldTimes[fid] = ts[fid];
    }
    // 票の凍結（深いコピー）。_ts は commit.fieldTimes に転記したので票側からは外す
    var sheet = clone(ctx.sheet) || {};
    delete sheet._ts;
    for (i = 0; i < BASE_FIELDS.length; i++) if (!sheet[BASE_FIELDS[i]]) sheet[BASE_FIELDS[i]] = {};
    if (!sheet.extra) sheet.extra = {};

    var f5 = sheet.f5 || {};
    var confidence = isNum(f5.confidence) ? f5.confidence : null;
    if (confidence !== null && has(S, 'confidenceCap')) {
      var cap = S.confidenceCap(ctx.hints);
      if (confidence > cap) confidence = cap;
    }

    var postCheck = null;
    if (has(S, 'postCheck')) {
      try { postCheck = S.postCheck(sheet, ctx.spot, PD.cards || {}); } catch (e) { postCheck = null; }
    }

    var entry = {
      id: newId('l'),
      at: new Date(now).toISOString(),
      mode: ctx.mode || 'drill',
      tempo: ctx.tempo || 'slow',
      reason: ctx.reason || (ctx.mode === 'live' ? 'manual' : 'random'),
      spot: clone(ctx.spot),
      sheet: sheet,
      hints: clone(Array.isArray(ctx.hints) ? ctx.hints : []),
      commit: {
        elapsedMs: Math.max(0, now - startedAt),
        fieldTimes: fieldTimes,
        order: orderOf(fields, ts),
        timedOut: timedOut,
        incomplete: !cc.ok,
        confidence: confidence
      },
      truth: null,
      postCheck: postCheck,
      selfScore: null,
      claude: null,
      gap: null,
      gapNote: '',
      scoreUsed: 'self',
      live: (ctx.mode === 'live') ? (clone(ctx.live) || { villainPos: ctx.spot.villainPos || 'BTN', myAction: null, memo: '' }) : null
    };
    ctx.entry = entry;
    ctx.lastOutcome = null;
    go('truth');
    return entry;
  }

  // ---- 保存：recordOutcome → saveState、appendLog → home ----

  /** 保存直前の整形（truth 側の finalize が済んでいる前提だが、欠けを埋める） */
  function normalizeEntry(entry) {
    if (!entry.id) entry.id = newId('l');
    if (!entry.at) entry.at = new Date().toISOString();
    if (!entry.gap) entry.gap = 'none';
    if (typeof entry.gapNote !== 'string') entry.gapNote = '';
    if (entry.scoreUsed !== 'claude') entry.scoreUsed = 'self';
    if (entry.truth === undefined) entry.truth = null;
    if (entry.selfScore === undefined) entry.selfScore = null;
    if (entry.claude === undefined) entry.claude = null;
    if (!entry.commit) entry.commit = { elapsedMs: 0, fieldTimes: {}, order: [], timedOut: false, incomplete: false, confidence: null };
    // 真値：UI の下書き（未入力のまま）は used:false に落とす。下書き専用の skip は保存しない
    var t = entry.truth;
    if (t && typeof t === 'object' && t.used !== false) {
      if (!isNum(t.rangeFoldPct) && !isNum(t.heroFold) && !isNum(t.heroCall) && !isNum(t.heroRaise)) {
        entry.truth = { used: false };
      } else {
        delete t.skip;
      }
    }
    if (entry.mode === 'speed' && entry.truth === null) entry.truth = { used: false };
    return entry;
  }

  /**
   * saveOutcome() -> { ok, outcome }
   *   appendLog が失敗したら state を変えず、トーストを出して truth に留まる（UI がやり直せる）。
   */
  function saveOutcome() {
    var entry = ctx.entry;
    if (!entry || !entry.spot || !entry.sheet) {
      toast('保存する前提票がありません。');
      return { ok: false, outcome: null };
    }
    normalizeEntry(entry);
    if (!ctx.state) ctx.state = fallbackState();
    // slow/live は真値必須（UI の保存ボタン無効化と二重の防御）。アプリ判定（entry.local）があれば Wizard の真値は任意
    var hasLocal = !!(entry.local && entry.local.available === true);
    if (entry.mode !== 'speed' && !(entry.truth && entry.truth.used === true) && !hasLocal) {
      toast('正解（Wizard の値）を入れてから保存してください。');
      return { ok: false, outcome: null };
    }

    var outcome = null;
    var nextState = ctx.state;
    if (entry.mode !== 'speed') {
      if (has(PD.gaps, 'recordOutcome')) {
        var res = PD.gaps.recordOutcome(ctx.state, entry, todayStr());
        if (res && res.state) {
          nextState = res.state;
          outcome = res;
        }
      }
    } else {
      // speed は recordOutcome を通らない。counters.speed だけここで加算する
      nextState = clone(ctx.state) || ctx.state;
      nextState.counters = nextState.counters || {};
      nextState.counters.speed = (Number(nextState.counters.speed) || 0) + 1;
    }

    var r = has(PD.store, 'appendLog') ? PD.store.appendLog(entry) : { ok: true, trimmed: 0 };
    if (!r || !r.ok) {
      toast(SAVE_FAIL_MSG);
      return { ok: false, outcome: null };
    }

    ctx.state = nextState;
    markActive();
    if (has(PD.store, 'saveState')) PD.store.saveState(ctx.state);
    ctx.log = has(PD.store, 'loadLog') ? (PD.store.loadLog() || []) : ctx.log.concat([entry]);
    ctx.lastOutcome = outcome;
    applyMemoGapOnSave(entry);

    clearDrill();
    go('home');
    var msg = '保存しました';
    if (outcome && outcome.added) msg = '保存しました。次回から欄が1つ増えます。';
    else if (r.trimmed) msg = '保存しました（上限を超えたため、古い ' + r.trimmed + ' 件を間引きました）';
    toast(msg);
    return { ok: true, outcome: outcome };
  }

  var NEXT_WAIT_MS = 3000;
  var solvedLoading = null;   // 起動時の解の読み込み（終わったら null に戻す）
  var nextWaiting = null;     // 読み込み待ちの「次の1問」（連打しても1回だけ出題する）

  /**
   * 次の1問。解の読み込みが終わっていなければ、終わるまで（最長3秒）待ってから出題する（このとき戻り値は Promise<r|null>）。
   * 読み込み済み・読み込み無しなら今までどおり同期で { spot, reason } か null を返す。失敗・時間切れは待たずに出題する
   */
  function next() {
    if (!solvedLoading) return nextNow();
    if (nextWaiting) return nextWaiting;
    var loading = solvedLoading;
    nextWaiting = new Promise(function (resolve) {
      var t = setTimeout(resolve, NEXT_WAIT_MS);
      loading.then(function () { clearTimeout(t); resolve(); }, function () { clearTimeout(t); resolve(); });
    }).then(function () {
      nextWaiting = null;
      return nextNow();
    });
    return nextWaiting;
  }

  /** gen.nextSpot → start（Phase A は slow・drill のみ） */
  function nextNow() {
    if (!has(PD.gen, 'nextSpot')) {
      toast('出題の機能が読み込まれていません。ページを開き直してください。');
      return null;
    }
    if (!ctx.state) ctx.state = fallbackState();
    // その日の1問目は日付シードの「今日のボード」（全員同じ出題。2問目以降はランダム）
    var today = todayStr();
    var committedToday = 0;
    for (var i = 0; i < ctx.log.length; i++) {
      var e = ctx.log[i];
      if (e && e.mode !== 'speed' && dateOfAt(e.at) === today) committedToday++;
    }
    var opts = { tempo: 'slow' };
    if (committedToday === 0) opts.seed = (parseInt(today.replace(/-/g, ''), 10) >>> 0);
    var r;
    try {
      r = PD.gen.nextSpot(ctx.state, ctx.log, opts);
    } catch (e2) {
      toast('出題を作れませんでした。もう一度試してください。');
      return null;
    }
    if (!r || !r.spot) {
      toast('出題を作れませんでした。もう一度試してください。');
      return null;
    }
    if (committedToday === 0 && (!r.reason || r.reason === 'random')) r.reason = 'daily';
    start(r.spot, 'drill', 'slow', r.reason || 'random');
    return r;
  }

  // ---- 暗記レーン（PD.memo を薄く結ぶ。PD.memo 不在なら no-op） ----

  function memoApi() { return PD.memo || null; }

  function kindOfMemoItem(item) {
    return (item && (item.kind || (item.card && item.card.kind))) || '';
  }

  /** ctx.memo.input は常にオブジェクト。board は {cls,ranks}、他は {value}（pf は reveal で note も持つ） */
  function freshMemoInput(kind) {
    return kind === 'board' ? { cls: '', ranks: '' } : { value: '' };
  }

  /** 設定の真偽（既定オン。false と保存されているときだけオフ） */
  function pref(name) {
    var st = ctx.state && ctx.state.settings;
    return !(st && st[name] === false);
  }

  /** 正解 10ms・不正解 [30,40,30] の振動。設定「振動で知らせる」がオフ・API が無い環境では何もしない */
  function buzz(ok) {
    if (!pref('vibrate')) return;
    try {
      if (typeof navigator !== 'undefined' && navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ok ? 10 : [30, 40, 30]);
      }
    } catch (e) { /* 振動できない環境は無視 */ }
  }

  /** pick・見積もりの自動で次へ進むタイマー（同時には動かないので共用）。画面遷移（go）と次へ（memoNext／estNext）で必ず止める */
  var memoTimer = null;
  var PICK_AUTO_MS = 1100;

  function clearMemoTimer() {
    if (memoTimer !== null && typeof clearTimeout === 'function') clearTimeout(memoTimer);
    memoTimer = null;
  }

  /** 「調べたら違った」を押したら、自動で次へ進むのを止める（メモを書く間に画面が変わらないように）。「次へ」は押せる */
  function flagHold() { clearMemoTimer(); }

  function memoCurrentItem() {
    var m = ctx.memo;
    if (!m || !Array.isArray(m.items)) return null;
    var idx = (typeof m.idx === 'number') ? m.idx : 0;
    return m.items[idx] || null;
  }

  /** alpha（number）／board の補助照合結果。pf・eqgap は ui 側が自分で算出するので null のまま */
  function memoComputeResult(api, item, input) {
    if (!api || !item) return null;
    var kind = kindOfMemoItem(item);
    if (kind === 'number' && item.card) {
      var raw = input && input.value;
      var n = Number(raw);
      if (raw === undefined || raw === null || raw === '' || !isFinite(n) || !has(api, 'checkAlpha')) return null;
      return { ok: !!api.checkAlpha(item.card.id, n) };
    }
    if (kind === 'board' && item.boardSpot && has(api, 'checkBoard')) {
      try { return api.checkBoard(item.boardSpot.board, input && input.cls, input && input.ranks, PD.cards); } catch (e) { return null; }
    }
    return null;
  }

  /** 今日のセットを作って memo 画面へ（PD.memo 不在ならトーストして何もしない） */
  function memoStart() {
    var api = memoApi();
    if (!has(api, 'loadState') || !has(api, 'todaySet')) {
      toast('暗記の機能が読み込まれていません。ページを開き直してください。');
      return;
    }
    var state = api.loadState();
    var items;
    try { items = api.todaySet(state, todayStr()) || []; } catch (e) { items = []; }
    var firstKind = items.length ? kindOfMemoItem(items[0]) : null;
    ctx.memo = {
      state: state,
      items: items,
      idx: 0,
      phase: 'ask',
      input: freshMemoInput(firstKind),
      result: null
    };
    go('memo');
  }

  /** 入力を ctx.memo.input に確定し phase を 'reveal' に。alpha/board は補助照合結果を ctx.memo.result に */
  function memoAnswer(input) {
    var m = ctx.memo;
    if (!m) return;
    m.input = (input && typeof input === 'object') ? input : (m.input && typeof m.input === 'object' ? m.input : {});
    var api = memoApi();
    var item = memoCurrentItem();
    m.result = memoComputeResult(api, item, m.input);
    m.phase = 'reveal';
    go('memo');
  }

  /** pick：数（null＝わからない）を受けて即判定。初回だけ採点し、不正解・わからないは末尾に1回だけ再出題。正解は約1.1秒で自動で次へ */
  function memoPick(value) {
    var m = ctx.memo;
    var api = memoApi();
    var item = memoCurrentItem();
    if (!m || !api || !item || kindOfMemoItem(item) !== 'pick' || m.phase !== 'ask' || !item.card) return;
    var isText = typeof item.card.a === 'string';
    var unknown = (value === null || value === undefined || (isText ? false : !isFinite(Number(value))));
    var pick = unknown ? null : (isText ? String(value) : Number(value));
    var ok = !unknown && pick === item.card.a;
    var today = todayStr();
    if (!item.retry) {
      try {
        if (unknown) { if (has(api, 'gradeUnknown')) m.state = api.gradeUnknown(m.state, item.card.id, today); }
        else if (has(api, 'grade')) m.state = api.grade(m.state, item.card.id, ok, today);
      } catch (e) { /* 採点に失敗しても進行は止めない */ }
      if (has(api, 'saveState')) {
        try { api.saveState(m.state); } catch (e) { /* 保存できなくても進行は止めない */ }
      }
      markActive();
      if (!ok) m.items.push({ card: item.card, kind: 'pick', retry: true });
    }
    m.result = { pick: pick, ok: ok, unknown: unknown };
    if (!Array.isArray(m.marks)) m.marks = [];
    m.marks[m.idx] = unknown ? 'unk' : (ok ? 'ok' : 'ng');
    m.phase = 'reveal';
    go('memo');
    if (!unknown) buzz(ok);
    if (ok && !item.card.map && !item.card.hand && pref('estAutoNext') && typeof setTimeout === 'function') {
      var idx = m.idx;
      memoTimer = setTimeout(function () {
        memoTimer = null;
        if (ctx.view === 'memo' && ctx.memo === m && m.idx === idx && m.phase === 'reveal') memoNext();
      }, PICK_AUTO_MS);
    }
  }


  // ---- 見積もり練習（PD.est を薄く結ぶ。タップで答え、正解は約1.1秒で自動で次へ） ----

  function estApi() { return PD.est || null; }

  function solvedApi() { return PD.solved || null; }

  /** 解いたデータを読み込めている場面の id（'bet'＝打つ席の出題ができる場面、それ以外＝受ける席） */
  function solvedSits(mode) {
    var S = solvedApi();
    if (!S) return [];
    var f = mode === 'bet' ? S.ipSits : S.sits;
    return typeof f === 'function' ? f() : [];
  }

  /** 解いたデータが読み込めているか（フォールド判断を出せるか） */
  function solvedReady() { return solvedSits('rank').length > 0; }

  /** 打つ側のデータ（ベット判断）も読み込めているか。出せないなら行も主ボタンも出さない */
  function betReady() { return solvedSits('bet').length > 0; }

  /**
   * フォールド判断・ベット判断の選択（場面の id か RANDOM_SEL）。want が使えればそれ、なければ記録（rsel／bsel）、
   * それも使えなければ使える最初の場面。場面が無ければ null
   */
  function solvedSel(mode, want) {
    var api = estApi();
    var list = solvedSits(mode);
    if (!api || !list.length) return null;
    function ok(x) { return x === api.RANDOM_SEL || list.indexOf(x) >= 0; }
    if (want && ok(want)) return want;
    var rec = api.loadRec();
    var saved = mode === 'bet' ? rec.bsel : rec.rsel;
    return ok(saved) ? saved : list[0];
  }

  /** 出題を始めるたびに、まだ読んでいない分割を裏で1つずつ読む（待たない。失敗しても何も起きない） */
  function loadMoreSolved() {
    var S = solvedApi();
    if (!S || typeof S.loadMore !== 'function') return;
    S.sits().forEach(function (sit) {
      try {
        var p = S.loadMore(sit);
        if (p && typeof p.catch === 'function') p.catch(function () { /* 何もしない */ });
      } catch (e) { /* 何もしない */ }
    });
  }

  /** 解いたデータの読み込みが終わったあと：開始画面なら選択を寄せ直し、home／est（開始画面だけ）／map／truth を描き直す。出題中は描き直さない */
  function afterSolvedLoad(ok) {
    if (!ok) return ok;
    var v = ctx.view;
    var m = ctx.est;
    // 開始画面のまま読み込みが終わったら、選択を使える場面に寄せ直す
    if (v === 'est' && m && m.phase === 'setup' && (m.mode === 'rank' || m.mode === 'bet')) m.sel = solvedSel(m.mode, m.sel);
    if (v === 'home' || v === 'map' || v === 'truth' || (v === 'est' && m && m.phase === 'setup')) go(v);   // truth は、読み込み前の判定を作り直して描き直す
    return ok;
  }

  /** 解いたデータを読み込む。終わったら home／est（開始画面だけ）／map を描き直す。出題中は描き直さない。失敗は何も出さない */
  function loadSolved() {
    var S = solvedApi();
    if (!S || typeof S.loadAll !== 'function') return null;
    var p;
    try { p = S.loadAll(); } catch (e) { return null; }
    if (!p || typeof p.then !== 'function') return null;
    var done = p.then(afterSolvedLoad).catch(function () { return false; });
    solvedLoading = done;
    done.then(function () { if (solvedLoading === done) solvedLoading = null; });
    return done;
  }

  /** 暗号化された場面（BB vs UTG・HJ・CO・SB）を読み込む。追加レンジの取り込み後に呼ぶ。開けない状態なら何も起きない */
  function loadSolvedEnc() {
    var S = solvedApi();
    if (!S || typeof S.loadEnc !== 'function') return null;
    var p;
    try { p = S.loadEnc(); } catch (e) { return null; }
    if (!p || typeof p.then !== 'function') return null;
    return p.then(afterSolvedLoad).catch(function () { return false; });
  }

  /** 開始画面へ。mode（'count'｜'rank'＝フォールド判断｜'bet'＝ベット判断）を渡すとそれに切り替えて覚える。省略は前回の方（解いたデータが無ければ内訳当て） */
  function estOpen(mode) {
    var api = estApi();
    if (!api) { toast('見積もりの機能が読み込まれていません。ページを開き直してください。'); return; }
    var rec = api.loadRec();
    var use = (mode === 'rank' || mode === 'count' || mode === 'bet') ? mode : ((rec.mode === 'rank' && solvedReady()) || (rec.mode === 'bet' && betReady()) ? rec.mode : 'count');
    if (use !== 'count' && !solvedApi()) use = 'count';
    if (mode && rec.mode !== use) { rec.mode = use; api.saveRec(rec); }
    ctx.est = { phase: 'setup', mode: use, sel: use !== 'count' ? solvedSel(use) : rec.sel, items: [], idx: 0, results: [], shownAt: 0, result: null };
    go('est');
  }

  /** 開始画面の「内訳を当てる／フォールドを判断する」の切り替え。選んだ方を覚える */
  function estMode(mode) {
    var api = estApi();
    var m = ctx.est;
    if (!api || !m || (mode !== 'count' && mode !== 'rank' && mode !== 'bet')) return;
    if (mode !== 'count' && !solvedApi()) return;
    var rec = api.loadRec();
    rec.mode = mode;
    api.saveRec(rec);
    m.mode = mode;
    m.sel = mode !== 'count' ? solvedSel(mode) : rec.sel;
    go('est');
  }

  /** ホームの主ボタン用：前回選んだシチュエーション（記録がまだ無ければおまかせ）で開始画面を飛ばして始める。mode 省略は内訳当て。'rank'＝フォールド判断 */
  function estQuick(mode) {
    var api = estApi();
    if (!api) { toast('見積もりの機能が読み込まれていません。ページを開き直してください。'); return; }
    var rec = api.loadRec();
    var st = rec.stats || {};
    if (mode === 'rank' || mode === 'bet') {
      estStart(solvedSel(mode), null, mode);
      return;
    }
    var any = Object.keys(st).some(function (k) { return k.split('|')[1] === 'A'; });
    estStart(any ? rec.sel : api.RANDOM_SEL, null, 'count');
  }

  /** シチュエーションの選択を覚えて開始画面を描き直す（フォールド判断・ベット判断は、データのある場面かおまかせから選ぶ） */
  function estSelect(sel) {
    var api = estApi();
    var m = ctx.est;
    if (!api || !m) return;
    if (sel !== api.RANDOM_SEL && !api.sitById(sel)) return;
    var rec = api.loadRec();
    if (m.mode === 'rank' || m.mode === 'bet') {
      var use = solvedSel(m.mode, sel);
      if (!use || use !== sel) return;
      if (m.mode === 'bet') rec.bsel = use; else rec.rsel = use;
      m.sel = use;
      api.saveRec(rec);
      go('est');
      return;
    }
    rec.sel = sel;
    m.sel = sel;
    api.saveRec(rec);
    go('est');
  }

  /**
   * 10問を作って始める（sel 省略時は選択中のもの）。ここでタイマーも必ず止まる（go 経由）。
   * filter = { cat, bcls }（見積もりの地図・終了画面から。区分／ボードの種類で絞る。絞り込みは内訳当てだけ）。条件を緩めたときは ctx.est.note に1行の理由が入る
   * mode = 'count'｜'rank'＝フォールド判断｜'bet'＝ベット判断（省略時は画面の mode、絞り込みがあれば内訳当て）
   */
  function estStart(sel, filter, mode) {
    var api = estApi();
    if (!api) { toast('見積もりの機能が読み込まれていません。ページを開き直してください。'); return; }
    var prev = ctx.est;
    var f = (filter && (filter.cat || filter.bcls)) ? { cat: filter.cat || null, bcls: filter.bcls || null } : null;
    var use0 = mode || (f ? 'count' : (prev && prev.mode)) || 'count';
    if (use0 !== 'count' && !solvedApi()) use0 = 'count';
    var rec = api.loadRec();
    var info;
    if (use0 === 'rank' || use0 === 'bet') {
      var isBet = use0 === 'bet';
      if (isBet ? !betReady() : !solvedReady()) { toast('解いたデータを読み込めませんでした。通信できる場所で開き直してください。'); return; }
      var rsel = solvedSel(use0, sel);
      var rsit = rsel === api.RANDOM_SEL ? 'all' : rsel;
      var ritems = [];
      try {
        ritems = isBet ? solvedApi().buildIpSession({ sit: rsit, n: solvedApi().SESSION_N })
          : solvedApi().buildSession({ sit: rsit, n: solvedApi().SESSION_N });
      } catch (e) { ritems = []; }
      if (!ritems.length) { toast('出題を作れませんでした。もう一度試してください。'); return; }
      rec.mode = use0;
      if (isBet) rec.bsel = rsel; else rec.rsel = rsel;
      api.saveRec(rec);
      loadMoreSolved();
      ctx.est = { phase: 'ask', mode: use0, sel: rsel, filter: null, note: '', items: ritems, idx: 0, results: [], shownAt: Date.now(), result: null };
      go('est');
      return;
    }
    var use = sel || (prev && prev.mode !== 'rank' && prev.mode !== 'bet' && prev.sel) || rec.sel;
    try {
      var arg = { sit: use, n: api.SESSION_N, rec: rec };
      if (f && f.cat) arg.cat = f.cat;
      if (f && f.bcls) arg.bcls = f.bcls;
      info = typeof api.buildSessionInfo === 'function' ? api.buildSessionInfo(arg) : { items: api.buildSession(use, api.SESSION_N), note: '' };
    } catch (e) { info = { items: [], note: '' }; }
    var items = info.items;
    if (!items.length) { toast('出題を作れませんでした。もう一度試してください。'); return; }
    var dirty = false;
    if (!f && rec.sel !== use) { rec.sel = use; dirty = true; }
    if (rec.mode === 'rank' || rec.mode === 'bet') { rec.mode = 'count'; dirty = true; }
    if (dirty) api.saveRec(rec);
    ctx.est = { phase: 'ask', mode: 'count', sel: use, filter: f, note: info.note || '', items: items, idx: 0, results: [], shownAt: Date.now(), result: null };
    go('est');
  }

  function isSolvedItem(item) { return !!item && /^[DNPJQRH]$/.test(item.type); }

  /** 選択肢（A・N は数、D・P は文字。null＝わからない）を受けて即判定。再出題はしない */
  function estPick(value) {
    var api = estApi();
    var m = ctx.est;
    if (!api || !m || m.phase !== 'ask') return;
    var item = m.items[m.idx];
    if (!item) return;
    var unknown = (value === null || value === undefined);
    var ok = !unknown && value === item.answer;
    var ms = Math.max(0, Date.now() - (m.shownAt || Date.now()));
    try {
      api.saveRec(api.recordAnswer(api.loadRec(), item, { ok: ok, unknown: unknown }, ms));
    } catch (e) { /* 記録に失敗しても進行は止めない */ }
    m.results[m.idx] = { ok: ok, unknown: unknown, pick: unknown ? null : value, ms: ms };
    m.result = m.results[m.idx];
    m.phase = 'reveal';
    go('est');
    if (!unknown) buzz(ok);
    // フォールド判断・ベット判断（D／N／P／J／Q／R／H）は、表を見る時間を取るため自動では送らない
    if (ok && !isSolvedItem(item) && pref('estAutoNext') && typeof setTimeout === 'function') {
      var idx = m.idx;
      memoTimer = setTimeout(function () {
        memoTimer = null;
        if (ctx.view === 'est' && ctx.est === m && m.idx === idx && m.phase === 'reveal') estNext();
      }, PICK_AUTO_MS);
    }
  }

  /** 次の問いへ。最後なら終了画面（このときだけ「今日やった」に数える） */
  function estNext() {
    clearMemoTimer();
    var m = ctx.est;
    if (!m) return;
    var n = m.idx + 1;
    if (n < m.items.length) {
      m.idx = n;
      m.phase = 'ask';
      m.result = null;
      m.shownAt = Date.now();
    } else {
      m.phase = 'done';
      markActive();
    }
    go('est');
  }

  /** pf の note（本人の自作メモ）を ctx.memo.input.note から読んで永続化する */
  function memoPersistNoteIfAny(api, item, state) {
    var m = ctx.memo;
    if (!m || kindOfMemoItem(item) !== 'text' || !item.card) return state;
    var note = m.input && typeof m.input.note === 'string' ? m.input.note : null;
    if (note === null || !has(api, 'setNote')) return state;
    try { return api.setNote(state, item.card.id, note); } catch (e) { return state; }
  }

  /** PD.memo.grade（board は gradeBoard）→ save。idx は進めない（memoNext が進める） */
  function memoGrade(ok) {
    var m = ctx.memo;
    var api = memoApi();
    var item = memoCurrentItem();
    if (!m || !api || !item) return;
    var today = todayStr();
    var state = m.state;
    var kind = kindOfMemoItem(item);
    try {
      if (kind === 'board') {
        if (has(api, 'gradeBoard')) state = api.gradeBoard(state, !!ok, today);
      } else {
        state = memoPersistNoteIfAny(api, item, state);
        if (has(api, 'grade') && item.card && item.card.id) state = api.grade(state, item.card.id, !!ok, today);
      }
    } catch (e) { /* 採点に失敗しても進行は止めない */ }
    m.state = state;
    if (has(api, 'saveState')) {
      try { api.saveState(state); } catch (e) { /* 保存できなくても進行は止めない */ }
    }
    markActive();
  }

  /** 次の item へ（無ければ phase 'done'） */
  function memoNext() {
    clearMemoTimer();
    var m = ctx.memo;
    if (!m) return;
    var nextIdx = ((typeof m.idx === 'number') ? m.idx : 0) + 1;
    if (Array.isArray(m.items) && nextIdx < m.items.length) {
      m.idx = nextIdx;
      m.phase = 'ask';
      m.input = freshMemoInput(kindOfMemoItem(m.items[nextIdx]));
      m.result = null;
    } else {
      m.phase = 'done';
    }
    go('memo');
  }

  /** finishDay → save → ctx.memo 破棄 → home */
  /** 'YYYY-MM-DD' の前日（正午固定で DST の影響を受けない） */
  function prevDayStr(day) {
    var d = new Date(day + 'T12:00:00');
    d.setDate(d.getDate() - 1);
    var m = String(d.getMonth() + 1), dd = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (dd.length < 2 ? '0' + dd : dd);
  }

  /** 連続日数。暗記でもドリルでも、その日最初の活動で1回だけ進める（冪等）。進んだら保存 */
  function markActive() {
    if (!ctx.state) ctx.state = fallbackState();
    var c = ctx.state.counters = ctx.state.counters || {};
    var s = c.streak;
    if (!s || typeof s !== 'object') s = c.streak = { n: 0, last: null, best: 0 };
    var today = todayStr();
    if (s.last === today) return;
    s.n = (s.last === prevDayStr(today)) ? (Number(s.n) || 0) + 1 : 1;
    s.best = Math.max(Number(s.best) || 0, s.n);
    s.last = today;
    if (has(PD.store, 'saveState')) {
      try { PD.store.saveState(ctx.state); } catch (e) { /* 保存失敗でも進行は止めない */ }
    }
  }

  function memoFinish() {
    var m = ctx.memo;
    var api = memoApi();
    if (m && has(api, 'finishDay')) {
      try {
        var state = api.finishDay(m.state, todayStr());
        if (has(api, 'saveState')) api.saveState(state);
      } catch (e) { /* 失敗しても home には戻す */ }
    }
    ctx.memo = null;
    go('home');
  }

  /** saveOutcome 成功後に呼ぶ。対応する暗記デッキの due を翌日に前倒し（PD.memo 不在なら無視） */
  function applyMemoGapOnSave(entry) {
    var api = memoApi();
    var gap = entry && typeof entry.gap === 'string' ? entry.gap : null;
    if (!gap || !has(api, 'loadState') || !has(api, 'onGap') || !has(api, 'saveState')) return;
    try {
      var state = api.loadState();
      var next = api.onGap(state, gap, todayStr());
      api.saveState(next);
    } catch (e) { /* 失敗しても drill 側の保存自体は成功のまま */ }
  }

  /** Home 用：暗記 due・今日のコミット数・実戦 n/3 をまとめて返す */
  function todayPlan() {
    var today = todayStr();
    var api = memoApi();
    var memoInfo = { due: 0, newAvail: 0, boardLeft: 0, finished: false };
    if (has(api, 'loadState') && has(api, 'dueCount')) {
      try {
        var ms = api.loadState();
        var dc = api.dueCount(ms, today) || {};
        memoInfo = {
          due: Number(dc.due) || 0,
          newAvail: Number(dc.newAvail) || 0,
          boardLeft: Number(dc.boardLeft) || 0,
          finished: !!(ms.daily && ms.daily.date === today && ms.daily.finished)
        };
      } catch (e) { /* 既定値のまま */ }
    }
    var log = Array.isArray(ctx.log) ? ctx.log : [];
    var committedToday = 0;
    for (var i = 0; i < log.length; i++) {
      var e = log[i];
      if (!e || e.mode === 'speed') continue;
      if (dateOfAt(e.at) === today) committedToday++;
    }
    var lt = ctx.state && ctx.state.counters && ctx.state.counters.liveToday;
    var liveN = (lt && lt.date === today && typeof lt.n === 'number') ? lt.n : 0;
    var estN = 0;
    var solvedN = 0;
    var betN = 0;
    var eapi = estApi();
    if (has(eapi, 'loadRec') && has(eapi, 'dailyN')) {
      try { estN = eapi.dailyN(eapi.loadRec(), today); } catch (e) { estN = 0; }
    }
    if (has(eapi, 'loadRec') && has(eapi, 'rankDailyN')) {
      try { solvedN = eapi.rankDailyN(eapi.loadRec(), today); } catch (e) { solvedN = 0; }
    }
    if (has(eapi, 'loadRec') && has(eapi, 'betDailyN')) {
      try { betN = eapi.betDailyN(eapi.loadRec(), today); } catch (e) { betN = 0; }
    }
    return { memo: memoInfo, est: { n: estN, max: has(eapi, 'loadRec') ? eapi.SESSION_N : 10 }, solved: { n: solvedN, max: has(eapi, 'loadRec') ? eapi.SESSION_N : 10, available: solvedReady() }, bet: { n: betN, max: has(eapi, 'loadRec') ? eapi.SESSION_N : 10, available: betReady() }, drill: { committedToday: committedToday }, live: { n: liveN, max: 3 } };
  }

  // ---- トースト ----
  function toast(msg) {
    var text = String(msg == null ? '' : msg);
    if (typeof document === 'undefined' || !document.body) {
      if (typeof console !== 'undefined' && console.log) console.log('[toast] ' + text);
      return;
    }
    var old = document.querySelector('.pd-toast');
    if (old) old.remove();
    var t = document.createElement('div');
    t.className = 'pd-toast';
    t.setAttribute('role', 'status');
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(function () {
      t.classList.add('pd-toast-out');
      setTimeout(function () { if (t.parentNode) t.remove(); }, 260);
    }, TOAST_MS);
  }

  return {
    VIEWS: VIEWS,
    ctx: ctx,
    init: init,
    go: go,
    start: start,
    commit: commit,
    saveOutcome: saveOutcome,
    next: next,
    toast: toast,
    memoStart: memoStart,
    memoAnswer: memoAnswer,
    memoGrade: memoGrade,
    memoNext: memoNext,
    memoPick: memoPick,
    flagHold: flagHold,
    pref: pref,
    memoFinish: memoFinish,
    estOpen: estOpen,
    estMode: estMode,
    loadSolved: loadSolved,
    loadSolvedEnc: loadSolvedEnc,
    estSelect: estSelect,
    estStart: estStart,
    estPick: estPick,
    estNext: estNext,
    estQuick: estQuick,
    todayPlan: todayPlan,
    tabState: tabState,
    guideOpen: guideOpen,
    // 契約外（結合・検証用）
    reload: reload,
    guideSeen: guideSeen,
    activeExtraIds: activeExtraIds
  };
})();

// ブラウザでは DOM 準備後に起動。node（テスト）では何もしない
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { PD.app.init(); });
  } else {
    PD.app.init();
  }
}

if (typeof module !== 'undefined') module.exports = PD.app;
