// premise-drill: PD.util（T0）。純粋・依存なし。SPEC ⑫ の契約：
//   esc / id / today / dateOf / rng(mulberry32) / pick / weighted / clamp
// 加えて、タップ式の出題画面（見積もり・暗記 pick）が共有する上部の組み立て quizTop。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

PD.util = (function () {
  'use strict';

  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  /** HTML エスケープ。null/undefined は空文字 */
  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; });
  }

  /** prefix + '_' + base36(now) + rand */
  function id(prefix) {
    var now = Date.now().toString(36);
    var rand = Math.random().toString(36).slice(2, 8);
    return String(prefix || 'x') + '_' + now + rand;
  }

  /** ローカル日付 'YYYY-MM-DD' */
  function today() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = '0' + m;
    if (day.length < 2) day = '0' + day;
    return y + '-' + m + '-' + day;
  }

  /**
   * 記録の時刻（ISO 文字列。UTC）→ その端末のローカル日付 'YYYY-MM-DD'。
   * 文字列の先頭10文字を切ると UTC の日付になり、日本では 0:00〜9:00 の記録が「前の日」に数えられてしまう。
   * 読めない値は ''。
   */
  function dateOf(at) {
    if (typeof at !== 'string' || !at) return '';
    var t = Date.parse(at);
    if (isNaN(t)) return /^\d{4}-\d{2}-\d{2}/.test(at) ? at.slice(0, 10) : '';
    var d = new Date(t);
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = '0' + m;
    if (day.length < 2) day = '0' + day;
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /** mulberry32。seed が数値でなければランダムに採る。戻りは [0,1) */
  function rng(seed) {
    var a = (typeof seed === 'number' && isFinite(seed)) ? (seed >>> 0) : (Math.floor(Math.random() * 4294967296) >>> 0);
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** 配列から1つ。r は [0,1) を返す関数（省略時 Math.random） */
  function pick(arr, r) {
    if (!arr || !arr.length) return undefined;
    var f = typeof r === 'function' ? r : Math.random;
    var i = Math.floor(f() * arr.length);
    if (i >= arr.length) i = arr.length - 1;
    return arr[i];
  }

  /** {w:number} を持つ要素から重み付きで1つ。w<=0 は選ばれない */
  function weighted(items, r) {
    if (!items || !items.length) return undefined;
    var f = typeof r === 'function' ? r : Math.random;
    var total = 0;
    var i;
    for (i = 0; i < items.length; i++) {
      var w = Number(items[i] && items[i].w) || 0;
      if (w > 0) total += w;
    }
    if (total <= 0) return items[0];
    var x = f() * total;
    for (i = 0; i < items.length; i++) {
      var wi = Number(items[i] && items[i].w) || 0;
      if (wi <= 0) continue;
      x -= wi;
      if (x < 0) return items[i];
    }
    return items[items.length - 1];
  }

  function clamp(n, lo, hi) {
    n = Number(n);
    if (isNaN(n)) n = lo;
    return Math.min(hi, Math.max(lo, n));
  }

  /**
   * タップ式の出題画面の上部：左に「×」（練習タブへ戻る）、中央に問題数ぶんの区切りの進捗バー、右に「3/10」。
   * marks[i] = 'ok'（正解）|'ng'（不正解）|'unk'（わからない）|それ以外（未回答）。色だけに頼らないよう aria-label に「3/10」を持たせる。
   * 純粋（document 不使用）。
   */
  function quizTop(idx, total, marks) {
    idx = Math.max(0, Number(idx) || 0);
    total = Math.max(0, Number(total) || 0);
    marks = Array.isArray(marks) ? marks : [];
    var label = (idx + 1) + '/' + total;
    var segs = '';
    for (var i = 0; i < total; i++) {
      var r = (marks[i] === 'ok' || marks[i] === 'ng' || marks[i] === 'unk') ? marks[i] : 'todo';
      segs += '<i class="pd-q-seg" data-r="' + r + '"' + (i === idx ? ' data-cur="1"' : '') + '></i>';
    }
    return (
      '<div class="pd-q-top">' +
        '<button type="button" class="pd-q-x" data-go="home" aria-label="練習タブへ戻る（ここまでの記録は保存済み）"><span aria-hidden="true">×</span></button>' +
        '<div class="pd-q-prog" role="img" aria-label="' + label + '">' + segs + '</div>' +
        '<span class="pd-q-count pd-mono" aria-hidden="true">' + label + '</span>' +
      '</div>'
    );
  }

  /**
   * 場面ごとの前提（プリフロップの流れ・席・ポットの種類）。問題を出す画面は、答える前にこれを必ず見せる。
   *   me＝その場面で自分が座る席（レンジの持ち主）／op＝相手の席／pre＝プリフロップのアクションを順に
   * サイズは同梱レンジの出どころ（100bb・6max・NL50）と同じ。場面の id は PD.rangeData.situations、解いたデータの場面、暗記のタップ式（call／bet3c／call3c／call4c）。
   */
  var STACK = '100bb・NL50';
  var SRP = 'シングルレイズドポット';
  var P3 = '3ベットポット';
  var P4 = '4ベットポット';
  function srp(opener, size) { return [opener + ' ' + size + 'bb オープン', 'BB コール']; }
  var PRE_3BET = ['BTN 2.5bb オープン', 'BB 13bb に 3ベット'];
  var PREMISE = {
    bb_call_btn: { me: 'BB', op: 'BTN', pot: SRP, pre: srp('BTN', '2.5') },
    bb_call_utg: { me: 'BB', op: 'UTG', pot: SRP, pre: srp('UTG', '2') },
    bb_call_hj: { me: 'BB', op: 'HJ', pot: SRP, pre: srp('HJ', '2') },
    bb_call_co: { me: 'BB', op: 'CO', pot: SRP, pre: srp('CO', '2.3') },
    bb_call_sb: { me: 'BB', op: 'SB', pot: SRP, pre: srp('SB', '3') },
    btn_open: { me: 'BTN', op: 'BB', pot: SRP, pre: srp('BTN', '2.5') },
    utg_open: { me: 'UTG', op: 'BB', pot: SRP, pre: srp('UTG', '2') },
    hj_open: { me: 'HJ', op: 'BB', pot: SRP, pre: srp('HJ', '2') },
    co_open: { me: 'CO', op: 'BB', pot: SRP, pre: srp('CO', '2.3') },
    sb_open: { me: 'SB', op: 'BB', pot: SRP, pre: srp('SB', '3') },
    bb_3bet_btn: { me: 'BB', op: 'BTN', pot: P3, pre: PRE_3BET.concat(['BTN コール']) },
    btn_call_3bet: { me: 'BTN', op: 'BB', pot: P3, pre: PRE_3BET.concat(['BTN コール']) },
    bb_3bet: { me: 'BB', op: 'BTN', pot: P3, pre: PRE_3BET.slice() },
    bb_call_4bet: { me: 'BB', op: 'BTN', pot: P4, pre: PRE_3BET.concat(['BTN 27bb に 4ベット', 'BB コール']) }
  };
  var PREMISE_ALIAS = { call: 'bb_call_btn', bet3c: 'bb_3bet', call3c: 'btn_call_3bet', call4c: 'bb_call_4bet' };

  /** premise(sitId) -> { me, op, pot, pre:[...], stack } | null（知らない場面） */
  function premise(sitId) {
    var p = PREMISE[PREMISE_ALIAS[sitId] || sitId];
    return p ? { me: p.me, op: p.op, pot: p.pot, pre: p.pre.slice(), stack: STACK } : null;
  }

  /**
   * 前提の行（小さな札の並び）。ポットの種類 → プリフロップの流れ → スタックとレーキ の順。
   *   opts.pot＝ポットの種類の上書き（解いたデータの potName）。false なら出さない（ボードのない問題）。知らない場面は空文字。
   */
  function premHtml(sitId, opts) {
    var p = premise(sitId);
    if (!p) return '';
    opts = opts || {};
    var pot = opts.pot === false ? '' : (opts.pot || p.pot);
    var items = (pot ? ['<li class="pd-prem-pot">' + esc(pot) + '</li>'] : [])
      .concat(p.pre.map(function (t) { return '<li>' + esc(t) + '</li>'; }))
      .concat(['<li>' + esc(p.stack) + '</li>']);
    return '<ul class="pd-prem" aria-label="前提">' + items.join('') + '</ul>';
  }

  /** 席の札。role＝'me'（自分）|'op'（相手）。BTN にはディーラーボタンの印を付ける */
  function seatHtml(role, seat) {
    var me = role === 'me';
    return '<span class="pd-seat pd-seat-' + (me ? 'me' : 'op') + '">' +
      (seat === 'BTN' ? '<i class="pd-seat-d" aria-hidden="true">D</i>' : '') +
      '<small>' + (me ? '自分' : '相手') + '</small><b>' + esc(seat) + '</b></span>';
  }

  return {
    esc: esc,
    premise: premise,
    premHtml: premHtml,
    seatHtml: seatHtml,
    quizTop: quizTop,
    id: id,
    today: today,
    dateOf: dateOf,
    rng: rng,
    pick: pick,
    weighted: weighted,
    clamp: clamp
  };
})();

if (typeof module !== 'undefined') module.exports = PD.util;
