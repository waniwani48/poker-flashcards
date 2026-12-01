// 読むタブの「講座ノート」配線のテスト（一覧・解錠・詳細・鍵を消す・読み込み）。
//   node test/run.js ui-notes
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

var ARTICLES = [
  { id: 'n1', title: 'ノート一', summary: '要約一', html: '<p class="x1">本文一 <table><tr><td>表</td></tr></table></p>' },
  { id: 'n2', title: 'ノート二', summary: '要約二', html: '<ul><li>本文二</li></ul>' },
  { id: 'n3', title: 'ノート三', summary: '要約三', html: '<p>本文三</p>' }
];

// 最小の疑似 DOM（click / keydown の結線と欄の読み書きだけ）
function fakeRoot() {
  var els = {
    input: { value: '', disabled: false },
    btn: { disabled: false },
    msg: { textContent: '' }
  };
  var handlers = {};
  return {
    els: els,
    handlers: handlers,
    innerHTML: '',
    addEventListener: function (t, fn) { handlers[t] = fn; },
    querySelector: function (sel) {
      if (sel === '.pd-notes-pass') return els.input;
      if (sel === '.pd-notes-open') return els.btn;
      if (sel === '.pd-notes-msg') return els.msg;
      return null;
    }
  };
}
function target(act, id, cls) {
  return {
    closest: function (sel) {
      if (sel === '[data-act]') return act ? { getAttribute: function (k) { return k === 'data-act' ? act : id; } } : null;
      if (sel === '.pd-notes-pass') return cls === 'pass' ? this : null;
      return null;
    }
  };
}

module.exports = {
  name: 'ui-notes（読むタブの講座ノート）',
  run: async function (assert) {
    var descLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: memStorage(), configurable: true, writable: true });
    var prevNotes, prevEnc;
    var hadGuide = !!(globalThis.PD && globalThis.PD.ui && globalThis.PD.ui.guide);
    var hadGuide = !!(globalThis.PD && globalThis.PD.ui && globalThis.PD.ui.guide);
    try {
      require(path.join(JS, 'util.js'));
      var PD = globalThis.PD;
      prevNotes = PD.notes; prevEnc = PD.notesEnc;
      PD.cards = require(path.join(JS, 'cards.js'));
      PD.rangeData = require(path.join(JS, 'range-data.js'));
      PD.range = require(path.join(JS, 'range.js'));
      PD.memo = require(path.join(JS, 'memo.js'));
      PD.gen = require(path.join(JS, 'generator.js'));
      PD.gaps = require(path.join(JS, 'gaps.js'));
      PD.store = require(path.join(JS, 'store.js'));
      PD.est = require(path.join(JS, 'est.js'));
      PD.ui = PD.ui || {};
      PD.ui.est = require(path.join(JS, 'ui', 'est.js'));
      PD.ui.memo = require(path.join(JS, 'ui', 'memo.js'));
      var guide = PD.ui.guide = require(path.join(JS, 'ui', 'guide.js'));
      PD.ui.home = require(path.join(JS, 'ui', 'home.js'));
      PD.ui.map = require(path.join(JS, 'ui', 'map.js'));
      var app = PD.app = require(path.join(JS, 'app.js'));
      var ctx = app.ctx;
      PD.store.resetAll();
      app.reload();
      var builder = require(path.join(ROOT, 'tools', 'build-notes.js'));
      var notes = require(path.join(JS, 'notes.js'));
      PD.notes = notes;

      // ---- 無い／使えない時は出ない ----
      PD.notes = undefined;
      PD.notesEnc = undefined;
      assert.ok(guide.html({ guideOpen: null }).indexOf('講座ノート') < 0, 'PD.notes が無ければ出ない');
      PD.notes = notes;
      assert.ok(guide.html({ guideOpen: null }).indexOf('講座ノート') < 0, 'available でなければ出ない');

      // ---- 未解錠 ----
      PD.notesEnc = builder.encrypt(ARTICLES, 'ひらけごま', { iter: 2000 });
      notes.lock();
      var h = guide.html({ guideOpen: null });
      assert.ok(h.indexOf('data-group="notes"') >= 0);
      assert.ok(h.indexOf('data-group="notes"') < h.indexOf('data-group="howto"'), '使い方の上');
      assert.ok(h.indexOf('講座ノート（3本）') >= 0 && h.indexOf('合言葉を入れると読めます') >= 0);
      var inp = h.match(/<input [^>]*>/)[0];
      ['type="text"', 'autocapitalize="off"', 'autocomplete="off"', 'autocorrect="off"', 'spellcheck="false"', 'inputmode="text"', 'placeholder="合言葉"'].forEach(function (t) { assert.ok(inp.indexOf(t) >= 0, '入力欄の属性 ' + t); });
      assert.ok(h.indexOf('ノート一') < 0 && h.indexOf('要約一') < 0, '記事名は出ない');
      assert.ok(h.indexOf('data-act="notes-unlock"') >= 0 && h.indexOf('>開く</button>') >= 0);
      assert.ok(h.indexOf('この端末の鍵を消す') < 0);
      assert.strictEqual((h.match(/data-act="guide-open"/g) || []).length, 21, '記事は21（ベット判断の使い方を足した）');

      // 未解錠で id を開こうとしたら一覧
      app.guideOpen('n1');
      assert.strictEqual(ctx.guideOpen, null);
      assert.ok(guide.html({ guideOpen: 'n1' }).indexOf('pd-guide-list-view') >= 0, '詳細にならず一覧');

      // ---- 違う合言葉・正しい合言葉 ----
      var r = fakeRoot();
      guide.render(r, ctx);
      assert.ok(r.handlers.click && r.handlers.keydown);
      r.els.input.value = '違う';
      var pr = guide.tryUnlock(r, ctx);
      assert.strictEqual(r.els.msg.textContent, '開いています…');
      assert.strictEqual(r.els.input.disabled, true);
      await pr;
      assert.strictEqual(r.els.msg.textContent, '合言葉が違います。もう一度入れてください。');
      assert.strictEqual(r.els.input.disabled, false);
      assert.strictEqual(notes.isUnlocked(), false);
      assert.strictEqual(globalThis.localStorage.getItem('違う'), null);

      // Enter でも開く（click 経由でも）
      r.els.input.value = 'ひらけごま';
      var prevent = 0;
      r.handlers.keydown({ key: 'Enter', target: target(null, null, 'pass'), preventDefault: function () { prevent++; } });
      assert.strictEqual(prevent, 1);
      await new Promise(function (res) { setTimeout(res, 300); });
      assert.strictEqual(notes.isUnlocked(), true, 'Enter で開く');

      // ---- 解錠済みの一覧 ----
      h = guide.html({ guideOpen: null });
      assert.ok(h.indexOf('data-act="notes-unlock"') < 0);
      ['ノート一', 'ノート二', 'ノート三', '要約一'].forEach(function (t) { assert.ok(h.indexOf(t) >= 0, t); });
      assert.strictEqual((h.match(/data-act="guide-open"/g) || []).length, 24);
      assert.strictEqual((h.match(/class="pd-guide-dot"/g) || []).length, 24, '全部未読');
      assert.ok(h.indexOf('この端末の鍵を消す') >= 0);

      // ---- 詳細 ----
      app.guideOpen('n2');
      assert.strictEqual(ctx.guideOpen, 'n2');
      var d = guide.html(ctx);
      assert.ok(d.indexOf('<div class="pd-notes-body"><ul><li>本文二</li></ul></div>') >= 0, '本文がそのまま入る');
      assert.ok(d.indexOf('data-act="guide-back"') >= 0 && d.indexOf('← 一覧') >= 0);
      assert.ok(/guide-prev" data-act="guide-open" data-id="n1"|data-id="n1"[^>]*>/.test(d) && d.indexOf('data-id="n3"') >= 0, '前へ／次へはノートの中');
      assert.ok(d.indexOf('data-id="c-three"') < 0 && d.indexOf('data-id="order"') < 0, 'コラムと混ぜない');
      assert.ok(guide.loadRead().read.n2, '既読に載る');
      assert.strictEqual((guide.html({ guideOpen: null }).match(/class="pd-guide-dot"/g) || []).length, 23);
      app.guideOpen('n1');
      d = guide.html(ctx);
      assert.ok(d.indexOf('guide-prev') < 0 && d.indexOf('guide-next') >= 0, '先頭は前へ無し');
      app.guideOpen('n3');
      d = guide.html(ctx);
      assert.ok(d.indexOf('guide-next') < 0 && d.indexOf('guide-prev') >= 0, '末尾は次へ無し');
      // クリック結線
      app.go('guide');
      r.handlers.click({ target: target('guide-open', 'n2') });
      assert.strictEqual(ctx.guideOpen, 'n2');
      // 既存の記事は従来どおり
      app.guideOpen('c-fund');
      assert.strictEqual(ctx.guideOpen, 'c-fund');
      assert.ok(guide.html(ctx).indexOf('pd-notes-body') < 0);

      // ---- 鍵を消す ----
      app.go('guide');
      r.handlers.click({ target: target('notes-lock') });
      assert.strictEqual(notes.isUnlocked(), false);
      h = guide.html({ guideOpen: null });
      assert.ok(h.indexOf('data-act="notes-unlock"') >= 0 && h.indexOf('ノート一') < 0);
      app.guideOpen('n1');
      assert.strictEqual(ctx.guideOpen, null);

      // ---- 読み込み ----
      var idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      var sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
      ['css/ui-notes.css', 'js/notes.enc.js', 'js/notes.js'].forEach(function (f) {
        assert.ok(idx.indexOf(f + '?v=42') >= 0, 'index.html に ' + f);
        assert.ok(sw.indexOf("'./" + f + "'") >= 0, 'sw.js に ' + f);
      });
      assert.ok(idx.indexOf('js/notes.enc.js') < idx.indexOf('js/notes.js?') && idx.indexOf('js/notes.js?') < idx.indexOf('js/ui/guide.js'), '読み込み順');
      assert.ok(/var V = '42'/.test(sw));
      var gcss = fs.readFileSync(path.join(ROOT, 'css', 'ui-guide.css'), 'utf8');
      assert.ok(/\.pd-notes-open\s*\{[^}]*min-height:\s*44px/.test(gcss) && /\.pd-notes-form \.pd-input\s*\{[^}]*min-height:\s*44px/.test(gcss), '44px');
    } finally {
      if (globalThis.PD && globalThis.PD.ui && globalThis.PD.ui.guide) globalThis.PD.ui.guide.clearRead();
      var P = globalThis.PD;
      if (P) {
        P.notes = prevNotes; P.notesEnc = prevEnc;
        if (!hadGuide && P.ui) delete P.ui.guide; // 後続のテストは読むタブ未読込の前提なので戻す
      }
      if (descLS) Object.defineProperty(globalThis, 'localStorage', descLS);
      else delete globalThis.localStorage;
    }
  }
};
