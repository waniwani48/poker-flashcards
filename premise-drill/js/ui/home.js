// premise-drill: PD.ui.home。練習タブ（ホーム）。
// 上から：（再開カード）→ 主ボタン1つ → 今日のメニュー（暗記／見積もり／フォールド判断／ベット判断／じっくり）→ 弱点マップの入口 →（レンジ表の案内）。
// フォールド判断・ベット判断は、解いたデータ（PD.solved）を読み込めている端末だけ（plan.solved.available／plan.bet.available）。無ければ行も主ボタンの段も出ない。
// 主ボタンは「今日まだ終わっていない最初のメニュー」を始める。状態は ctx 経由のみ（todayPlan は PD.app から）。
// 出題開始は ctx.next()、暗記は ctx.memoStart()、見積もりは ctx.estQuick('count')／ctx.estOpen('count')、フォールド判断は ctx.estQuick('rank')／ctx.estOpen('rank')、ベット判断は ctx.estQuick('bet')／ctx.estOpen('bet')。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
PD.ui = PD.ui || {};

PD.ui.home = (function () {
  'use strict';

  var SEC_PER_CARD = 4;   // 暗記：1枚4秒で概算
  var EST_N = 10;

  function esc(s) {
    return (PD.util && typeof PD.util.esc === 'function') ? PD.util.esc(s) : String(s == null ? '' : s);
  }

  /** PD.app.todayPlan()（無ければ既定値）。暗記 due／見積もりの今日の回答数／今日のコミット数 */
  function todayPlan() {
    if (PD.app && typeof PD.app.todayPlan === 'function') {
      try { return PD.app.todayPlan(); } catch (e) { /* 既定値へ */ }
    }
    return { memo: { due: 0, newAvail: 0, boardLeft: 0, finished: false }, est: { n: 0, max: EST_N }, solved: { n: 0, max: EST_N, available: false }, bet: { n: 0, max: EST_N, available: false }, drill: { committedToday: 0 }, live: { n: 0, max: 3 } };
  }

  function memoLeft(plan) {
    var m = (plan && plan.memo) || {};
    if (m.finished) return 0;
    return (Number(m.due) || 0) + (Number(m.newAvail) || 0) + (Number(m.boardLeft) || 0);
  }

  function estDone(plan) {
    var e = (plan && plan.est) || {};
    return (Number(e.n) || 0) >= (Number(e.max) || EST_N);
  }

  function foldAvailable(plan) { return !!(plan && plan.solved && plan.solved.available); }

  function foldDone(plan) {
    var e = (plan && plan.solved) || {};
    return (Number(e.n) || 0) >= (Number(e.max) || EST_N);
  }

  function betAvailable(plan) { return !!(plan && plan.bet && plan.bet.available); }

  function betDone(plan) {
    var e = (plan && plan.bet) || {};
    return (Number(e.n) || 0) >= (Number(e.max) || EST_N);
  }

  function drillDone(plan) {
    return ((plan && plan.drill && plan.drill.committedToday) || 0) > 0;
  }

  /** 主ボタン：今日まだ終わっていない最初のメニュー。{ kind, act, label, note } */
  function primaryInfo(plan) {
    plan = plan || todayPlan();
    var left = memoLeft(plan);
    if (left > 0) {
      var min = Math.max(1, Math.ceil(left * SEC_PER_CARD / 60));
      return { kind: 'memo', act: 'memo', label: '暗記を始める', note: left + ' 枚・約 ' + min + ' 分' };
    }
    if (!estDone(plan)) return { kind: 'est', act: 'est-quick', label: '見積もり 10問', note: '約1分' };
    if (foldAvailable(plan) && !foldDone(plan)) return { kind: 'fold', act: 'fold-quick', label: 'フォールド判断 10問', note: '約2分' };
    if (betAvailable(plan) && !betDone(plan)) return { kind: 'bet', act: 'bet-quick', label: 'ベット判断 10問', note: '約2分' };
    if (!drillDone(plan)) return { kind: 'drill', act: 'today', label: 'じっくり1問', note: '前提票・約5分' };
    return { kind: 'more', act: 'est-quick', label: 'もう10問（見積もり）', note: '今日の分は終わりました' };
  }

  function miniHtml(ctx) {
    if (PD.ui && PD.ui.map && typeof PD.ui.map.mini === 'function') {
      try { return PD.ui.map.mini(ctx) || ''; } catch (e) { return ''; }
    }
    return '';
  }

  // ---- 区画 ----

  var FAN = [['A', '♠', 0], ['K', '♠', 0], ['Q', '♥', 1]];

  function fanHtml() {
    return '<span class="pd-home-fan" aria-hidden="true">' + FAN.map(function (c) {
      return '<span class="pd-home-fan-card' + (c[2] ? ' pd-home-fan-red' : '') + '">' + c[0] + '<i>' + c[1] + '</i></span>';
    }).join('') + '</span>';
  }

  function primaryHtml(plan) {
    var p = primaryInfo(plan);
    var all = p.kind === 'more';
    return (
      '<section class="pd-home-start-wrap">' +
        '<button type="button" class="pd-keycap pd-keycap-lamp pd-home-start" data-act="' + p.act + '" data-kind="' + p.kind + '">' +
          '<span class="pd-home-start-text">' +
            '<span class="pd-home-start-kicker">' + (all ? '今日の分は終わりました' : '次はこれ') + '</span>' +
            '<span class="pd-home-start-label">' + esc(p.label) + '</span>' +
            '<span class="pd-home-start-note">' + esc(p.note) + '</span>' +
          '</span>' +
          fanHtml() +
        '</button>' +
      '</section>'
    );
  }

  function menuRow(act, name, sub, done, count, now) {
    var state = done
      ? '<span class="pd-home-menu-state pd-home-menu-done" aria-label="完了">済</span>'
      : '<span class="pd-home-menu-state pd-mono">' + esc(count) + '</span>';
    return (
      '<li>' +
        '<button type="button" class="pd-keycap pd-home-menu-row' + (done ? ' pd-keycap-down' : '') + '" data-act="' + act + '" data-done="' + (done ? '1' : '0') + '"' + (now ? ' data-now="1"' : '') + '>' +
          '<span class="pd-home-row-main">' +
            '<span class="pd-home-row-title">' + esc(name) + '</span>' +
            '<span class="pd-home-row-sub">' + esc(sub) + '</span>' +
          '</span>' +
          state +
        '</button>' +
      '</li>'
    );
  }

  function menuHtml(plan) {
    var left = memoLeft(plan);
    var estLeft = Math.max(0, ((plan.est && plan.est.max) || EST_N) - ((plan.est && plan.est.n) || 0));
    var foldLeft = Math.max(0, ((plan.solved && plan.solved.max) || EST_N) - ((plan.solved && plan.solved.n) || 0));
    var betLeft = Math.max(0, ((plan.bet && plan.bet.max) || EST_N) - ((plan.bet && plan.bet.n) || 0));
    var k = primaryInfo(plan).kind;
    return (
      '<section class="pd-home-menu" aria-labelledby="pd-home-menu-h">' +
        '<h2 id="pd-home-menu-h" class="pd-home-menu-title pd-small pd-mute">今日のメニュー</h2>' +
        '<ul class="pd-home-menu-rows">' +
          menuRow('memo', '暗記', 'タップで答える・1問3秒', left === 0, left + '枚', k === 'memo') +
          menuRow('est', '見積もり', 'ランダムなボードで内訳を当てる・1問5秒', estDone(plan), estLeft + '問', k === 'est') +
          (foldAvailable(plan) ? menuRow('fold', 'フォールド判断', 'ソルバーで解いたボードで、フォールド・コール・レイズから答える', foldDone(plan), foldLeft + '問', k === 'fold') : '') +
          (betAvailable(plan) ? menuRow('bet', 'ベット判断', '打つ側の席で、ベットかチェックかを答える', betDone(plan), betLeft + '問', k === 'bet') : '') +
          menuRow('today', 'じっくり', '前提票を1問、欄を順に埋める・約5分', drillDone(plan), '1問', k === 'drill') +
        '</ul>' +
      '</section>'
    );
  }

  /** 見積もりの記録があるときの要約（区分5つの正答率の横棒）。無ければ空文字 */
  function estSummary() {
    if (PD.ui && PD.ui.map && typeof PD.ui.map.estSummaryHtml === 'function') {
      try { return PD.ui.map.estSummaryHtml() || ''; } catch (e) { return ''; }
    }
    return '';
  }

  function gridHtml(ctx) {
    var est = estSummary();
    if (est) {
      return (
        '<a class="pd-card pd-keycap pd-home-grid pd-home-grid-est" href="#map" data-go="map" aria-label="弱点タブの見積もりの地図を開く">' +
          '<span class="pd-home-grid-head">' +
            '<span class="pd-home-grid-title">弱点マップ</span>' +
            '<span class="pd-home-grid-hint pd-small pd-mute">見積もりの正答率</span>' +
          '</span>' +
          est +
        '</a>'
      );
    }
    var mini = miniHtml(ctx);
    var body = mini
      ? mini
      : '<p class="pd-home-empty">まだ記録がありません。<br>最初の1問を確定すると、ここに弱点マップの行が出ます。</p>';
    return (
      '<a class="pd-card pd-keycap pd-home-grid" href="#map" data-go="map" aria-label="弱点マップを開く">' +
        '<span class="pd-home-grid-head">' +
          '<span class="pd-home-grid-title">弱点マップ</span>' +
          '<span class="pd-home-grid-hint pd-small pd-mute">あなたの弱点をマッピング</span>' +
        '</span>' +
        body +
      '</a>'
    );
  }

  /** 未保存の封印票／入力途中の票があれば再開カード（Truth で「設定へ」→戻った時に票を失わせない） */
  function resumeHtml(ctx) {
    var sealed = !!(ctx.entry && ctx.entry.spot);
    var inProgress = !sealed && !!ctx.spot && ctx.mode && ctx.mode !== 'speed';
    if (!sealed && !inProgress) return '';
    var view = sealed ? 'truth' : 'drill';
    var title = sealed ? '確定済みで未保存の前提票があります' : '入力途中の前提票があります';
    var sub = sealed ? '正解と採点を入れて保存するまで、この前提票は残ります。' : '続きから埋められます。新しい出題を始めると、この前提票は消えます。';
    return (
      '<section class="pd-card pd-home-resume" data-resume="' + view + '">' +
        '<p class="pd-home-resume-title">' + title + '</p>' +
        '<p class="pd-small pd-mute">' + sub + '</p>' +
        '<button type="button" class="pd-btn pd-btn-primary" data-go="' + view + '">' + (sealed ? '前提票に戻る' : '続きを埋める') + '</button>' +
      '</section>'
    );
  }

  /** BB の守りレンジ表が未入力なら案内（埋まれば消える） */
  function rangeNudgeHtml() {
    var R = PD.range;
    if (!R || typeof R.load !== 'function' || typeof R.isFilled !== 'function') return '';
    var filled = false;
    try { filled = R.isFilled(R.load()); } catch (e) { filled = false; }
    if (filled) return '';
    return (
      '<section class="pd-card pd-home-nudge">' +
        '<p class="pd-home-resume-title">まず BB の守りレンジ表を埋めましょう</p>' +
        '<p class="pd-small pd-mute">13×13 のマスをタップして埋めると、答え合わせが Wizard を開かずにアプリ内で終わります。暗記のプリフロップの問題の正解にもなります。</p>' +
        '<button type="button" class="pd-btn pd-btn-primary" data-go="settings">設定で埋める</button>' +
      '</section>'
    );
  }

  function html(ctx) {
    ctx = ctx || {};
    var plan = todayPlan();
    return (
      '<div class="pd-home">' +
        resumeHtml(ctx) +
        primaryHtml(plan) +
        menuHtml(plan) +
        gridHtml(ctx) +
        rangeNudgeHtml() +
      '</div>'
    );
  }

  // ---- 公開 ----

  /** じっくり（日替わりの1問目から）。未保存の封印票／入力途中の票を無警告で破棄しない */
  function startToday(ctx) {
    var pending = (ctx.entry && ctx.entry.spot) ? '確定済みで未保存の前提票' : ((ctx.spot && ctx.mode && ctx.mode !== 'speed') ? '入力途中の前提票' : null);
    if (pending && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (!window.confirm(pending + 'を破棄して、新しい出題を始めますか？')) return;
    }
    if (typeof ctx.next === 'function') ctx.next();
  }

  /** @param {HTMLElement} rootEl @param {Ctx} ctx */
  function render(rootEl, ctx) {
    if (!rootEl) return;
    ctx = ctx || {};
    rootEl.innerHTML = html(ctx);
    if (typeof rootEl.addEventListener !== 'function') return;
    rootEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var a = t.closest('[data-act]');
      if (!a || (typeof rootEl.contains === 'function' && !rootEl.contains(a))) return;
      var act = a.getAttribute('data-act');
      if (act === 'memo') {
        ev.preventDefault();
        if (typeof ctx.memoStart === 'function') ctx.memoStart();
      } else if (act === 'est') {
        ev.preventDefault();
        if (typeof ctx.estOpen === 'function') ctx.estOpen('count');
      } else if (act === 'fold') {
        ev.preventDefault();
        if (typeof ctx.estOpen === 'function') ctx.estOpen('rank');
      } else if (act === 'bet') {
        ev.preventDefault();
        if (typeof ctx.estOpen === 'function') ctx.estOpen('bet');
      } else if (act === 'bet-quick') {
        ev.preventDefault();
        if (typeof ctx.estQuick === 'function') ctx.estQuick('bet');
      } else if (act === 'est-quick') {
        ev.preventDefault();
        if (typeof ctx.estQuick === 'function') ctx.estQuick('count');
      } else if (act === 'fold-quick') {
        ev.preventDefault();
        if (typeof ctx.estQuick === 'function') ctx.estQuick('rank');
      } else if (act === 'today') {
        ev.preventDefault();
        startToday(ctx);
      }
    });
  }

  return {
    render: render,
    // 補助（契約外・テスト用）
    primaryInfo: primaryInfo,
    html: html
  };
})();

if (typeof module !== 'undefined') module.exports = PD.ui.home;
