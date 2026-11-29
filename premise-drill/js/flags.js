// premise-drill: PD.flags。「調べたら違った」の記録（答え合わせの画面から1タップ）。
//   list() / add(entry) / find(kind, ref) / setNote(at, note) / remove(at) / clear() / toText() / exportState() / importState(arr)
//   boxHtml(entry) / attach(rootEl, getEntry, hold)   答え合わせ画面に置く小さなボタンとメモ欄（3つの画面で共通）
// 記録：{ at: ISO日時, kind: 'memo'|'est'|'solved'|'bet', ref: 人が読める1行, shown: アプリが正解として出した値, note }。
// 保存先は localStorage の pd_flags_v1（新しい順・最大200件）。使えない環境ではメモリだけ。同じ kind＋ref は1件にまとめる。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

PD.flags = (function () {
  'use strict';

  var KEY = 'pd_flags_v1';
  var MAX = 200;
  var KINDS = { memo: '暗記', est: '見積もり', solved: 'フォールド判断', bet: 'ベット判断' };
  var SUIT_SYM = { s: '♠', h: '♥', d: '♦', c: '♣' };
  var BTN_LABEL = '調べたら違った';
  var DONE_LABEL = '記録しました';
  var NOTE_PLACEHOLDER = '調べた値やメモ（任意）';

  var mem = null; // localStorage が無い環境の保存先

  function ls() {
    try {
      var s = root.localStorage;
      return (s && typeof s.getItem === 'function' && typeof s.setItem === 'function') ? s : null;
    } catch (e) { return null; }
  }

  function str(v) { return (v === null || v === undefined) ? '' : String(v); }

  function sanitize(e) {
    if (!e || typeof e !== 'object') return null;
    var kind = str(e.kind);
    var ref = str(e.ref).replace(/\s+$/, '');
    if (!KINDS[kind] || !ref) return null;
    var at = str(e.at);
    if (!at) return null;
    return { at: at, kind: kind, ref: ref, shown: str(e.shown), note: str(e.note) };
  }

  function load() {
    var raw = null;
    var s = ls();
    if (s) { try { raw = s.getItem(KEY); } catch (e) { raw = null; } }
    else raw = mem;
    var arr;
    try { arr = raw ? JSON.parse(raw) : []; } catch (e) { arr = []; }
    if (!Array.isArray(arr)) return [];
    var out = [];
    arr.forEach(function (x) { var c = sanitize(x); if (c) out.push(c); });
    return out;
  }

  function save(list) {
    var text = JSON.stringify(list.slice(0, MAX));
    var s = ls();
    if (s) { try { s.setItem(KEY, text); return; } catch (e) { /* 書けなければメモリへ */ } }
    mem = text;
  }

  function copy(e) { return { at: e.at, kind: e.kind, ref: e.ref, shown: e.shown, note: e.note }; }

  function list() { return load().map(copy); }

  function find(kind, ref) {
    var l = load();
    for (var i = 0; i < l.length; i++) if (l[i].kind === kind && l[i].ref === str(ref).replace(/\s+$/, '')) return copy(l[i]);
    return null;
  }

  /** 記録を足す。同じ kind＋ref が既にあれば足さず、既存の記録を返す。受け付けない形なら null */
  function add(entry) {
    var e = entry && typeof entry === 'object' ? entry : null;
    if (!e) return null;
    var cand = sanitize({ at: e.at || new Date().toISOString(), kind: e.kind, ref: e.ref, shown: e.shown, note: e.note });
    if (!cand) return null;
    var l = load();
    for (var i = 0; i < l.length; i++) if (l[i].kind === cand.kind && l[i].ref === cand.ref) return copy(l[i]);
    // at はメモや削除の目印になるので、同じ値が無いようにする
    while (l.some(function (x) { return x.at === cand.at; })) {
      var t = Date.parse(cand.at);
      if (!isFinite(t)) { cand.at += '.'; continue; }
      cand.at = new Date(t + 1).toISOString();
    }
    l.unshift(cand);
    if (l.length > MAX) l = l.slice(0, MAX);
    save(l);
    return copy(cand);
  }

  function setNote(at, note) {
    var l = load();
    for (var i = 0; i < l.length; i++) {
      if (l[i].at === at) { l[i].note = str(note); save(l); return true; }
    }
    return false;
  }

  function remove(at) {
    var l = load();
    var n = l.filter(function (x) { return x.at !== at; });
    if (n.length === l.length) return false;
    save(n);
    return true;
  }

  function clear() {
    var s = ls();
    if (s && typeof s.removeItem === 'function') { try { s.removeItem(KEY); } catch (e) { /* 何もしない */ } }
    mem = null;
  }

  function dateText(at) { return str(at).slice(0, 16).replace('T', ' '); }

  /** 開発側に渡すためのテキスト（全部コピー用） */
  function toText() {
    var l = load();
    if (!l.length) return '';
    var lines = ['調べたら違った記録（' + l.length + '件）', ''];
    l.forEach(function (e, i) {
      lines.push((i + 1) + '. ' + dateText(e.at) + '［' + KINDS[e.kind] + '］' + e.ref);
      lines.push('   アプリの答え：' + (e.shown || '（なし）'));
      if (e.note) lines.push('   メモ：' + e.note);
    });
    return lines.join('\n');
  }

  // ---- 書き出し・取り込み（js/store.js が使う） ----
  function exportState() { return list(); }

  /** 取り込み：at＋ref が同じものは足さない。新しい順に並べ直して最大件数に収める */
  function importState(arr) {
    if (!Array.isArray(arr)) return { added: 0, skipped: 0 };
    var l = load();
    var seen = {};
    l.forEach(function (x) { seen[x.at + '\n' + x.ref] = true; });
    var added = 0;
    var skipped = 0;
    arr.forEach(function (x) {
      var c = sanitize(x);
      if (!c) { skipped++; return; }
      var k = c.at + '\n' + c.ref;
      if (seen[k]) { skipped++; return; }
      seen[k] = true;
      l.push(c);
      added++;
    });
    l.sort(function (a, b) { return a.at < b.at ? 1 : (a.at > b.at ? -1 : 0); });
    save(l.slice(0, MAX));
    return { added: added, skipped: skipped };
  }

  // ---- 表示の共通部品 ----

  function esc(s) {
    if (PD.util && typeof PD.util.esc === 'function') return PD.util.esc(s);
    return str(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** 'Ks7h2c' → 'K♠7♥2♣' */
  function suitText(cards) {
    var s = str(cards);
    var out = '';
    for (var i = 0; i + 1 < s.length; i += 2) out += s.charAt(i) + (SUIT_SYM[s.charAt(i + 1)] || s.charAt(i + 1));
    return out;
  }

  function boxInner(rec) {
    if (!rec) return '<button type="button" class="pd-flag-btn pd-small" data-act="flag">' + BTN_LABEL + '</button>';
    return '<span class="pd-flag-done pd-small">' + DONE_LABEL + '</span>' +
      '<input type="text" class="pd-input pd-flag-note" data-role="flag-note" data-at="' + esc(rec.at) + '" value="' + esc(rec.note) +
      '" placeholder="' + NOTE_PLACEHOLDER + '" aria-label="' + NOTE_PLACEHOLDER + '" maxlength="300" autocomplete="off">';
  }

  /** 答え合わせの一番下に置く「調べたら違った」。entry は { kind, ref }（記録済みならその状態で出す） */
  function boxHtml(entry) {
    var rec = entry ? find(entry.kind, entry.ref) : null;
    return '<div class="pd-flag" data-role="flag-box"' + (rec ? ' data-flagged="1"' : '') + '>' + boxInner(rec) + '</div>';
  }

  /**
   * rootEl の中の「調べたら違った」を動かす。押したら getEntry()（{ kind, ref, shown }）を記録し、その場で「記録しました」＋メモ欄に変える
   * （再描画しない＝出題の進行は変わらない）。メモは blur か Enter で保存。hold は押したときに呼ぶ（自動で次へ進むタイマーを止める用）
   */
  function attach(rootEl, getEntry, hold) {
    if (!rootEl || typeof rootEl.addEventListener !== 'function') return;
    function saveNote(t) {
      if (!t || typeof t.getAttribute !== 'function') return;
      if (t.getAttribute('data-role') !== 'flag-note') return;
      setNote(t.getAttribute('data-at'), t.value);
    }
    rootEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var b = t.closest('[data-act="flag"]');
      if (!b) return;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      var entry = typeof getEntry === 'function' ? getEntry() : null;
      if (!entry) return;
      var rec = add(entry);
      if (!rec) return;
      if (typeof hold === 'function') { try { hold(); } catch (e) { /* 進行には影響させない */ } }
      var box = b.closest('[data-role="flag-box"]');
      if (box) {
        box.innerHTML = boxInner(rec);
        box.setAttribute('data-flagged', '1');
        var inp = typeof box.querySelector === 'function' ? box.querySelector('[data-role="flag-note"]') : null;
        if (inp && typeof inp.focus === 'function') { try { inp.focus(); } catch (e) { /* フォーカスできなくても可 */ } }
      }
    });
    rootEl.addEventListener('focusout', function (ev) { saveNote(ev && ev.target); });
    rootEl.addEventListener('keydown', function (ev) {
      if (!ev || ev.key !== 'Enter') return;
      var t = ev.target;
      if (!t || typeof t.getAttribute !== 'function' || t.getAttribute('data-role') !== 'flag-note') return;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      saveNote(t);
      if (typeof t.blur === 'function') t.blur();
    });
  }

  return {
    KEY: KEY, MAX: MAX, KINDS: KINDS, BTN_LABEL: BTN_LABEL,
    list: list, add: add, find: find, setNote: setNote, remove: remove, clear: clear, toText: toText,
    exportState: exportState, importState: importState,
    suitText: suitText, boxHtml: boxHtml, attach: attach
  };
})();

if (typeof module !== 'undefined') module.exports = PD.flags;
