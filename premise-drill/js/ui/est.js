// premise-drill: PD.ui.est。見積もり練習の画面（開始 → 出題 → 答え合わせ → 終了）。
// 開始画面の切り替え：「内訳」（PD.est の種類 A）／「フォールド判断」（PD.solved。受ける側。種類 D／N／P。ctx.est.mode='rank'）／
//   「ベット判断」（PD.solved。打つ側。種類 J／Q／R／H。ctx.est.mode='bet'）。どちらもソルバーで解いたボードの答え。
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
  if (!PD.flags) { try { require('../flags'); } catch (e) { /* 無ければ「調べたら違った」を出さない */ } }
}

PD.ui.est = (function () {
  'use strict';

  var SUIT_SYM = { s: '♠', h: '♥', d: '♦', c: '♣' };
  var SUIT_NAME = { s: 'スペード', h: 'ハート', d: 'ダイヤ', c: 'クラブ' };
  var GROUP_LABEL = { defend: '受ける側', attack: '打つ側' };
  var HOW_COUNT = 'ボードごとに、自レンジの内訳を1つ当てます（10問）。';
  var HOW_RANDOM = '毎問、シチュエーションが変わります。ボードごとに、自レンジの内訳を1つ当てます（10問）。';
  var HOW_SOLVED = 'ソルバーで実際に解いたボードから出します。相手のベットに、このハンドでフォールドするか、コールするか、レイズするかを答えます。フォールドする量を当てる問題も混ざります（10問）。';
  var HOW_BET = 'ソルバーで実際に解いたボードから出します。打つ側の席で、ベットするかチェックするかを答えます。相手が何をフォールドするかを見る問題も混ざります（10問）。';
  var NO_DATA = '解いたデータを読み込めませんでした。通信できる場所で開き直してください。';
  var SOURCE_NOTE = '混ざるハンドは出題していません。';
  var RATE_NOTE = 'この表の割合は、ベットサイズが 33% と 75% の2種類だけの解のものです。GTO Wizard（サイズが4種類）とは 10pt ほどずれることがあります。数字は覚えず、どの区分がよく打つかだけを見てください。';
  /** GTO Wizard と照合済みの場面（受ける側の id → 照合したボードの枚数）。フォールド判断・ベット判断で別。照合したら足す */
  var CHECKED_SITS = { fold: { bb_call_btn: 3, bb_call_utg: 2, bb_call_hj: 2, bb_call_co: 2, bb_call_sb: 2, btn_call_3bet: 3 }, bet: { bb_call_btn: 3, bb_call_utg: 1, bb_call_co: 1, bb_call_sb: 1 } };
  function checkedNote(item) {
    var n = CHECKED_SITS[isBet(item) ? 'bet' : 'fold'][item.sit];
    var base = n ? 'GTO Wizard と' + n + '枚のボードで照合済みです（ハンドの種類ごとに比べて、はっきりした種類の向きは、すべて一致）。' : UNCHECKED_NOTE;
    return base + crNote(item);
  }
  /** コールかレイズかの照合（3択の問題にだけ足す）。照合した場面だけ結果を書き、ほかは「まだ」と書く */
  var CR_CHECKED = { bb_call_btn: 'コールかレイズかは、3枚のボードで比べました。コールの答えはすべて一致、レイズの答えは6種類のうち5種類が一致です。' };
  var CR_UNCHECKED = 'コールかレイズかは、この場面ではまだ照合していません。';
  function crNote(item) {
    if (!item || isBet(item) || !item.opts || item.opts.indexOf('call') < 0) return '';
    return CR_CHECKED[item.sit] || CR_UNCHECKED;
  }
  var UNCHECKED_NOTE = 'この場面は、GTO Wizard との照合がまだです。';
  var BTN_LABEL = { fold: 'フォールド', keep: '続ける', call: 'コール', raise: 'レイズ', bet: 'ベット', check: 'チェック' };
  var BL_MORE = 'このハンドを持っていると、相手のフォールドは少し増えます（相手が続けるハンドの一部を、自分が持っているため）。';
  var BL_LESS = 'このハンドを持っていると、相手のフォールドは少し減ります（相手がフォールドするハンドの一部を、自分が持っているため）。';
  var PREMISE_EACH = '場面ごとの前提は、出題のときに表示します。';

  function isBet(item) { return !!item && (item.type === 'J' || item.type === 'Q' || item.type === 'R' || item.type === 'H'); }
  /** 解いたボードの出題（フォールド判断 D／N／P、ベット判断 J／Q／R／H） */
  function isSolved(item) { return !!item && (item.type === 'D' || item.type === 'N' || item.type === 'P' || isBet(item)); }
  function hasHero(item) { return !!item && (item.type === 'D' || item.type === 'J' || item.type === 'H'); }
  function solvedApi() { return PD.solved || null; }
  /** 解いたデータが読み込めている場面の id（mode 'rank'＝フォールド判断（受ける席）／'bet'＝ベット判断（打つ席）） */
  function sitsFor(mode) {
    var api = solvedApi();
    if (!api) return [];
    if (mode === 'bet') return typeof api.ipSits === 'function' ? api.ipSits() : [];
    return typeof api.sits === 'function' ? api.sits() : [];
  }
  /** 開始画面で選んでいるもの：場面の id か おまかせ（RANDOM_SEL）。使えない選択は使える最初の場面に寄せる。場面が無ければ null */
  function selFor(m, mode) {
    var list = sitsFor(mode);
    if (!list.length) return null;
    var rnd = estApi() ? estApi().RANDOM_SEL : 'random';
    var sel = m && m.sel;
    if (sel === rnd || list.indexOf(sel) >= 0) return sel;
    return list[0];
  }
  /** 場面のチップの名前（受ける席の練習は受ける席、打つ席の練習は打つ席の登録簿の short） */
  function chipLabel(sit, mode) {
    var S = solvedApi();
    return sitLabelShort(mode === 'bet' ? S.meta(sit).ipSit : sit);
  }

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

  function modeSwitchHtml(mode) {
    function modeBtn(id, label) {
      var on = id === mode;
      return '<button type="button" class="pd-chip pd-est-mode-btn' + (on ? ' on' : '') + '" data-act="mode" data-v="' + id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
    }
    return solvedApi()
      ? '<div class="pd-est-modes" role="group" aria-label="練習の種類">' + modeBtn('count', '内訳') + modeBtn('rank', 'フォールド判断') + modeBtn('bet', 'ベット判断') + '</div>'
      : '';
  }

  function barHtml(canStart) {
    return '<div class="pd-bar pd-est-bar">' +
      '<button type="button" class="pd-btn pd-btn-ghost" data-go="home">ホーム</button>' +
      '<button type="button" class="pd-btn pd-btn-primary" data-act="start"' + (canStart ? '' : ' disabled aria-disabled="true"') + '>始める</button>' +
    '</div>';
  }

  /** 解いたボードの枚数（読み込み済みの数つき）と前提（データの note）。おまかせは合計の枚数と、前提は出題のときに出す旨の1行 */
  function metaHtml(S, mode, sel) {
    var rnd = estApi().RANDOM_SEL;
    var cnt = 0;
    var ld = 0;
    var list = sel === rnd ? sitsFor(mode) : [sel];
    list.forEach(function (k) { var mt = S.meta(k); cnt += mt.count; ld += mt.loaded; });
    return '<p class="pd-small pd-mute pd-est-solved-meta">解いたボード：<span class="pd-mono">' + cnt + '</span> 枚（読み込み済み <span class="pd-mono">' + ld + '</span> 枚）</p>' +
      (sel === rnd
        ? '<p class="pd-small pd-mute pd-est-solved-note">' + esc(PREMISE_EACH) + '</p>'
        : (S.meta(sel).note ? '<p class="pd-small pd-mute pd-est-solved-note">' + esc(S.meta(sel).note) + '</p>' : ''));
  }

  /** 開始画面（フォールド判断・ベット判断）：データのある場面をチップで並べる＋おまかせ。読み込めなければ理由を出して始められない */
  function setupSolvedHtml(m, mode) {
    var S = solvedApi();
    var sel = selFor(m, mode);
    var isBetMode = mode === 'bet';
    var group = isBetMode ? 'attack' : 'defend';
    var body;
    if (sel) {
      var rnd = estApi().RANDOM_SEL;
      var chip = function (id, label) {
        var on = id === sel;
        return '<button type="button" class="pd-chip pd-est-chip' + (on ? ' on' : '') + '" data-act="sel" data-v="' + esc(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
      };
      var chips = sitsFor(mode).map(function (id) { return chip(id, chipLabel(id, mode)); }).join('');
      body =
        '<div class="pd-est-group" data-group="' + group + '"><p class="pd-est-sublabel">' + esc(GROUP_LABEL[group]) + '</p>' +
          '<div class="pd-est-chips" role="group" aria-label="' + esc(GROUP_LABEL[group]) + '">' + chips + '</div></div>' +
        '<div class="pd-est-group" data-group="random"><div class="pd-est-chips" role="group" aria-label="おまかせ">' +
          chip(rnd, 'おまかせ（毎問ランダム）') + '</div></div>' +
        '<p class="pd-small pd-mute pd-est-how">' + esc(isBetMode ? HOW_BET : HOW_SOLVED) + '</p>' +
        metaHtml(S, mode, sel);
    } else {
      body = '<p class="pd-est-nodata" role="alert">' + esc(NO_DATA) + '</p>';
    }
    return (
      '<div class="pd-est pd-est-setup" data-phase="setup" data-mode="' + mode + '">' +
        '<section class="pd-card pd-est-q">' +
          '<h2 class="pd-est-title">見積もり</h2>' +
          modeSwitchHtml(mode) +
          body +
        '</section>' +
      '</div>' +
      barHtml(!!sel)
    );
  }

  function sitLabelShort(id) {
    var api = estApi();
    var sit = api && api.sitById(id);
    return sit ? (sit.short || sit.label) : id;
  }

  function setupHtml(m) {
    var api = estApi();
    if (m && (m.mode === 'rank' || m.mode === 'bet') && solvedApi()) return setupSolvedHtml(m, m.mode);
    var sits = api ? (typeof api.orderedSits === 'function' ? api.orderedSits() : api.SITUATIONS) : [];
    var sel = (m && m.sel) || (sits[0] && sits[0].id);
    // 登録簿に無い選択（鍵を消した後など）は先頭に寄せる。おまかせはそのまま
    if (api && sel !== api.RANDOM_SEL && !sits.some(function (s) { return s.id === sel; })) sel = sits[0] && sits[0].id;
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
    var how = sel === rnd ? HOW_RANDOM : HOW_COUNT;
    return (
      '<div class="pd-est pd-est-setup" data-phase="setup" data-mode="count">' +
        '<section class="pd-card pd-est-q">' +
          '<h2 class="pd-est-title">見積もり</h2>' +
          modeSwitchHtml('count') +
          '<p class="pd-small pd-mute">ランダムなボードで、自分のレンジに何がどれだけ残るかを、4択で当てます。1問5秒で、タップで答えます。</p>' +
          blocks.join('') +
          '<p class="pd-small pd-mute pd-est-how">' + esc(how) + '</p>' +
        '</section>' +
      '</div>' +
      barHtml(true)
    );
  }

  // ---- 帯 ------------------------------------------------------------------

  /** 5区分の帯（弱い順）。asked＝答えに関わる区分の配列 */
  function bandHtml(item, asked) {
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
    var summary = order.map(function (c) { return api.CAT_LABEL[c] + ' ' + bd[c] + '%'; }).join('、');
    var legend = order.map(function (c) {
      var isAsked = asked.indexOf(c) >= 0;
      return '<li class="pd-est-legend-item"' + (isAsked ? ' data-asked="1"' : '') + '>' +
        '<i class="pd-est-swatch" data-cat="' + c + '" aria-hidden="true"></i>' +
        '<span>' + esc(api.CAT_LABEL[c]) + '</span> <b class="pd-mono">' + bd[c] + '%</b></li>';
    }).join('');
    return (
      '<div class="pd-est-bandwrap">' +
        '<div class="pd-est-band" role="img" aria-label="' + esc('内訳：' + summary) + '">' + segs + '</div>' +
      '</div>' +
      '<ul class="pd-est-legend">' + legend + '</ul>'
    );
  }

  // ---- 出題・答え合わせ ------------------------------------------------------

  function resultMark(item, v, res) {
    if (!res) return { state: '', mark: '' };
    if (v === item.answer) return { state: 'correct', mark: '<span class="pd-est-opt-mark" aria-hidden="true">○</span>' };
    if (!res.unknown && v === res.pick) return { state: 'wrong', mark: '<span class="pd-est-opt-mark" aria-hidden="true">×</span>' };
    return { state: '', mark: '' };
  }

  /** 判断（D）は横2つ、区分の割合（P）は4つの帯（2×2） */
  function solvedOptsHtml(item, res, revealed) {
    var S = solvedApi();
    var isD = item.type === 'D' || item.type === 'J';
    var btns = item.opts.map(function (v) {
      var rm = resultMark(item, v, res);
      var label = isD ? (BTN_LABEL[v] || v) : ((S && S.BAND_LABEL[v]) || v);
      return '<button type="button" class="pd-est-opt pd-keycap ' + (isD ? 'pd-est-opt-duo' : 'pd-est-opt-rank') + '" data-act="opt" data-v="' + esc(v) + '"' +
        (rm.state ? ' data-state="' + rm.state + '"' : '') + (revealed ? ' disabled' : '') + '>' +
        '<span class="pd-est-opt-main">' + esc(label) + '</span>' + rm.mark + '</button>';
    }).join('');
    return '<div class="pd-q-opts pd-est-opts pd-est-opts-rank" role="group" aria-label="' + (item.type === 'J' ? '選択肢（ベットかチェックか）' : (isD ? (item.opts.length === 3 ? '選択肢（フォールド・コール・レイズ）' : '選択肢（フォールドか続けるか）') : (isBet(item) ? '選択肢（割合）' : '選択肢（フォールドする割合）'))) + '">' + btns + '</div>';
  }

  /** 区分ごとの表（そのボード・そのサイズ）。asked＝自分のハンドの区分／聞かれた区分に印 */
  function solvedTableHtml(item) {
    var S = solvedApi();
    var rows = S.catRows(item.sit, item.board, item.size);
    if (!rows.length) return '';
    var body = rows.map(function (r) {
      return '<tr data-cat="' + esc(r.cat) + '"' + (r.cat === item.cat ? ' data-asked="1"' : '') + '>' +
        '<th scope="row">' + esc(r.label) + '</th>' +
        '<td class="pd-mono">' + r.share + '%</td>' +
        '<td><span class="pd-est-foldbar"><span class="pd-est-foldtrack" aria-hidden="true"><i style="width:' + r.fold + '%"></i></span>' +
          '<span class="pd-mono">' + r.fold + '%</span></span></td>' +
      '</tr>';
    }).join('');
    return '<table class="pd-est-ctab">' +
      '<caption class="pd-small pd-mute">' + esc(item.size + '% ベットへの、区分ごとの様子') + '</caption>' +
      '<thead><tr><th scope="col">区分</th><th scope="col">レンジに占める割合</th><th scope="col">フォールドする割合</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>';
  }

  /** 13×13 のレンジ表（解いたデータから）。pd-hm-* は ui-memo.css と共通 */
  function solvedGridHtml(item) {
    var S = solvedApi();
    var dec = S && S.decode(item.sit, item.board);
    if (!dec) return '';
    var heroHand = item.hero ? item.hero.hand : null;
    var cells = S.cellView(dec, item.size, heroHand);
    var html = cells.map(function (c) {
      return '<span class="pd-hm-cell" data-kind="' + c.kind + '"' + (c.part ? ' data-part="1"' : '') + (c.target ? ' data-target="1"' : '') + '>' +
        ((c.kind === 'none' && !c.target) ? '' : esc(c.hand)) + '</span>';
    }).join('');
    return '<div class="pd-hm pd-est-rankgrid">' +
      '<div class="pd-hm-grid" role="img" aria-label="' + esc('レンジ表（フォールドとコールかレイズ。' + (heroHand ? '太枠が自分のハンド ' + heroHand : '')) + '）">' + html + '</div>' +
      '<ul class="pd-hm-legend pd-small">' +
        '<li data-k="fold">フォールド</li>' +
        '<li data-k="keep">コールかレイズ</li>' +
        '<li data-k="part">混ざる</li>' +
        (heroHand ? '<li data-k="target">自分のハンド（太枠）</li>' : '') +
      '</ul></div>';
  }

  /** 打つ側の区分ごとの表（そのボード）。asked＝自分のハンドの区分／聞かれた区分に印 */
  function ipTableHtml(item) {
    var S = solvedApi();
    var rows = S.ipCatRows(item.sit, item.board);
    if (!rows.length) return '';
    var body = rows.map(function (r) {
      return '<tr data-cat="' + esc(r.cat) + '"' + (r.cat === item.cat ? ' data-asked="1"' : '') + '>' +
        '<th scope="row">' + esc(r.label) + '</th>' +
        '<td class="pd-mono">' + r.share + '%</td>' +
        '<td><span class="pd-est-foldbar"><span class="pd-est-foldtrack" aria-hidden="true"><i style="width:' + r.bet + '%"></i></span>' +
          '<span class="pd-mono">' + r.bet + '%</span></span></td>' +
      '</tr>';
    }).join('');
    return '<table class="pd-est-ctab">' +
      '<caption class="pd-small pd-mute">このボードでの、区分ごとの様子</caption>' +
      '<thead><tr><th scope="col">区分</th><th scope="col">レンジに占める割合</th><th scope="col">ベットする割合</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>' +
      '<p class="pd-small pd-mute pd-est-note pd-est-ratenote">' + esc(RATE_NOTE) + '</p>';
  }

  /** 打つ側の13×13のレンジ表（ベット／チェック／混ざる） */
  function ipGridHtml(item) {
    var S = solvedApi();
    var dec = S && S.decodeIp(item.sit, item.board);
    if (!dec) return '';
    var heroHand = item.hero ? item.hero.hand : null;
    var cells = S.ipCellView(dec, heroHand);
    var html = cells.map(function (c) {
      return '<span class="pd-hm-cell" data-kind="' + c.kind + '"' + (c.part ? ' data-part="1"' : '') + (c.target ? ' data-target="1"' : '') + '>' +
        ((c.kind === 'none' && !c.target) ? '' : esc(c.hand)) + '</span>';
    }).join('');
    return '<div class="pd-hm pd-est-rankgrid pd-est-betgrid">' +
      '<div class="pd-hm-grid" role="img" aria-label="' + esc('レンジ表（ベットとチェック。' + (heroHand ? '太枠が自分のハンド ' + heroHand : '')) + '）">' + html + '</div>' +
      '<ul class="pd-hm-legend pd-small">' +
        '<li data-k="bet">ベット</li>' +
        '<li data-k="check">チェック</li>' +
        '<li data-k="part">混ざる</li>' +
        (heroHand ? '<li data-k="target">自分のハンド（太枠）</li>' : '') +
      '</ul></div>';
  }

  /** ハンドを持っているときの、相手のフォールドの増減（＝ほぼ変わらないときは出さない） */
  function blLine(item) {
    var bl = item.hero && item.hero.bl;
    return bl === '+' ? BL_MORE : (bl === '-' ? BL_LESS : '');
  }

  function pctText(x) { return String(Math.round(x * 10) / 10); }

  function solvedAnswerLine(item) {
    var S = solvedApi();
    if (item.type === 'J') return '解：' + item.hero.hand + ' は、ほぼ毎回' + (item.answer === 'bet' ? 'ベットします。' : 'チェックします。');
    if (item.type === 'Q') {
      var q = S.ipTotals(item.sit, item.board) || { check: item.value, bet33: 0, bet75: 0 };
      return '解：' + S.meta(item.sit).betSeat + ' は全体の ' + pctText(q.check) + '% をチェックします（33% ベット ' + pctText(q.bet33) + '%、75% ベット ' + pctText(q.bet75) + '%）。';
    }
    if (item.type === 'R') return '解：' + S.CAT_LABEL[item.cat] + 'の ' + pctText(item.value) + '% をベットします。';
    if (item.type === 'H') {
      return '解：' + S.meta(item.sit).defSeat + ' は ' + item.size + '% ベットに全体の ' + pctText(item.value) + '% をフォールドします。そのうち、いま ' + item.hero.hand + ' に勝っているのは ' + S.BAND_LABEL[item.answer] + ' です。';
    }
    if (item.type === 'D') return '解：' + item.hero.hand + ' は、ほぼ毎回' + ({ fold: 'フォールドします。', call: 'コールします。', raise: 'レイズします。' }[item.answer] || '続けます。');
    if (item.type === 'N') {
      var t = S.totals(item.sit, item.board, item.size) || { fold: item.value, call: 0, raise: 0 };
      return '解：' + S.meta(item.sit).defSeat + ' は全体の ' + pctText(t.fold) + '% をフォールドします（コール ' + pctText(t.call) + '%、レイズ ' + pctText(t.raise) + '%）。';
    }
    return '解：' + S.CAT_LABEL[item.cat] + 'の ' + pctText(item.value) + '% をフォールドします。';
  }

  function solvedSourceLine(item) {
    var S = solvedApi();
    return '出どころ：ソルバーで解いた解（' + S.meta(item.sit).potName + '・' + S.count(item.sit) + ' 枚のうちの1枚）。' + SOURCE_NOTE + checkedNote(item);
  }

  /** その場面の前提（データの note）。無ければ空 */
  function premiseHtml(item) {
    var n = solvedApi().meta(item.sit).note;
    return n ? '<p class="pd-small pd-mute pd-est-note pd-est-premise">' + esc(n) + '</p>' : '';
  }

  function optsHtml(item, res, revealed) {
    if (isSolved(item) && item.type !== 'N' && item.type !== 'Q') return solvedOptsHtml(item, res, revealed);
    if (item.type === 'A' || item.type === 'N' || item.type === 'Q') {
      var btns = item.opts.map(function (v) {
        var state = '';
        var mark = '';
        if (res) {
          if (v === item.answer) { state = 'correct'; mark = '<span class="pd-est-opt-mark" aria-hidden="true">○</span>'; }
          else if (!res.unknown && v === res.pick) { state = 'wrong'; mark = '<span class="pd-est-opt-mark" aria-hidden="true">×</span>'; }
        }
        return '<button type="button" class="pd-est-opt pd-keycap pd-est-opt-num pd-mono" data-act="opt" data-v="' + esc(v) + '"' +
          (state ? ' data-state="' + state + '"' : '') + (revealed ? ' disabled' : '') + '>' +
          esc(v) + '<span class="pd-est-pct">%</span>' + mark + '</button>';
      }).join('');
      return '<div class="pd-q-opts pd-est-opts pd-est-opts-num" role="group" aria-label="選択肢（%）">' + btns + '</div>';
    }
  }

  var SOLVED_KIND_LABEL = { D: '判断', N: '全体の量', P: '区分の割合', J: '判断', Q: '全体の量', R: '区分の割合', H: '降ろせるハンド' };

  /**
   * 「調べたら違った」の記録になる { kind, ref, shown }。
   * フォールド判断の ref は、画面に出したスート入れ替え後ではなく元のボードとハンド（調べ直すときに元データと照らせるように）
   */
  function flagEntry(item) {
    if (!item) return null;
    var F = PD.flags;
    var suit = F && typeof F.suitText === 'function' ? F.suitText : function (x) { return x; };
    if (!isSolved(item)) {
      return {
        kind: 'est',
        ref: [sitLabel(item.sit), suit(item.board), item.q].join('｜'),
        shown: item.shown + '%'
      };
    }
    var S = solvedApi();
    if (isBet(item)) {
      var bp = [sitLabel(item.ipSit), suit(item.board) + '（元の並び）'];
      if (hasHero(item)) bp.push(item.hero.hand);
      if (item.type === 'H') bp.push(item.size + '% ベット');
      bp.push('ベット判断');
      bp.push(SOLVED_KIND_LABEL[item.type] + (item.type === 'R' && S && S.CAT_LABEL ? '（' + S.CAT_LABEL[item.cat] + '）' : ''));
      var bshown;
      if (item.type === 'J') bshown = BTN_LABEL[item.answer];
      else if (item.type === 'H') bshown = (S && S.BAND_LABEL[item.answer]) || String(item.answer);
      else bshown = pctText(item.value) + '%';
      return { kind: 'bet', ref: bp.join('｜'), shown: bshown };
    }
    var parts = [sitLabel(item.sit), suit(item.board) + '（元の並び）'];
    if (item.type === 'D' && item.hero) parts.push(item.hero.hand);
    parts.push(item.size + '% ベット');
    parts.push((SOLVED_KIND_LABEL[item.type] || '') + (item.type === 'P' && S && S.CAT_LABEL ? '（' + S.CAT_LABEL[item.cat] + '）' : ''));
    var shown;
    if (item.type === 'D') shown = BTN_LABEL[item.answer] || String(item.answer);
    else if (item.type === 'N') {
      var t = S && S.totals(item.sit, item.board, item.size);
      shown = pctText(t ? t.fold : item.value) + '%';
    } else shown = pctText(item.value) + '%';
    return { kind: 'solved', ref: parts.join('｜'), shown: shown };
  }

  function flagBox(item) {
    var F = PD.flags;
    var e = flagEntry(item);
    return (F && typeof F.boxHtml === 'function' && e) ? F.boxHtml(e) : '';
  }

  function revealBlock(item, res) {
    var api = estApi();
    var head;
    if (res.unknown) head = '<p class="pd-est-verdict" data-ok="0">わからない</p>';
    else head = '<p class="pd-est-verdict pd-stamp" data-ok="' + (res.ok ? '1' : '0') + '">' + (res.ok ? '○ 正解' : '× 不正解') + '</p>';
    if (isBet(item)) {
      var bl = blLine(item);
      return head +
        '<p class="pd-est-expect">' + esc(solvedAnswerLine(item)) + '</p>' +
        ((bl && (item.type === 'H' || item.type === 'J')) ? '<p class="pd-small pd-est-bl">' + esc(bl) + '</p>' : '') +
        ipTableHtml(item) +
        ipGridHtml(item) +
        '<p class="pd-small pd-mute pd-est-note">' + esc(solvedSourceLine(item)) + '</p>' +
        premiseHtml(item) +
        flagBox(item);
    }
    if (isSolved(item)) {
      return head +
        '<p class="pd-est-expect">' + esc(solvedAnswerLine(item)) + '</p>' +
        solvedTableHtml(item) +
        solvedGridHtml(item) +
        '<p class="pd-small pd-mute pd-est-note">' + esc(solvedSourceLine(item)) + '</p>' +
        premiseHtml(item) +
        flagBox(item);
    }
    var asked = item.cat === 'air' ? ['aHigh', 'kHigh', 'rest'] : [item.cat];
    return head +
      '<p class="pd-est-expect">実際の値：<span class="pd-mono pd-est-expect-n">' + item.shown + '%</span>' +
        '<span class="pd-small pd-mute">（' + esc(api.ASK_LABEL[item.cat]) + '）</span></p>' +
      bandHtml(item, asked) +
      flagBox(item);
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

  /** 前提の行＋テーブル（相手の席・アクション・ボード・自分の席）＋自分のハンド */
  function tableAreaHtml(item, dispBoard, revealed) {
    var U = PD.util;
    var solved = isSolved(item);
    var meta = solved ? solvedApi().meta(item.sit) : null;
    var pm = (!solved && U && typeof U.premise === 'function') ? U.premise(item.sit) : null;
    var me = null, op = null, pill = '';
    if (solved) {
      if (isBet(item)) {
        me = meta.betSeat; op = meta.defSeat;
        if (meta.mode === 'ipbet') pill = esc(meta.defSeat) + ' がチェック';
      } else {
        me = meta.defSeat; op = meta.betSeat;
        pill = '<span class="pd-table-chip"></span>' + esc(meta.betSeat) + ' が <b>' + esc(item.size) + '%</b> ベット';
      }
    } else if (pm) { me = pm.me; op = pm.op; }
    var prem = U && typeof U.premHtml === 'function'
      ? (solved ? U.premHtml(item.sit, { pot: meta.potName }) : U.premHtml(item.sit)) : '';
    var seat = function (role, s) { return s && U && typeof U.seatHtml === 'function' ? U.seatHtml(role, s) : ''; };
    var table =
      '<div class="pd-table" role="group" aria-label="' + esc(sitLabel(isBet(item) ? item.ipSit : item.sit)) + '">' +
        seat('op', op) +
        (pill ? '<p class="pd-table-act">' + pill + '</p>' : '') +
        '<div class="pd-table-board">' + boardHtml(dispBoard) + '</div>' +
        seat('me', me) +
      '</div>';
    var hand = hasHero(item)
      ? '<div class="pd-hand' + (revealed ? ' pd-hand-small' : '') + '">' + boardHtml(item.display ? item.display.hero : item.hero.cards) + '</div>' : '';
    return prem + table + hand;
  }

  function questionHtml(m, item, revealed) {
    var res = revealed ? m.result : null;
    var slot = revealed
      ? '<button type="button" class="pd-btn pd-btn-primary pd-q-next" data-act="next">次へ</button>'
      : '<button type="button" class="pd-q-unknown" data-act="unknown">わからない</button>';
    var solved = isSolved(item);
    var optsKind = (item.type === 'D' || item.type === 'J') ? ((item.type === 'D' && item.opts && item.opts.length === 3) ? 'trio' : 'duo') : 'num';
    var dispBoard = solved && item.display ? item.display.board : item.board;
    return (
      '<div class="pd-q pd-est pd-est-' + (revealed ? 'reveal' : 'ask') + '" data-phase="' + (revealed ? 'reveal' : 'ask') + '" data-type="' + esc(item.type) + '" data-opts="' + optsKind + '">' +
        topHtml(m) +
        '<div class="pd-q-mid">' +
          (m.note ? '<p class="pd-q-relax pd-small">' + esc(m.note) + '</p>' : '') +
          '<section class="pd-est-q' + (revealed ? ' pd-nodeal' : '') + '">' +
            tableAreaHtml(item, dispBoard, revealed) +
            '<h2 class="pd-est-question">' + esc(item.q) + '</h2>' +
            (res ? '<div class="pd-est-res">' + revealBlock(item, res) + '</div>' : '') +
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
    var solved = isSolved(m.items && m.items[0]) && !!solvedApi();
    var sum = solved ? solvedApi().summarize(m.items, m.results) : api.summarize(m.items, m.results);
    var cats = (solved ? sum.byType : sum.byCat).map(function (c) {
      return '<li class="pd-est-cat"><span>' + esc(c.label) + '</span><span class="pd-mono">' + c.ok + '/' + c.n + '</span></li>';
    }).join('');
    var streak = ctx && ctx.state && ctx.state.counters && ctx.state.counters.streak;
    var streakLine = (streak && Number(streak.n) > 0)
      ? '<p class="pd-small pd-mute">連続 <span class="pd-mono">' + Number(streak.n) + '</span> 日目</p>' : '';
    var worst = solved ? null : api.worstCat(m.items, m.results);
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
          '<button type="button" class="pd-btn pd-btn-ghost pd-q-act" data-go="home">' + (solved ? 'ホーム' : '練習へ') + '</button>' +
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
    else if (act === 'mode') call(ctx.estMode, [btn.getAttribute('data-v')]);
    else if (act === 'start') call(ctx.estStart, [m && m.sel]);
    else if (act === 'again') call(ctx.estStart, [m && m.sel, m && m.filter, m && m.mode]);
    else if (act === 'again-weak') call(ctx.estStart, [m && m.sel, { cat: btn.getAttribute('data-cat') }]);
    else if (act === 'unknown') call(ctx.estPick, [null]);
    else if (act === 'next') call(ctx.estNext, []);
    else if (act === 'opt') {
      var item = m && m.items && m.items[m.idx];
      var v = btn.getAttribute('data-v');
      call(ctx.estPick, [item && (item.type === 'A' || item.type === 'N' || item.type === 'Q') ? Number(v) : v]);
    }
  }

  function render(rootEl, ctx) {
    if (!rootEl) return;
    ctx = ctx || {};
    rootEl.innerHTML = html(ctx);
    if (typeof rootEl.addEventListener !== 'function') return;
    if (PD.flags && typeof PD.flags.attach === 'function') {
      PD.flags.attach(rootEl, function () {
        var m = ctx.est;
        var item = m && m.phase === 'reveal' && m.items && m.items[m.idx];
        return item ? flagEntry(item) : null;
      }, ctx.flagHold);
    }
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

  return {
    render: render,
    html: html,
    // 補助（契約外・テスト用）
    flagEntry: flagEntry
  };
})();

if (typeof module !== 'undefined') module.exports = PD.ui.est;
