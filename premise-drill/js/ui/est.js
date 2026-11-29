// premise-drill: PD.ui.est。見積もり練習の画面（開始 → 出題 → 答え合わせ → 終了）。
// html(ctx) は純粋（document 不使用）。ctx.est = { phase:'setup'|'ask'|'reveal'|'done', sel, items, idx, results, result } は app が所有。
// 操作は暗記の pick と同じ：タップした瞬間に判定（ctx.estPick(数 | 区分id | null)）。正解は app 側のタイマーで自動で次へ
// （設定「正解したら自動で次へ」がオフなら待つ）、不正解・わからないは「次へ」（ctx.estNext）を押すまで待つ。タイマーは app の go() が止める。
// 出題画面の配置（片手の親指向け）：上＝進捗バーと「×」、中＝シチュエーション・ボード・問い・答え合わせ（長いときはここだけ）、
// 下＝画面下に固定（選択肢＋「わからない」。答えた後は同じ場所に「次へ」）。上部の組み立ては PD.util.quizTop。
// 色だけに頼らず ○× を添える。帯の色は css/tokens.css の --est-*。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
PD.ui = PD.ui || {};

if (typeof require === 'function') {
  if (!PD.util) { try { require('../util'); } catch (e) { /* esc は内蔵で代替 */ } }
  if (!PD.est) { try { require('../est'); } catch (e) { /* 無ければ空の画面 */ } }
}

PD.ui.est = (function () {
  'use strict';

  var SUIT_SYM = { s: '♠', h: '♥', d: '♦', c: '♣' };
  var SUIT_NAME = { s: 'スペード', h: 'ハート', d: 'ダイヤ', c: 'クラブ' };
  var GROUP_LABEL = { defend: '受ける側', attack: '打つ側' };
  var NOTE_B = '弱い順は目安です。実際の境目は、バックドアやキッカーで前後します。';

  function esc(s) {
    if (PD.util && typeof PD.util.esc === 'function') return PD.util.esc(s);
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function estApi() { return PD.est || null; }

  function cardFace(ch, s) {
    return '<span class="pd-drill-cardface" data-suit="' + esc(s) + '" aria-label="' + esc(ch + (SUIT_NAME[s] || s)) + '">' +
      '<span class="pd-drill-rank pd-mono">' + esc(ch) + '</span>' +
      '<span class="pd-drill-suit" aria-hidden="true">' + esc(SUIT_SYM[s] || '') + '</span>' +
    '</span>';
  }

  function boardHtml(board) {
    var out = '';
    var s = String(board || '');
    for (var i = 0; i + 1 < s.length; i += 2) out += cardFace(s.charAt(i), s.charAt(i + 1));
    return '<span class="pd-drill-cards pd-est-board">' + out + '</span>';
  }

  function sitLabel(id) {
    var api = estApi();
    var sit = api && api.sitById(id);
    return sit ? sit.label : '';
  }

  // ---- 開始 ----------------------------------------------------------------

  function setupHtml(m) {
    var api = estApi();
    var sits = api ? (typeof api.orderedSits === 'function' ? api.orderedSits() : api.SITUATIONS) : [];
    var sel = (m && m.sel) || (sits[0] && sits[0].id);
    // 登録簿に無い選択（鍵を消した後など）は先頭に寄せる。おまかせはそのまま
    if (api && sel !== api.RANDOM_SEL && !api.sitById(sel)) sel = sits[0] && sits[0].id;
    function chip(id, label) {
      var on = id === sel;
      return '<button type="button" class="pd-chip pd-est-chip' + (on ? ' on' : '') + '" data-act="sel" data-v="' + esc(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
    }
    // 登録簿の group ごとに見出しを付ける（初出順）。おまかせは一番下
    var groups = [];
    var byGroup = {};
    sits.forEach(function (s) {
      var g = s.group || 'other';
      if (!byGroup[g]) { byGroup[g] = []; groups.push(g); }
      byGroup[g].push(chip(s.id, s.short || s.label)); // 15件でも並ぶよう短い呼び名（長い正式名は出題画面で出る）
    });
    var rnd = api ? api.RANDOM_SEL : 'random';
    var blocks = groups.map(function (g) {
      return '<div class="pd-est-group" data-group="' + esc(g) + '">' +
        '<p class="pd-est-sublabel">' + esc(GROUP_LABEL[g] || g) + '</p>' +
        '<div class="pd-est-chips" role="group" aria-label="' + esc(GROUP_LABEL[g] || g) + '">' + byGroup[g].join('') + '</div></div>';
    });
    blocks.push('<div class="pd-est-group" data-group="random"><div class="pd-est-chips" role="group" aria-label="おまかせ">' +
      chip(rnd, 'おまかせ（毎問ランダム）') + '</div></div>');
    var cur = api && api.sitById(sel);
    var how = (cur && cur.role === 'attack')
      ? 'ボードごとに、自レンジの内訳を1つ当てます（10問）。'
      : (cur ? 'ボードごとの内訳当てと、必要なフォールド量の線当てが、交互に出ます（10問）。' : '毎問、シチュエーションが変わります。降りる側は、内訳当てと線当てが交互に出ます。攻める側は、内訳当てだけです（10問）。');
    return (
      '<div class="pd-est pd-est-setup" data-phase="setup">' +
        '<section class="pd-card pd-est-q">' +
          '<h2 class="pd-est-title">見積もり</h2>' +
          '<p class="pd-small pd-mute">ランダムなボードで、自分のレンジに何がどれだけ残るかを、4択で当てます。1問5秒で、タップで答えます。</p>' +
          blocks.join('') +
          '<p class="pd-small pd-mute pd-est-how">' + esc(how) + '</p>' +
        '</section>' +
      '</div>' +
      '<div class="pd-bar pd-est-bar">' +
        '<button type="button" class="pd-btn pd-btn-ghost" data-go="home">ホーム</button>' +
        '<button type="button" class="pd-btn pd-btn-primary" data-act="start">始める</button>' +
      '</div>'
    );
  }

  // ---- 帯 ------------------------------------------------------------------

  /** 5区分の帯（弱い順）。asked＝答えに関わる区分の配列、line＝線の位置（%） */
  function bandHtml(item, asked, line) {
    var api = estApi();
    var order = api.BAND_ORDER;
    var bd = item.bd;
    var segs = order.map(function (c) {
      var v = bd[c];
      if (!(v > 0)) return '';
      var isAsked = asked.indexOf(c) >= 0;
      return '<span class="pd-est-seg" data-cat="' + c + '"' + (isAsked ? ' data-asked="1"' : '') + ' style="flex-grow:' + v + '">' +
        (v >= 9 ? '<span class="pd-est-seg-n pd-mono">' + v + '</span>' : '') +
      '</span>';
    }).join('');
    var lineEl = (typeof line === 'number')
      ? '<span class="pd-est-line" style="left:' + line + '%"><span class="pd-est-line-tag pd-mono">線 ' + line + '%</span></span>'
      : '';
    var summary = order.map(function (c) { return api.CAT_LABEL[c] + ' ' + bd[c] + '%'; }).join('、');
    var legend = order.map(function (c) {
      var isAsked = asked.indexOf(c) >= 0;
      return '<li class="pd-est-legend-item"' + (isAsked ? ' data-asked="1"' : '') + '>' +
        '<i class="pd-est-swatch" data-cat="' + c + '" aria-hidden="true"></i>' +
        '<span>' + esc(api.CAT_LABEL[c]) + '</span> <b class="pd-mono">' + bd[c] + '%</b></li>';
    }).join('');
    return (
      '<div class="pd-est-bandwrap' + (lineEl ? ' has-line' : '') + '">' +
        '<div class="pd-est-band" role="img" aria-label="' + esc('内訳（弱い順）：' + summary) + '">' + segs + lineEl + '</div>' +
      '</div>' +
      '<ul class="pd-est-legend">' + legend + '</ul>'
    );
  }

  // ---- 出題・答え合わせ ------------------------------------------------------

  function optsHtml(item, res, revealed) {
    var api = estApi();
    if (item.type === 'A') {
      var btns = item.opts.map(function (v) {
        var state = '';
        var mark = '';
        if (res) {
          if (v === item.answer) { state = 'correct'; mark = '<span class="pd-est-opt-mark" aria-hidden="true">○</span>'; }
          else if (!res.unknown && v === res.pick) { state = 'wrong'; mark = '<span class="pd-est-opt-mark" aria-hidden="true">×</span>'; }
        }
        return '<button type="button" class="pd-est-opt pd-est-opt-num pd-mono" data-act="opt" data-v="' + esc(v) + '"' +
          (state ? ' data-state="' + state + '"' : '') + (revealed ? ' disabled' : '') + '>' +
          esc(v) + '<span class="pd-est-pct">%</span>' + mark + '</button>';
      }).join('');
      return '<div class="pd-q-opts pd-est-opts pd-est-opts-num" role="group" aria-label="選択肢（%）">' + btns + '</div>';
    }
    var list = item.opts.map(function (c) {
      var state = '';
      var mark = '';
      var zero = item.zero.indexOf(c) >= 0;
      if (res) {
        if (c === item.answer) { state = 'correct'; mark = '<span class="pd-est-opt-mark" aria-hidden="true">○</span>'; }
        else if (!res.unknown && c === res.pick) { state = 'wrong'; mark = '<span class="pd-est-opt-mark" aria-hidden="true">×</span>'; }
      }
      return '<button type="button" class="pd-est-opt pd-est-opt-cat" data-act="opt" data-v="' + esc(c) + '"' +
        (state ? ' data-state="' + state + '"' : '') + ((revealed || zero) ? ' disabled' : '') + '>' +
        '<span>' + esc(api.CAT_LABEL[c]) + '</span>' +
        (zero && revealed ? '<span class="pd-est-opt-zero pd-small">0%</span>' : '') + mark + '</button>';
    }).join('');
    return '<div class="pd-q-opts pd-est-opts pd-est-opts-cat" role="group" aria-label="選択肢（区分）">' + list + '</div>';
  }

  function revealBlock(item, res) {
    var api = estApi();
    var head;
    if (res.unknown) head = '<p class="pd-est-verdict" data-ok="0">わからない</p>';
    else head = '<p class="pd-est-verdict" data-ok="' + (res.ok ? '1' : '0') + '">' + (res.ok ? '○ 正解' : '× 不正解') + '</p>';
    if (item.type === 'A') {
      var asked = item.cat === 'air' ? ['aHigh', 'kHigh', 'rest'] : [item.cat];
      return head +
        '<p class="pd-est-expect">実際の値：<span class="pd-mono pd-est-expect-n">' + item.shown + '%</span>' +
          '<span class="pd-small pd-mute">（' + esc(api.ASK_LABEL[item.cat]) + '）</span></p>' +
        bandHtml(item, asked, null);
    }
    return head +
      '<p class="pd-est-expect">' + esc(api.lineSentence(item)) + '</p>' +
      bandHtml(item, [item.answer], item.alpha);
  }

  function marksOf(m) {
    return (m.results || []).map(function (r) {
      return !r ? null : (r.unknown ? 'unk' : (r.ok ? 'ok' : 'ng'));
    });
  }

  function topHtml(m) {
    if (PD.util && typeof PD.util.quizTop === 'function') return PD.util.quizTop(m.idx, m.items.length, marksOf(m));
    return '<div class="pd-q-top"><button type="button" class="pd-q-x" data-go="home" aria-label="練習タブへ戻る">×</button>' +
      '<span class="pd-q-count pd-mono">' + (m.idx + 1) + '/' + m.items.length + '</span></div>';
  }

  function questionHtml(m, item, revealed) {
    var res = revealed ? m.result : null;
    var slot = revealed
      ? '<button type="button" class="pd-btn pd-btn-primary pd-q-next" data-act="next">次へ</button>'
      : '<button type="button" class="pd-q-unknown" data-act="unknown">わからない</button>';
    return (
      '<div class="pd-q pd-est pd-est-' + (revealed ? 'reveal' : 'ask') + '" data-phase="' + (revealed ? 'reveal' : 'ask') + '" data-type="' + esc(item.type) + '" data-opts="' + (item.type === 'A' ? 'num' : 'cat') + '">' +
        topHtml(m) +
        '<div class="pd-q-mid">' +
          (m.note ? '<p class="pd-q-relax pd-small">' + esc(m.note) + '</p>' : '') +
          '<section class="pd-card pd-est-q">' +
            '<p class="pd-est-sit"><span class="pd-est-sit-chip">' + esc(sitLabel(item.sit)) + '</span></p>' +
            '<div class="pd-est-boardrow">' + boardHtml(item.board) + '</div>' +
            '<h2 class="pd-est-question">' + esc(item.q) + '</h2>' +
            (item.type === 'B' ? '<p class="pd-small pd-mute pd-est-note">' + esc(NOTE_B) + '</p>' : '') +
            (res ? revealBlock(item, res) : '') +
          '</section>' +
        '</div>' +
        '<div class="pd-q-dock">' +
          optsHtml(item, res, revealed) +
          '<div class="pd-q-slot">' + slot + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  // ---- 終了 ----------------------------------------------------------------

  function doneHtml(m, ctx) {
    var api = estApi();
    var sum = api.summarize(m.items, m.results);
    var cats = sum.byCat.map(function (c) {
      return '<li class="pd-est-cat"><span>' + esc(c.label) + '</span><span class="pd-mono">' + c.ok + '/' + c.n + '</span></li>';
    }).join('');
    var streak = ctx && ctx.state && ctx.state.counters && ctx.state.counters.streak;
    var streakLine = (streak && Number(streak.n) > 0)
      ? '<p class="pd-small pd-mute">連続 <span class="pd-mono">' + Number(streak.n) + '</span> 日目</p>' : '';
    var worst = api.worstCat(m.items, m.results);
    var f = m.filter || null;
    var filterLine = (f && (f.cat || f.bcls))
      ? '<p class="pd-small pd-mute">絞り込み：' + esc([f.cat ? api.MAP_LABEL[f.cat] : '', f.bcls ? api.BCLS_LABEL[f.bcls] : ''].filter(Boolean).join(' × ')) + '</p>' : '';
    return (
      '<div class="pd-q pd-est pd-est-done" data-phase="done" data-opts="done">' +
        '<div class="pd-q-mid">' +
          '<section class="pd-card pd-est-q">' +
            '<h2 class="pd-est-title">' + sum.total + '問 終了</h2>' +
            '<p class="pd-est-score">正解 <span class="pd-mono pd-est-score-n">' + sum.ok + '</span>/' + sum.total +
              (sum.unknown ? '<span class="pd-small pd-mute">　わからない ' + sum.unknown + '</span>' : '') + '</p>' +
            '<ul class="pd-est-cats">' + cats + '</ul>' +
            filterLine +
            streakLine +
          '</section>' +
        '</div>' +
        '<div class="pd-q-dock pd-q-dock-done">' +
          (worst ? '<button type="button" class="pd-btn pd-btn-primary pd-q-act" data-act="again-weak" data-cat="' + esc(worst.cat) + '">外した区分をもう10問</button>' : '') +
          '<button type="button" class="pd-btn ' + (worst ? 'pd-btn-ghost' : 'pd-btn-primary') + ' pd-q-act" data-act="again">もう10問</button>' +
          '<button type="button" class="pd-btn pd-btn-ghost pd-q-act" data-go="home">練習へ</button>' +
        '</div>' +
      '</div>'
    );
  }

  function html(ctx) {
    var m = ctx && ctx.est;
    if (!estApi()) return '<section class="pd-card"><p class="pd-mute">見積もりの機能が読み込まれていません。ページを開き直してください。</p><p><button type="button" class="pd-btn pd-btn-ghost" data-go="home">ホームに戻る</button></p></section>';
    if (!m || m.phase === 'setup') return setupHtml(m);
    if (m.phase === 'done') return doneHtml(m, ctx);
    var item = m.items && m.items[m.idx];
    if (!item) return setupHtml(m);
    return questionHtml(m, item, m.phase === 'reveal');
  }

  // ---- 結線 ----------------------------------------------------------------

  function call(fn, args) { if (typeof fn === 'function') fn.apply(null, args || []); }

  function onAct(ctx, act, btn) {
    var m = ctx && ctx.est;
    if (act === 'sel') call(ctx.estSelect, [btn.getAttribute('data-v')]);
    else if (act === 'start') call(ctx.estStart, [m && m.sel]);
    else if (act === 'again') call(ctx.estStart, [m && m.sel, m && m.filter]);
    else if (act === 'again-weak') call(ctx.estStart, [m && m.sel, { cat: btn.getAttribute('data-cat') }]);
    else if (act === 'unknown') call(ctx.estPick, [null]);
    else if (act === 'next') call(ctx.estNext, []);
    else if (act === 'opt') {
      var item = m && m.items && m.items[m.idx];
      var v = btn.getAttribute('data-v');
      call(ctx.estPick, [item && item.type === 'A' ? Number(v) : v]);
    }
  }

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
      if (a.disabled || a.getAttribute('aria-disabled') === 'true') return;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      onAct(ctx, a.getAttribute('data-act'), a);
    });
  }

  return { render: render, html: html };
})();

if (typeof module !== 'undefined') module.exports = PD.ui.est;
