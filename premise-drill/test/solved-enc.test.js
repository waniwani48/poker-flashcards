// 暗号化された解の場面（PD.solved.loadEnc / unloadEnc）と、data/solved/ に非公開の平文が無いことの静的テスト。
// 実行: node test/run.js solved-enc
// テスト用の合言葉・小さなデータをテスト内で作る（iter を小さく）。本物の合言葉・本物の暗号文には依存しない。
'use strict';

var fs = require('fs');
var path = require('path');

var APP = path.join(__dirname, '..');
var JS = path.join(APP, 'js');
var notesB = require(path.join(APP, 'tools', 'build-notes.js'));
var rangesB = require(path.join(APP, 'tools', 'build-ranges.js'));

var KEY = 'pd_notes_key_v1';
var FAST = { iter: 2000 };
var PRIVATE_SITS = ['bb_call_utg', 'bb_call_hj', 'bb_call_co', 'bb_call_sb', 'btn_call_3bet'];

function makeStub() {
  var data = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

function gridOf(ch) { return new Array(170).join(ch); }

function okRes(obj) { return { ok: true, json: function () { return Promise.resolve(obj); } }; }

module.exports = {
  name: 'solved-enc（暗号化された場面・非公開の平文が無いこと）',
  run: async function (assert) {
    // ---------------------------------------------------------------- (d) 静的：data/solved/ に非公開の平文が無い
    var DIR = path.join(APP, 'data', 'solved');
    var files = fs.readdirSync(DIR);
    var encFiles = files.filter(function (f) { return /\.enc\.json$/.test(f); });
    files.forEach(function (f) {
      PRIVATE_SITS.forEach(function (id) {
        if (f.indexOf(id) === 0) assert.ok(/^[a-z0-9_]+\.\d+\.enc\.json$/.test(f), '非公開の場面のファイルは暗号化の分割だけ：' + f);
      });
    });
    files.filter(function (f) { return /\.json$/.test(f) && !/\.enc\.json$/.test(f) && f !== 'index.json' && f !== 'index-x.json'; }).forEach(function (f) {
      var o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      assert.ok(PRIVATE_SITS.indexOf(o.sit) < 0, f + ' は非公開の場面の平文ではない');
    });
    var pubIdx = fs.readFileSync(path.join(DIR, 'index.json'), 'utf8');
    PRIVATE_SITS.forEach(function (id) { assert.ok(pubIdx.indexOf(id) < 0, '公開の index.json に ' + id + ' が無い'); });
    encFiles.forEach(function (f) {
      var txt = fs.readFileSync(path.join(DIR, f), 'utf8');
      var o = JSON.parse(txt);
      assert.deepStrictEqual(Object.keys(o).sort(), ['ct', 'iv', 'v'], f + ' は { v, iv, ct } だけ');
      assert.ok(txt.indexOf('"boards"') < 0 && txt.indexOf('"ips"') < 0 && txt.indexOf('"note"') < 0, f + ' は中身を平文で持たない');
    });
    var xPath = path.join(DIR, 'index-x.json');
    if (fs.existsSync(xPath)) {
      var xi = JSON.parse(fs.readFileSync(xPath, 'utf8'));
      Object.keys(xi.sits).forEach(function (id) {
        assert.ok(PRIVATE_SITS.indexOf(id) >= 0, 'index-x.json は非公開の場面だけ：' + id);
        var ent = xi.sits[id];
        assert.strictEqual(ent.chunks.reduce(function (a, c) { return a + c.boards; }, 0), ent.boards, id + ' の分割の合計＝総数');
        ent.chunks.forEach(function (c) { assert.ok(/\.enc\.json$/.test(c.file) && files.indexOf(c.file) >= 0, c.file + ' がある'); });
        assert.ok(!('file' in ent), id + ' に平文の file は無い');
      });
    }
    // 配布するコード側に、非公開レンジの出どころ（グリッドの名前）を平文で置かない
    ['bb_vs_utg_20', 'bb_vs_hj_20', 'bb_vs_co_23', 'bb_vs_sb_30', 'x3bp_btn_call', 'x3bp_bb_3bet'].forEach(function (k) {
      ['js/range-data.js', 'js/solved.js', 'js/ui/est.js', 'js/app.js'].forEach(function (f) {
        assert.ok(fs.readFileSync(path.join(APP, f), 'utf8').indexOf(k) < 0, f + ' に ' + k + ' が無い');
      });
    });

    // ---------------------------------------------------------------- 動作：暗号化した分割を鍵で開く
    var root = globalThis;
    var PD = root.PD = root.PD || {};
    PD.cards = require(path.join(JS, 'cards.js'));
    PD.rangeData = require(path.join(JS, 'range-data.js'));
    PD.range = require(path.join(JS, 'range.js'));
    var E = PD.est = require(path.join(JS, 'est.js'));
    var S = PD.solved = require(path.join(JS, 'solved.js'));
    var notes = PD.notes = require(path.join(JS, 'notes.js'));
    var rx = PD.rangesX = require(path.join(JS, 'ranges-x.js'));

    // 他のテストが読み込んだ公開の場面が残っていてもよいように、テスト用の場面だけを見る
    function xs(ip) { return (ip ? S.ipSits() : S.sits()).filter(function (x) { return x === 'tx_call'; }); }

    var savedNotesEnc = PD.notesEnc;
    var savedRangesEnc = PD.rangesEnc;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage');
    var ls = makeStub();
    Object.defineProperty(root, 'localStorage', { value: ls, configurable: true, writable: true });
    var REG = PD.rangeData.situations;
    var baseLen = REG.length;
    try {
      var PASS = 'test-pass-only';
      var notesEnc = notesB.encrypt([{ id: 'a1', title: 't', summary: 's', html: '<p>x</p>' }], PASS, FAST);
      var src = {
        v: 1,
        grids: { tx_a: { grid: gridOf('C'), updatedAt: '2026-11-01', source: 't' } },
        situations: [{ id: 'tx_call', label: 'テスト コール', short: 'テスト コール', role: 'defend', group: 'defend', source: { kind: 'grid', key: 'tx_a', weights: { C: 1, M: 0.5 } } }]
      };
      PD.notesEnc = notesEnc;
      PD.rangesEnc = rangesB.build(src, PASS, notesEnc);

      // 解錠して追加レンジを取り込み、テスト用の分割（ボード1枚ずつ×2）を作る
      assert.strictEqual(await notes.unlock(PASS), true);
      assert.strictEqual(await rx.restore(), true);
      function comboCount(board) {
        var b = PD.cards.parseBoard(board).cards;
        var blocked = {};
        b.forEach(function (c) { blocked[c.r + c.s] = true; });
        var w = E.weightsFor('tx_call', null);
        var n = 0;
        PD.range.HAND_GRID.forEach(function (row) {
          row.forEach(function (hand) {
            if (!((w[hand] || 0) > 0)) return;
            E.expand(hand).forEach(function (h) { if (!blocked[h[0].r + h[0].s] && !blocked[h[1].r + h[1].s]) n++; });
          });
        });
        return n;
      }
      var BOARDS = ['Ks7h2c', 'As7h2c'];
      function chunkObj(board) {
        var n = comboCount(board);
        var boards = {};
        boards[board] = { n: n, expl: 0.4, ip: [50, 25, 25], ipn: 0, ips: '', ipc: {}, r: [{ size: 33, fold: 40, call: 55, raise: 5, cats: { rest: [100, 40] }, s: new Array(n + 1).join('F'), ah: '', bl: '' }] };
        return { v: 2, sit: 'tx_call', ipSit: 'btn_open', mode: 'ipbet', note: 'テスト用の前提（暗号化）', boards: boards };
      }
      function encChunk(obj, pass) {
        var e = notesB.encrypt(obj, pass, { iter: notesEnc.iter, salt: notesEnc.salt });
        return { v: 1, iv: e.iv, ct: e.ct };
      }
      var served = { 'tx_call.0.enc.json': encChunk(chunkObj(BOARDS[0]), PASS), 'tx_call.1.enc.json': encChunk(chunkObj(BOARDS[1]), PASS) };
      var idxX = { v: 1, sits: { tx_call: { chunks: [{ file: 'tx_call.0.enc.json', boards: 1 }, { file: 'tx_call.1.enc.json', boards: 1 }], boards: 2, ipSit: 'btn_open', mode: 'ipbet', potName: 'シングルレイズドポット', defSeat: 'BB', betSeat: 'UTG', stamp: 77, note: 'テスト用の前提（暗号化）' } } };
      Object.keys(served).forEach(function (f) {
        var t = JSON.stringify(served[f]);
        assert.ok(t.indexOf('boards') < 0 && t.indexOf('Ks7h2c') < 0, '暗号文に中身が出ていない');
      });
      var urls = [];
      function setServe(map) {
        S.setFetch(function (url) {
          urls.push(url);
          var f = String(url).replace(/\?.*$/, '').replace(/^.*\//, '');
          if (f === 'index-x.json') return Promise.resolve(okRes(idxX));
          return map[f] ? Promise.resolve(okRes(map[f])) : Promise.resolve({ ok: false });
        });
      }
      setServe(served);

      // ---- (b) 鍵が無いとき：場面が出ない・通信もしない・例外も出ない ----
      rx.unload();
      notes.lock();
      S.unloadEnc();
      urls.length = 0;
      assert.strictEqual(await S.loadEnc(), false, '鍵なしは false');
      assert.strictEqual(urls.length, 0, '開けない状態では通信もしない');
      assert.strictEqual(await S.loadAll(), false, 'loadAll も例外なく false');
      assert.deepStrictEqual(xs(), []);
      assert.deepStrictEqual(xs(true), []);
      assert.strictEqual(S.has('tx_call'), false);
      assert.strictEqual(S.count('tx_call'), 0);
      assert.deepStrictEqual(S.boardIds('tx_call'), []);

      // 鍵はあるが追加レンジが未取り込み → 存在しない扱い
      assert.strictEqual(await notes.unlock(PASS), true);
      urls.length = 0;
      assert.strictEqual(await S.loadEnc(), false, '追加レンジが未取り込みなら false');
      assert.strictEqual(S.has('tx_call'), false);
      assert.strictEqual(urls.length, 0);

      // 鍵が合わない暗号文（別の合言葉で作ったもの）は、場面が出ない・例外も出ない
      assert.strictEqual(await rx.restore(), true);
      setServe({ 'tx_call.0.enc.json': encChunk(chunkObj(BOARDS[0]), 'other-pass'), 'tx_call.1.enc.json': { v: 1, iv: 'AAAA', ct: 'AAAA' } });
      assert.strictEqual(await S.loadEnc(), false, '復号に失敗は false');
      assert.deepStrictEqual(xs(), []);
      assert.strictEqual(S.count('tx_call'), 0);

      // 通信失敗・索引なしでも例外を出さない
      S.setFetch(function () { return Promise.reject(new Error('offline')); });
      assert.strictEqual(await S.loadEnc(), false);
      S.setFetch(function () { return Promise.resolve({ ok: false }); });
      assert.strictEqual(await S.loadEnc(), false);
      S.setFetch(function () { throw new Error('sync'); });
      assert.strictEqual(await S.loadEnc(), false);

      // ---- (a) 鍵がある：復号して今までと同じ形で取り込む。分割は1つ読んで残りは loadMore ----
      setServe(served);
      urls.length = 0;
      assert.strictEqual(await S.loadEnc(function () { return 0; }), true);
      var chunkUrls = urls.filter(function (u) { return !/index-x/.test(u); });
      assert.strictEqual(chunkUrls.length, 1, 'まず1つだけ読む');
      assert.ok(/tx_call\.0\.enc\.json\?d=77$/.test(chunkUrls[0]), '?d=<stamp> 付き：' + chunkUrls[0]);
      assert.deepStrictEqual(xs(), ['tx_call']);
      assert.strictEqual(S.has('tx_call'), true);
      assert.strictEqual(S.count('tx_call'), 2, '総数は索引');
      assert.strictEqual(S.loadedCount('tx_call'), 1);
      assert.deepStrictEqual(S.boardIds('tx_call'), [BOARDS[0]]);
      var mt = S.meta('tx_call');
      assert.deepStrictEqual([mt.ipSit, mt.mode, mt.potName, mt.defSeat, mt.betSeat, mt.note], ['btn_open', 'ipbet', 'シングルレイズドポット', 'BB', 'UTG', 'テスト用の前提（暗号化）']);
      var item = S.makeItem({ type: 'D', sit: 'tx_call' }, function () { return 0.3; });
      assert.ok(item && item.sit === 'tx_call' && item.board === BOARDS[0], '出題に使える');
      assert.strictEqual(await S.loadMore('tx_call', function () { return 0; }), true, '残りは loadMore');
      assert.strictEqual(S.loadedCount('tx_call'), 2);
      assert.deepStrictEqual(S.boardIds('tx_call').slice().sort(), BOARDS.slice().sort());
      assert.strictEqual(await S.loadMore('tx_call'), false, '全部読んだら何もしない');
      // 登録簿に無い場面は索引にあっても読まない
      var idxZ = JSON.parse(JSON.stringify(idxX));
      idxZ.sits.nosuch_sit = idxZ.sits.tx_call;
      S.setFetch(function (url) {
        var f = String(url).replace(/\?.*$/, '').replace(/^.*\//, '');
        return f === 'index-x.json' ? Promise.resolve(okRes(idxZ)) : Promise.resolve(okRes(served[f] || {}));
      });
      await S.loadEnc();
      assert.strictEqual(S.has('nosuch_sit'), false, '登録簿に無い場面は取り込まない');

      // ---- (c) ロックで外れる ----
      rx.unload();
      assert.deepStrictEqual(xs(), [], '追加レンジを外すと場面も出ない（メモリに残っていても）');
      assert.strictEqual(S.count('tx_call'), 0);
      assert.strictEqual(S.has('tx_call'), false);
      assert.strictEqual(S.makeItem({ type: 'D', sit: 'tx_call' }, function () { return 0.3; }), null);
      assert.strictEqual(await rx.restore(), true);
      assert.deepStrictEqual(xs(), ['tx_call'], '取り込み直せば戻る');
      notes.lock();
      rx.unload();
      S.unloadEnc();
      assert.deepStrictEqual(xs(), []);
      assert.strictEqual(S.count('tx_call'), 0);
      assert.strictEqual(await notes.unlock(PASS), true);
      assert.strictEqual(await rx.restore(), true);
      assert.deepStrictEqual(xs(), [], 'unloadEnc でメモリから外れている（読み直すまで出ない）');
      setServe(served);
      assert.strictEqual(await S.loadEnc(), true);
      assert.deepStrictEqual(xs(), ['tx_call']);
    } finally {
      S.setFetch(null);
      S.unloadEnc();
      rx.unload();
      notes.lock();
      PD.notesEnc = savedNotesEnc;
      PD.rangesEnc = savedRangesEnc;
      if (lsDesc) Object.defineProperty(root, 'localStorage', lsDesc); else delete root.localStorage;
    }
    assert.strictEqual(REG.length, baseLen, '登録簿は元に戻る');
    assert.strictEqual(ls.getItem(KEY), null);
  }
};
