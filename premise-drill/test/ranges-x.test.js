// premise-drill: PD.rangesX（追加レンジの取り込み）と tools/build-ranges.js のテスト。node test/run.js ranges-x
// 小さなデータをテスト内で暗号化する（iter を小さく）。本物の合言葉・本物の暗号文には依存しない。
'use strict';

var path = require('path');

var APP = path.join(__dirname, '..');
var notesB = require(path.join(APP, 'tools', 'build-notes.js'));
var rangesB = require(path.join(APP, 'tools', 'build-ranges.js'));

var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};
var notes = require(path.join(APP, 'js', 'notes.js'));
PD.rangeData = require(path.join(APP, 'js', 'range-data.js'));
var rx = require(path.join(APP, 'js', 'ranges-x.js'));

var KEY = 'pd_notes_key_v1';
var FAST = { iter: 2000 };

function makeStub() {
  var data = {};
  return {
    _data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

function gridOf(ch) { return new Array(170).join(ch); }

function makeSrc() {
  return {
    v: 1,
    grids: { tx_a: { grid: gridOf('C'), updatedAt: '2026-11-01', source: 't' }, tx_b: { grid: gridOf('F').slice(0, 168) + 'R', updatedAt: '2026-11-01', source: 't' } },
    situations: [
      { id: 'tx_call', label: 'テスト コール', short: 'テスト', role: 'defend', group: 'defend', source: { kind: 'grid', key: 'tx_a', weights: { C: 1, M: 0.5 } } },
      { id: 'tx_raise', label: 'テスト レイズ', short: 'テスト2', role: 'attack', group: 'attack', source: { kind: 'grid', key: 'tx_b', weights: { R: 1, M: 0.5 } } }
    ]
  };
}

module.exports = {
  name: 'ranges-x（追加レンジの暗号化・取り込み）',
  run: async function (assert) {
    var savedNotesEnc = PD.notesEnc;
    var savedRangesEnc = PD.rangesEnc;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage');
    var ls = makeStub();
    Object.defineProperty(root, 'localStorage', { value: ls, configurable: true, writable: true });
    var REG = PD.rangeData.situations;
    var baseLen = REG.length;
    try {
      var notesEnc = notesB.encrypt([{ id: 'a1', title: 't', summary: 's', html: '<p>x</p>' }], 'open-sesame', FAST);
      var src = makeSrc();
      var enc = rangesB.build(src, 'open-sesame', notesEnc);
      assert.strictEqual(enc.salt, notesEnc.salt, '講座ノートと同じ salt');
      assert.strictEqual(enc.iter, notesEnc.iter);
      assert.notStrictEqual(enc.iv, notesEnc.iv, 'IV は新しく作る');
      assert.strictEqual(enc.count, 2);
      assert.deepStrictEqual(notesB.decrypt(enc, 'open-sesame'), src, 'build 側で復号して一致');
      var txt = rangesB.toFileText(enc);
      assert.ok(txt.indexOf('PD.rangesEnc = {') > 0 && txt.indexOf('tx_call') < 0 && txt.indexOf('open-sesame') < 0, '暗号文のみ');

      // ---- 入力の検査 ----
      function bad(mut, msg) {
        var s = makeSrc(); mut(s);
        assert.throws(function () { rangesB.validate(s); }, msg);
      }
      bad(function (s) { s.grids.tx_a.grid = 'C'; }, '短い grid');
      bad(function (s) { s.grids.tx_a.grid = gridOf('X'); }, '不正な文字');
      bad(function (s) { s.situations[0].source.key = 'nope'; }, 'key が grids に無い');
      bad(function (s) { s.situations[1].id = 'tx_call'; }, 'id 重複');

      // ---- 未設定・鍵なし ----
      PD.notesEnc = notesEnc;
      PD.rangesEnc = undefined;
      assert.strictEqual(rx.available(), false);
      assert.strictEqual(await rx.restore(), false);
      PD.rangesEnc = enc;
      assert.strictEqual(rx.available(), true);
      assert.strictEqual(rx.isLoaded(), false);
      assert.strictEqual(await rx.restore(), false, '鍵が無ければ false');
      assert.strictEqual(REG.length, baseLen, '何も足されない');

      // ---- 解錠 → 取り込み ----
      assert.strictEqual(await notes.unlock('open-sesame'), true);
      var arr = REG; // 同じ配列のまま
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(rx.isLoaded(), true);
      assert.strictEqual(PD.rangeData.situations, arr, '同じ配列のまま');
      assert.strictEqual(REG.length, baseLen + 2);
      var added = REG.filter(function (s) { return s.extra; });
      assert.deepStrictEqual(added.map(function (s) { return s.id; }), ['tx_call', 'tx_raise']);
      assert.ok(REG.slice(0, baseLen).every(function (s) { return !s.extra; }), '既存には extra を付けない');
      assert.strictEqual(PD.rangeData.tx_a.grid.length, 169);
      assert.strictEqual(PD.rangeData.tx_a.v, 1);
      assert.strictEqual(await rx.restore(), true, '2回目も true');
      assert.strictEqual(REG.length, baseLen + 2, '2回目は足さない');

      // ---- unload ----
      rx.unload();
      assert.strictEqual(rx.isLoaded(), false);
      assert.strictEqual(REG.length, baseLen);
      assert.strictEqual(PD.rangeData.tx_a, undefined);
      assert.strictEqual(PD.rangeData.tx_b, undefined);
      assert.ok(PD.rangeData.btn_open_25 && PD.rangeData.btn_open_25.grid, '元のレンジは残る');
      rx.unload(); // 何度呼んでも落ちない
      assert.strictEqual(REG.length, baseLen);

      // ---- 保存済みの鍵だけで開く（ページを開き直した状態） ----
      var keep = ls.getItem(KEY);
      assert.ok(keep);
      notes.lock();
      assert.strictEqual(await rx.restore(), false, 'lock 後は鍵が無い');
      ls.setItem(KEY, keep);
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(REG.length, baseLen + 2);
      rx.unload();

      // id が既にあれば足さない
      REG.push({ id: 'tx_call', label: 'x', short: 'x', role: 'defend', group: 'defend', source: { kind: 'grid', key: 'tx_a', weights: { C: 1 } } });
      assert.strictEqual(await rx.restore(), true);
      assert.strictEqual(REG.filter(function (s) { return s.id === 'tx_call'; }).length, 1);
      rx.unload();
      REG.pop();
      assert.strictEqual(REG.length, baseLen);

      // ---- 壊れたデータ ----
      var broken = JSON.parse(JSON.stringify(enc));
      broken.ct = broken.ct.slice(0, -8) + 'AAAAAAAA';
      PD.rangesEnc = broken;
      assert.strictEqual(await rx.restore(), false, '改ざんは false');
      PD.rangesEnc = { v: 1, salt: 'x', iv: '!!', ct: '!!' };
      assert.strictEqual(await rx.restore(), false, '壊れた形でも例外を出さない');
      // 復号はできるが中身が不正（grid が短い）
      var badSrc = makeSrc(); badSrc.grids.tx_a.grid = 'CCC';
      PD.rangesEnc = notesB.encrypt(badSrc, 'open-sesame', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false, '検査に通らなければ false');
      assert.strictEqual(REG.length, baseLen, '失敗では何も足されない');
      assert.strictEqual(rx.isLoaded(), false);
      // 鍵が合わない（別の合言葉で作った暗号文）
      PD.rangesEnc = notesB.encrypt(makeSrc(), 'other', { iter: notesEnc.iter, salt: notesEnc.salt });
      assert.strictEqual(await rx.restore(), false);
      assert.ok(ls.getItem(KEY), '失敗でも講座ノートの鍵は消さない');
      notes.lock();
    } finally {
      rx.unload();
      PD.notesEnc = savedNotesEnc;
      PD.rangesEnc = savedRangesEnc;
      if (lsDesc) Object.defineProperty(root, 'localStorage', lsDesc); else delete root.localStorage;
    }
  }
};
