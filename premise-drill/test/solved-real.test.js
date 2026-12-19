// 実物の暗号化データの通し確認：本物の合言葉で解錠 → 追加レンジ（js/ranges.enc.js）を取り込み → 3ベットポットの解（data/solved/btn_call_3bet.*.enc.json）を
// 全部読んで、全ボードのコンボの並びが合うこと。private/passphrase.txt がある端末だけで走る（無ければ何もしない）。
// 実行: node test/run.js solved-real
// 合言葉・レンジの中身・解の中身は、出力にもメッセージにも出さない。
'use strict';

var fs = require('fs');
var path = require('path');

var APP = path.join(__dirname, '..');
var JS = path.join(APP, 'js');
var DIR = path.join(APP, 'data', 'solved');
var SIT = 'btn_call_3bet';
var IP = 'bb_3bet_btn';

function makeStub() {
  var data = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

module.exports = {
  name: 'solved-real（実物：3ベットポットの解を解錠して全ボード読む）',
  run: async function (assert) {
    var pp = path.join(APP, 'private', 'passphrase.txt');
    if (!fs.existsSync(pp)) return; // 合言葉の無い環境では確かめられない
    var root = globalThis;
    var PD = root.PD = root.PD || {};
    PD.cards = require(path.join(JS, 'cards.js'));
    PD.rangeData = require(path.join(JS, 'range-data.js'));
    PD.range = require(path.join(JS, 'range.js'));
    var E = PD.est = require(path.join(JS, 'est.js'));
    var S = PD.solved = require(path.join(JS, 'solved.js'));
    var notes = PD.notes = require(path.join(JS, 'notes.js'));
    var rx = PD.rangesX = require(path.join(JS, 'ranges-x.js'));

    var savedNotesEnc = PD.notesEnc;
    var savedRangesEnc = PD.rangesEnc;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage');
    Object.defineProperty(root, 'localStorage', { value: makeStub(), configurable: true, writable: true });
    var REG = PD.rangeData.situations;
    var baseLen = REG.length;
    var sit3 = E.sitById(SIT);
    var sitIp = E.sitById(IP);
    var src3 = sit3.source;
    var srcIp = sitIp.source;
    var w4 = E.weightsFor(SIT);
    try {
      delete require.cache[require.resolve(path.join(JS, 'notes.enc.js'))];
      delete require.cache[require.resolve(path.join(JS, 'ranges.enc.js'))];
      PD.notesEnc = require(path.join(JS, 'notes.enc.js'));
      PD.rangesEnc = require(path.join(JS, 'ranges.enc.js'));
      var pass = fs.readFileSync(pp, 'utf8').split(/\r?\n/)[0];

      // 施錠中：3ベットポットの解は無い扱い。レンジは同梱の4状態
      assert.strictEqual(rx.isLoaded(), false);
      assert.strictEqual(S.has(SIT), false, '施錠中は場面が無い');
      assert.ok(!sit3.exact && !sitIp.exact);

      // 解錠 → 追加レンジ。3ベットポットの2場面が、ハンドごとの重みに置き換わる
      assert.strictEqual(await notes.unlock(pass), true, '解錠できる');
      assert.strictEqual(await rx.restore(), true, '追加レンジを取り込める');
      assert.strictEqual(E.sitById(SIT), sit3);
      assert.strictEqual(sit3.exact, true, 'BTN のコールレンジが置き換わる');
      assert.strictEqual(sitIp.exact, true, 'BB の 3ベットレンジが置き換わる');
      assert.strictEqual(sit3.source.kind, 'hands');
      [[SIT, sit3], [IP, sitIp]].forEach(function (x) {
        var pct = E.weightedCombos(x[0]) / 1326 * 100;
        assert.ok(Math.abs(pct - x[1].check.pct) <= 0.3, x[0] + ' の重み付きコンボ数が全体頻度と合う');
        var w = E.weightsFor(x[0]);
        Object.keys(w).forEach(function (h) { assert.ok(w[h] >= 0 && w[h] <= 1, x[0] + ' の重みは 0〜1'); });
      });

      // 解のデータ：索引 → 分割を全部
      var idx = JSON.parse(fs.readFileSync(path.join(DIR, 'index-x.json'), 'utf8'));
      var ent = idx.sits[SIT];
      assert.ok(ent && Array.isArray(ent.chunks) && ent.chunks.length >= 1, '暗号化した索引に 3ベットポットがある');
      assert.strictEqual(ent.mode, 'oopbet');
      assert.strictEqual(ent.ipSit, IP);
      S.setFetch(function (url) {
        var f = String(url).replace(/\?.*$/, '').replace(/^.*\//, '');
        var body = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
        return Promise.resolve({ ok: true, json: function () { return Promise.resolve(body); } });
      });
      assert.strictEqual(await S.loadEnc(), true);
      for (var guard = 0; guard < 200; guard++) { if (!(await S.loadMore(SIT))) break; }
      assert.strictEqual(S.count(SIT), ent.boards, '総数は索引どおり');
      assert.strictEqual(S.boardIds(SIT).length, ent.boards, '全ボードが受ける席（BTN）で使える＝コンボの並びが合う');
      assert.strictEqual(S.boardIdsIp(SIT).length, ent.boards, '全ボードが打つ席（BB）でも並びが合う');
      assert.ok(S.sits().indexOf(SIT) >= 0, 'フォールド判断の場面に出る');
      assert.ok(S.ipSits().indexOf(SIT) < 0, 'ベット判断には出さない（Wizard と合わない）');
      var mt = S.meta(SIT);
      assert.deepStrictEqual([mt.mode, mt.defSeat, mt.betSeat, mt.potName], ['oopbet', 'BTN', 'BB', '3ベットポット']);
      assert.ok(mt.note.indexOf('ハンドごとの頻度') >= 0, '前提の文にレンジの作り方が書いてある');
      // 答え合わせに出る表：全体（fold＋call＋raise）と区分のレンジ比が 100 になる。レンジ表は 169 マスで、レンジのハンドだけ色が付く
      var inRange = Object.keys(E.weightsFor(SIT)).filter(function (h) { return E.weightsFor(SIT)[h] > 0; }).length;
      S.boardIds(SIT).forEach(function (b) {
        [33, 75].forEach(function (size) {
          var t = S.totals(SIT, b, size);
          assert.ok(t && Math.abs(t.fold + t.call + t.raise - 100) <= 1, b + ' ' + size + ' の全体が 100');
          var share = S.catRows(SIT, b, size).reduce(function (a, r) { return a + r.share; }, 0);
          assert.ok(Math.abs(share - 100) <= 1, b + ' ' + size + ' の区分のレンジ比が 100');
        });
        var cells = S.cellView(S.decode(SIT, b), 33, null);
        var colored = cells.filter(function (c) { return c.kind !== 'none'; }).length;
        assert.ok(cells.length === 169 && colored > 0 && colored <= inRange, b + ' のレンジ表');
      });
      // a（コール／レイズの区別）があれば、長さがコンボ数と同じで、D は3択。無ければ2択（再生成の前後どちらでも通る）
      S.boardIds(SIT).forEach(function (b) {
        var dd = S.decode(SIT, b);
        [33, 75].forEach(function (size) {
          var withA = dd.combos.filter(function (c) { return c.act && c.act[size]; }).length;
          assert.ok(withA === 0 || withA === dd.combos.length, b + ' ' + size + '：a は全コンボにあるか、全く無いか');
        });
      });
      for (var q = 0; q < 40; q++) {
        var dq = S.makeItem({ type: 'D', sit: SIT }, function () { return Math.random(); });
        if (!dq) continue;
        var hasA = S.decode(SIT, dq.board).combos.every(function (c) { return c.act && c.act[dq.size]; });
        assert.deepStrictEqual(dq.opts, hasA ? ['fold', 'call', 'raise'] : ['fold', 'keep'], 'D の選択肢は a の有無に従う');
      }
      var items = S.buildSession({ sit: SIT, rng: function () { return 0.37; } });
      assert.strictEqual(items.length, 10);
      assert.ok(items.every(function (x) { return x.sit === SIT; }));
      // ほかの暗号化した場面も、読んだ分は全部使える
      Object.keys(idx.sits).forEach(function (k) {
        if (k === SIT || !S.has(k)) return;
        assert.ok(S.loadedCount(k) > 0, k + ' の読んだ分割が使える');
      });

      // 施錠：解はメモリから外れ、レンジは同梱の4状態に戻る
      S.unloadEnc();
      rx.unload();
      notes.lock();
      assert.strictEqual(S.has(SIT), false);
      assert.strictEqual(sit3.source, src3);
      assert.strictEqual(sitIp.source, srcIp);
      assert.deepStrictEqual(E.weightsFor(SIT), w4);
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
  }
};
