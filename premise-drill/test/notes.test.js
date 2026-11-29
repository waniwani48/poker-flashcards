// premise-drill: PD.notes（js/notes.js）と tools/build-notes.js のテスト。
//   node test/run.js notes
// 小さな記事配列をテスト内で暗号化して検証する。実物（js/notes.enc.js）は平文の混入と件数だけ見て、
// 実物の復号は private/passphrase.txt がある時だけ走らせる（private/ が無い環境でも落ちない）。
'use strict';

var fs = require('fs');
var path = require('path');

var APP = path.join(__dirname, '..');
var builder = require(path.join(APP, 'tools', 'build-notes.js'));

var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
var notes = require(path.join(APP, 'js', 'notes.js'));

var KEY = 'pd_notes_key_v1';
var FAST = { iter: 2000 }; // テストは反復を減らして速くする（本番は 600000）

function makeStub() {
  var data = {};
  return {
    _data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

var ARTICLES = [
  { id: 'a1', title: 'テスト記事1', summary: '要約1', html: '<p>本文1 <strong>強調</strong></p>' },
  { id: 'a2', title: 'テスト記事2', summary: '要約2', html: '<ul><li>本文2</li></ul>' }
];

module.exports = {
  name: 'notes（講座ノートの暗号化・復号）',
  run: async function (assert) {
    var savedEnc = PD.notesEnc;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage'); // 読むだけで警告が出る環境があるので記述子で退避
    var ls = makeStub();
    Object.defineProperty(root, 'localStorage', { value: ls, configurable: true, writable: true });
    try {
      // ---- 暗号化部分 ----
      var enc = builder.encrypt(ARTICLES, 'Open-Sesame', FAST);
      assert.strictEqual(enc.v, 1);
      assert.strictEqual(enc.kdf, 'PBKDF2-SHA256');
      assert.strictEqual(enc.iter, FAST.iter);
      assert.strictEqual(enc.count, 2);
      assert.ok(/^\d{4}-\d\d-\d\dT/.test(enc.builtAt));
      assert.strictEqual(Buffer.from(enc.salt, 'base64').length, 16);
      assert.strictEqual(Buffer.from(enc.iv, 'base64').length, 12);
      assert.ok(enc.ct.indexOf('テスト') < 0);
      assert.strictEqual(builder.decrypt(enc, 'open-sesame').length, 2, 'build 側の復号も正規化が効く');
      assert.strictEqual(builder.ITER, 600000);
      var txt = builder.toFileText(enc);
      assert.ok(/^var root = /m.test(txt) && txt.indexOf('PD.notesEnc = {') > 0);
      assert.ok(txt.indexOf("module.exports = PD.notesEnc;") > 0);
      assert.ok(txt.indexOf('Open-Sesame') < 0 && txt.indexOf('テスト記事') < 0, '合言葉・題名がファイルに出ない');

      // ---- 未設定 ----
      PD.notesEnc = undefined;
      assert.strictEqual(notes.available(), false);
      assert.strictEqual(notes.count(), 0);
      assert.strictEqual(await notes.unlock('x'), false);
      assert.strictEqual(await notes.restore(), false);

      // ---- 解錠 ----
      PD.notesEnc = enc;
      assert.strictEqual(notes.available(), true);
      assert.strictEqual(notes.count(), 2, '鍵が無くても件数が分かる');
      assert.strictEqual(notes.isUnlocked(), false);
      assert.deepStrictEqual(notes.list(), []);
      assert.strictEqual(notes.get('a1'), null);

      assert.strictEqual(await notes.unlock('違う合言葉'), false);
      assert.strictEqual(await notes.unlock(''), false);
      assert.strictEqual(await notes.unlock(undefined), false);
      assert.strictEqual(notes.isUnlocked(), false);
      assert.strictEqual(ls.getItem(KEY), null, '失敗では鍵を保存しない');

      assert.strictEqual(await notes.unlock('open-sesame'), true);
      assert.strictEqual(notes.isUnlocked(), true);
      assert.deepStrictEqual(notes.list(), [
        { id: 'a1', title: 'テスト記事1', summary: '要約1' },
        { id: 'a2', title: 'テスト記事2', summary: '要約2' }
      ]);
      assert.strictEqual(notes.get('a2').html, '<ul><li>本文2</li></ul>');
      assert.strictEqual(notes.get('nope'), null);
      var saved = ls.getItem(KEY);
      assert.ok(saved && Buffer.from(saved, 'base64').length === 32, '保存されるのは生32バイトの鍵（base64）');
      assert.ok(saved.toLowerCase().indexOf('sesame') < 0 && Object.keys(ls._data).every(function (k) { return ls._data[k].indexOf('Sesame') < 0; }), '合言葉そのものは保存しない');

      // ---- restore ----
      notes.lock();
      assert.strictEqual(notes.isUnlocked(), false);
      assert.strictEqual(ls.getItem(KEY), null, 'lock で保存済みの鍵も消える');
      assert.strictEqual(await notes.restore(), false, '鍵が無ければ false');

      assert.strictEqual(await notes.unlock('open-sesame'), true);
      var keep = ls.getItem(KEY);
      // 同じ鍵でページを開き直した状態を作る（メモリだけ消す）
      notes.lock();
      ls.setItem(KEY, keep);
      assert.strictEqual(notes.isUnlocked(), false);
      assert.strictEqual(await notes.restore(), true, '保存済みの鍵で合言葉なしに開く');
      assert.strictEqual(notes.list().length, 2);

      // 暗号文が作り直された → 保存済みの鍵は合わない → 消して false
      notes.lock();
      ls.setItem(KEY, keep);
      PD.notesEnc = builder.encrypt(ARTICLES, 'open-sesame', FAST); // 新しいソルト
      assert.strictEqual(await notes.restore(), false);
      assert.strictEqual(ls.getItem(KEY), null, '合わない鍵は消える');
      assert.strictEqual(notes.isUnlocked(), false);
      ls.setItem(KEY, '!!not base64!!');
      assert.strictEqual(await notes.restore(), false, '壊れた鍵でも例外を出さない');
      assert.strictEqual(ls.getItem(KEY), null);

      // ---- 合言葉の正規化 ----
      notes.lock();
      assert.strictEqual(await notes.unlock('  OPEN-SESAME \n'), true, '大文字・前後の空白が混ざっても開く');
      notes.lock();
      var enc2 = builder.encrypt(ARTICLES, '  MiXed Case  ', FAST); // 暗号化側も同じ正規化
      PD.notesEnc = enc2;
      assert.strictEqual(await notes.unlock('mixed case'), true);
      assert.strictEqual(await notes.unlock('mixed  case'), false);
      notes.lock();

      // ---- 実物 js/notes.enc.js ----
      PD.notesEnc = undefined;
      var encPath = path.join(APP, 'js', 'notes.enc.js');
      var real = require(encPath);
      var body = fs.readFileSync(encPath, 'utf8');
      assert.strictEqual(real.count, 15, '実物の記事数は 15');
      assert.strictEqual(real.v, 1);
      assert.strictEqual(real.iter, 600000);
      ['仮説と確証', 'Fagaras', 'Miranda', 'ブラフ量', '5つの結論', '自己テスト', 'rio-', 'today-range', '<p>', '<table'].forEach(function (s) {
        assert.ok(body.indexOf(s) < 0, '実物に平文が含まれている: ' + s);
      });
      assert.ok(!fs.existsSync(path.join(APP, 'private')) || body.indexOf(String(fs.existsSync(path.join(APP, 'private', 'passphrase.txt')) ? fs.readFileSync(path.join(APP, 'private', 'passphrase.txt'), 'utf8').trim() : '\u0000none')) < 0, '合言葉がファイルに無い');

      var pp = path.join(APP, 'private', 'passphrase.txt');
      if (fs.existsSync(pp)) {
        var pass = fs.readFileSync(pp, 'utf8').split(/\r?\n/)[0];
        PD.notesEnc = real;
        assert.strictEqual(await notes.unlock('間違いの合言葉'), false);
        assert.strictEqual(await notes.unlock(pass), true);
        assert.strictEqual(notes.list().length, 15);
        assert.strictEqual(notes.get('rio-hypotheses').html.length > 100, true);
        assert.strictEqual(notes.get('today-range').title.length > 0, true);
        notes.lock();
      }
    } finally {
      notes.lock();
      PD.notesEnc = savedEnc;
      if (lsDesc) Object.defineProperty(root, 'localStorage', lsDesc); else delete root.localStorage;
    }
  }
};
