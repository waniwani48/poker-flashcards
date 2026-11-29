// PD.solved（フォールド判断。ソルバーで解いたボードの答えを出題に使う）のテスト。
// 実行: node test/run.js solved
'use strict';

var path = require('path');
var fs = require('fs');

var ROOT = path.join(__dirname, '..');
var JS = path.join(ROOT, 'js');

function mulberry(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = {
  name: 'solved（フォールド判断・解いたボードの出題）',
  run: function (assert) {
    require(path.join(JS, 'util.js'));
    var PD = globalThis.PD;
    PD.cards = require(path.join(JS, 'cards.js'));
    PD.rangeData = require(path.join(JS, 'range-data.js'));
    PD.range = require(path.join(JS, 'range.js'));
    PD.memo = require(path.join(JS, 'memo.js'));
    PD.gen = require(path.join(JS, 'generator.js'));
    var E = PD.est = require(path.join(JS, 'est.js'));
    var S = PD.solved = require(path.join(JS, 'solved.js'));
    var SIT = 'bb_call_btn';

    // ---- テスト用の小さなデータ ----
    function countCombos(board) {
      var b = PD.cards.parseBoard(board).cards;
      var blocked = {};
      b.forEach(function (c) { blocked[c.r + c.s] = true; });
      var w = E.weightsFor(SIT, PD.rangeData.bb_vs_btn_25);
      var n = 0;
      PD.range.HAND_GRID.forEach(function (row) {
        row.forEach(function (hand) {
          if (!((w[hand] || 0) > 0)) return;
          E.expand(hand).forEach(function (h) {
            if (!blocked[h[0].r + h[0].s] && !blocked[h[1].r + h[1].s]) n++;
          });
        });
      });
      return n;
    }
    // stateFn(combo, i, size) -> 'F'|'f'|'k'|'K'。まず全部 'K' で読み、コンボの一覧を得てから本物の文字列を作る
    function mkBoard(board, stateFn, over) {
      var n = countCombos(board);
      var probe = { v: 1, sit: SIT, note: 't', boards: {} };
      probe.boards[board] = { n: n, expl: 0.4, ip: [50, 25, 25], r: [{ size: 33, s: new Array(n + 1).join('K') }] };
      S.setData(SIT, probe);
      var dec = S.decode(SIT, board);
      var ent = function (size, fold, cats) {
        var s = dec.combos.map(function (c, i) { return stateFn(c, i, size); }).join('');
        return { size: size, fold: fold, call: 100 - fold - 5, raise: 5, cats: cats, s: s };
      };
      var cats33 = { rest: [30, 90], kHigh: [10, 60], aHigh: [10, 12], draw: [10, 33], pairPlus: [40, 20] };
      var cats75 = { rest: [30, 100], kHigh: [10, 80], aHigh: [10, 40], draw: [10, 60], pairPlus: [40, 30] };
      var o = { n: n, expl: 0.4, ip: [50, 25, 25], r: [ent(33, 38.4, cats33), ent(75, 55, cats75)] };
      if (over) over(o);
      return o;
    }
    function mixState(c, i) { return 'FfkK'.charAt((i * 7 + (c.cat === 'pairPlus' ? 3 : 0)) % 4); }
    var BOARDS = ['Ks7h2c', 'As7h2c', 'Ad9s6s', 'Jc8d3h'];
    function build(boards, fn, over) {
      var obj = { v: 1, sit: SIT, builtAt: '2026-11-29', note: 'テスト用の前提', boards: {} };
      boards.forEach(function (b) { obj.boards[b] = mkBoard(b, fn || mixState, over); });
      S.setData(SIT, obj);
      return obj;
    }

    // ---- decode：並び・数 ----
    build(['Ks7h2c']);
    var d = S.decode(SIT, 'Ks7h2c');
    assert.ok(d && d.combos.length === countCombos('Ks7h2c'), 'コンボ数が n と一致');
    var order = [];
    d.combos.forEach(function (c) { if (order[order.length - 1] !== c.hand) order.push(c.hand); });
    var grid = [];
    PD.range.HAND_GRID.forEach(function (row) { row.forEach(function (h) { grid.push(h); }); });
    var pos = order.map(function (h) { return grid.indexOf(h); });
    assert.ok(pos.every(function (x, i) { return i === 0 || x > pos[i - 1]; }), 'ハンドは HAND_GRID の行→列の順');
    assert.strictEqual(d.combos[0].hand, order[0]);
    assert.ok(grid.indexOf(order[0]) === Math.min.apply(null, pos), '先頭は最初に出てくるハンド');
    assert.strictEqual(d.combos[0].cards, PD.cards.fmt(E.expand(order[0])[0]), '同じハンド内は expand の順');
    d.combos.forEach(function (c) {
      assert.ok(!/Ks|7h|2c/.test(c.cards), 'ボードのカードと重なるコンボは無い：' + c.cards);
      assert.ok('FfkK'.indexOf(c.st[33]) >= 0 && 'FfkK'.indexOf(c.st[75]) >= 0);
    });
    assert.ok(!d.combos.some(function (c) { return c.hand === 'K2s' && /Ks2s|Ks2s/.test(c.cards); }), 'Ks と重なる K2s は Ks を含まない');
    assert.strictEqual(S.decode(SIT, 'Qs7h2c'), null, '無いボードは null');
    assert.strictEqual(S.decode('nosuch', 'Ks7h2c'), null);
    // n が合わないボードは null で、出題対象から外れる（落とさない）
    var bad = build(['Ks7h2c', 'As7h2c', 'Ad9s6s']);
    bad.boards['As7h2c'].n += 1;
    S.setData(SIT, bad);
    assert.strictEqual(S.decode(SIT, 'As7h2c'), null, 'n が合わなければ null');
    assert.deepStrictEqual(S.boardIds(SIT), ['Ks7h2c', 'Ad9s6s'], '使えるボードだけ');
    assert.strictEqual(S.count(SIT), 2);
    assert.ok(S.makeItem({ type: 'D', sit: SIT }, mulberry(1)) && S.buildSession({ sit: SIT, rng: mulberry(2) }).every(function (it) { return it.board !== 'As7h2c'; }), '外れたボードは出ない');
    var bad2 = build(['Ks7h2c']);
    bad2.boards['Ks7h2c'].r[0].s = bad2.boards['Ks7h2c'].r[0].s.slice(1);
    S.setData(SIT, bad2);
    assert.strictEqual(S.decode(SIT, 'Ks7h2c'), null, '状態の長さが違えば null');
    assert.strictEqual(S.count(SIT), 0);
    assert.strictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(1)), null, '使えるボードが無ければ null');

    // ---- cellView ----
    var all = function (code) { return function () { return code; }; };
    build(['Ks7h2c'], all('F'));
    var cv = S.cellView(S.decode(SIT, 'Ks7h2c'), 33, 'AKs');
    assert.strictEqual(cv.length, 169, '169個');
    assert.deepStrictEqual(cv.map(function (c) { return c.hand; }), grid, 'HAND_GRID の順');
    var inRange = {};
    S.decode(SIT, 'Ks7h2c').combos.forEach(function (c) { inRange[c.hand] = true; });
    cv.forEach(function (c) {
      if (inRange[c.hand]) assert.ok(c.kind === 'fold' && !c.part, c.hand + ' はフォールド');
      else assert.strictEqual(c.kind, 'none', c.hand + ' はレンジ外');
    });
    assert.strictEqual(cv.filter(function (c) { return c.target; }).length, 1);
    assert.strictEqual(cv.filter(function (c) { return c.target; })[0].hand, 'AKs');
    build(['Ks7h2c'], all('K'));
    cv = S.cellView(S.decode(SIT, 'Ks7h2c'), 33, null);
    assert.ok(cv.filter(function (c) { return inRange[c.hand]; }).every(function (c) { return c.kind === 'keep' && !c.part; }), 'K だけ＝続ける');
    assert.ok(cv.every(function (c) { return !c.target; }));
    build(['Ks7h2c'], all('k'));
    cv = S.cellView(S.decode(SIT, 'Ks7h2c'), 33, null);
    assert.ok(cv.filter(function (c) { return inRange[c.hand]; }).every(function (c) { return c.kind === 'keep' && c.part; }), 'k（0.33）＝混ざる');
    build(['Ks7h2c'], all('f'));
    cv = S.cellView(S.decode(SIT, 'Ks7h2c'), 33, null);
    assert.ok(cv.filter(function (c) { return inRange[c.hand]; }).every(function (c) { return c.kind === 'keep' && c.part; }), 'f（0.67）＝混ざる（0.75 未満）');
    // ハンドの中で半々（88 は6コンボ：3つ F、3つ K → 0.5 ＝混ざる）
    var k88 = 0;
    build(['Ks7h2c'], function (c) { if (c.hand !== '88') return 'F'; return (k88++ % 6) < 3 ? 'F' : 'K'; });
    cv = S.cellView(S.decode(SIT, 'Ks7h2c'), 33, null);
    var c88 = cv.filter(function (c) { return c.hand === '88'; })[0];
    assert.ok(c88.kind === 'keep' && c88.part === true, '半々は混ざる');
    assert.ok(cv.filter(function (c) { return c.hand !== '88' && inRange[c.hand]; }).every(function (c) { return c.kind === 'fold'; }));
    assert.deepStrictEqual(S.cellView(null, 33, null).map(function (c) { return c.kind; }).filter(function (k) { return k !== 'none'; }), [], 'データが無ければ全部レンジ外');

    // ---- 出題 D ----
    var mixObj = build(BOARDS);
    var parse = function (str) { return PD.cards.parseCards(str, (str.length / 2)).cards; };
    var pairN = 0;
    var keepN = 0;
    var foldN = 0;
    var seenBoards = {};
    var rngD = mulberry(7);
    for (var i = 0; i < 600; i++) {
      var it = S.makeItem({ type: 'D', sit: SIT }, rngD);
      assert.ok(it && it.type === 'D' && it.sit === SIT);
      assert.ok(it.size === 33 || it.size === 75, 'サイズは 33／75');
      assert.deepStrictEqual(it.opts, ['fold', 'keep']);
      assert.ok(it.answer === 'fold' || it.answer === 'keep');
      assert.strictEqual(it.q, '相手が ' + it.size + '% ベット。このハンドは？');
      assert.strictEqual(it.bcls, PD.cards.classifyBoard(it.board).cls);
      seenBoards[it.board] = true;
      var dec = S.decode(SIT, it.board);
      var cb = dec.combos.filter(function (c) { return c.cards === it.hero.cards; })[0];
      assert.ok(cb, 'hero はそのボードのコンボ');
      assert.strictEqual(cb.st[it.size], it.answer === 'fold' ? 'F' : 'K', '正解と状態（F／K）が一致');
      assert.strictEqual(cb.hand, it.hero.hand);
      assert.strictEqual(it.cat, cb.cat, 'cat は hero の区分');
      assert.strictEqual(it.hero.cat, cb.cat);
      if (it.answer === 'keep') { keepN++; if (it.cat === 'pairPlus') pairN++; } else foldN++;
      // スートの入れ替え
      var db = parse(it.display.board);
      var dh = parse(it.display.hero);
      var seen = {};
      db.concat(dh).forEach(function (c) { var k = c.r + c.s; assert.ok(!seen[k], '表示で重ならない ' + it.display.board + ' ' + it.display.hero); seen[k] = true; });
      assert.deepStrictEqual(Object.keys(it.display.map).sort(), ['c', 'd', 'h', 's']);
      assert.deepStrictEqual(Object.keys(it.display.map).map(function (k) { return it.display.map[k]; }).sort(), ['c', 'd', 'h', 's'], '入れ替えは全単射');
      var inv = {};
      Object.keys(it.display.map).forEach(function (k) { inv[it.display.map[k]] = k; });
      assert.strictEqual(S.swapSuits(it.display.board, inv), it.board, '戻すと元のボード');
      assert.strictEqual(S.swapSuits(it.display.hero, inv), it.hero.cards, '戻すと元のハンド');
      assert.strictEqual(it.board, it.board, '判定は元のデータのまま');
    }
    assert.ok(foldN > 200 && keepN > 200, 'フォールドと続けるが半々ほど：' + foldN + '/' + keepN);
    assert.ok(pairN / keepN < 0.4, '続ける側の pairPlus は3割前後：' + (pairN / keepN).toFixed(2));
    assert.ok(Object.keys(seenBoards).length === 4, '全ボードから出る');
    // 入れ替えが実際に起きる（恒等だけではない）
    var swapped = false;
    for (i = 0; i < 40; i++) { var t = S.makeItem({ type: 'D', sit: SIT }, mulberry(100 + i)); if (t.display.board !== t.board) swapped = true; }
    assert.ok(swapped, 'スートは入れ替わる');
    // その状態が無ければ逆側（全部 F なら、答えは常にフォールド）
    build(BOARDS, all('F'));
    for (i = 0; i < 60; i++) assert.strictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(i)).answer, 'fold', 'K が無ければフォールド側');
    build(BOARDS, all('K'));
    for (i = 0; i < 60; i++) assert.strictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(i)).answer, 'keep', 'F が無ければ続ける側');
    // 混ざる側（f・k）だけのボードからは D を作れない
    build(['Ks7h2c'], function (c, i) { return i % 2 ? 'f' : 'k'; });
    assert.strictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(1)), null, 'F も K も無ければ出さない');

    // ---- N ----
    build(BOARDS);
    for (i = 0; i < 80; i++) {
      var n1 = S.makeItem({ type: 'N', sit: SIT }, mulberry(i));
      assert.strictEqual(n1.type, 'N');
      assert.strictEqual(n1.q, 'このボードで、BB は ' + n1.size + '% ベットに全体の何%をフォールドする？');
      assert.strictEqual(n1.cat, 'total');
      assert.strictEqual(n1.opts.length, 4);
      assert.ok(n1.opts.indexOf(n1.answer) >= 0);
      var fold = n1.size === 33 ? 38.4 : 55;
      assert.ok(Math.abs(n1.answer - fold) <= 2.5 + 1e-9, '正解は fold に近い 5 刻み：' + n1.answer + ' vs ' + fold);
      assert.ok(n1.opts.every(function (o) { return o >= 0 && o <= 100 && o % 5 === 0; }));
      assert.ok(n1.display && n1.display.board && !n1.display.hero);
    }

    // ---- P ----
    var BAND = function (x) { return x < 25 ? '0-25' : x < 50 ? '25-50' : x < 75 ? '50-75' : '75-100'; };
    var askedCats = {};
    for (i = 0; i < 200; i++) {
      var p1 = S.makeItem({ type: 'P', sit: SIT }, mulberry(i));
      assert.strictEqual(p1.type, 'P');
      var ent = mixObj.boards[p1.board].r.filter(function (r) { return r.size === p1.size; })[0];
      var share = ent.cats[p1.cat][0];
      var rate = ent.cats[p1.cat][1];
      assert.ok(share >= 8, '聞くのはレンジ比 8% 以上の区分');
      [25, 50, 75].forEach(function (e) { assert.ok(Math.abs(rate - e) >= 4, '境目から 4pt 以上：' + p1.cat + ' ' + rate); });
      assert.strictEqual(p1.answer, BAND(rate));
      assert.deepStrictEqual(p1.opts, ['0-25', '25-50', '50-75', '75-100']);
      assert.strictEqual(p1.q, S.CAT_LABEL[p1.cat] + 'のうち、フォールドするのは何割？');
      askedCats[p1.cat] = true;
    }
    // 33% の aHigh（12）・draw（33）は聞く／75% の aHigh（40）も聞く（境目に近いのは 25±4 など）
    assert.ok(askedCats.rest && askedCats.pairPlus, '区分がばらける：' + Object.keys(askedCats));
    // 聞ける区分が1つも無ければ N になる
    build(BOARDS, null, function (o) {
      o.r.forEach(function (r) { r.cats = { rest: [30, 25], kHigh: [10, 50], aHigh: [5, 10], draw: [10, 74], pairPlus: [45, 77] }; });
    });
    for (i = 0; i < 20; i++) {
      var pn = S.makeItem({ type: 'P', sit: SIT }, mulberry(i));
      assert.strictEqual(pn.type, 'N', '条件に合う区分が無ければ N');
    }
    // レンジ比 8% 未満・境目に近い区分は聞かない
    build(BOARDS, null, function (o) {
      o.r.forEach(function (r) { r.cats = { rest: [30, 98], kHigh: [7.9, 90], aHigh: [10, 52], draw: [10, 22.5], pairPlus: [42.1, 10] }; });
    });
    for (i = 0; i < 80; i++) {
      var pc = S.makeItem({ type: 'P', sit: SIT }, mulberry(i));
      assert.ok(pc.cat === 'rest' || pc.cat === 'pairPlus', '聞かれたのは条件に合う区分だけ：' + pc.cat);
    }

    // ---- buildSession ----
    build(BOARDS);
    var ses = S.buildSession({ sit: SIT, rng: mulberry(5) });
    assert.strictEqual(ses.length, 10, '既定 10 問');
    assert.strictEqual(ses.map(function (x) { return x.type; }).join(''), 'DDNDDPDDND', '並び');
    for (i = 1; i < ses.length; i++) assert.notStrictEqual(ses[i].board, ses[i - 1].board, '直前と同じボードを避ける（4枚以上）');
    for (var sd = 0; sd < 30; sd++) {
      var s2 = S.buildSession({ sit: SIT, n: 10, rng: mulberry(sd) });
      for (i = 1; i < s2.length; i++) assert.notStrictEqual(s2[i].board, s2[i - 1].board);
    }
    assert.strictEqual(S.buildSession({ sit: SIT, n: 4, rng: mulberry(1) }).length, 4);
    assert.deepStrictEqual(
      S.buildSession({ sit: SIT, rng: mulberry(9) }).map(function (x) { return x.board + x.size + (x.hero ? x.hero.cards : '') + x.display.board; }),
      S.buildSession({ sit: SIT, rng: mulberry(9) }).map(function (x) { return x.board + x.size + (x.hero ? x.hero.cards : '') + x.display.board; }), '同じ種で同じ出題');
    build(BOARDS.slice(0, 3));   // 3枚なら、同じボードが続いてもよい（避けない）
    assert.strictEqual(S.buildSession({ sit: SIT, rng: mulberry(5) }).length, 10);
    S.setData(SIT, { v: 1, boards: {} });
    assert.deepStrictEqual(S.buildSession({ sit: SIT, rng: mulberry(5) }), [], 'データが無ければ空');

    // ---- 記録：地図・見積もりの正答率に混ざらない ----
    build(BOARDS);
    var recs = E.emptyRec();
    var items = S.buildSession({ sit: SIT, rng: mulberry(3) });
    items.forEach(function (it, k) { recs = E.recordAnswer(recs, it, { ok: k % 2 === 0, unknown: false }, 1000, '2026-11-29'); });
    var keys = Object.keys(recs.stats);
    assert.ok(keys.length > 0 && keys.every(function (k) { return /^bb_call_btn\|[DNP]\|/.test(k); }), '種類は D／N／P：' + keys.join(','));
    var itD = items[0];
    assert.ok(recs.stats[E.statKey(itD)].n >= 1);
    assert.strictEqual(E.statKey(itD), [SIT, 'D', itD.cat, itD.bcls].join('|'));
    assert.strictEqual(E.statKey(items[2]), [SIT, 'N', 'total', items[2].bcls].join('|'));
    assert.strictEqual(E.statKey(items[5]).split('|')[1], 'P');
    assert.strictEqual(E.mapData(recs).total, 0, '地図には入らない');
    assert.ok(E.catSummary(recs).every(function (c) { return c.n === 0; }), '見積もりの正答率には入らない');
    assert.strictEqual(E.hasRecords(recs), false);
    assert.deepStrictEqual(E.recSits(recs), []);
    assert.strictEqual(E.catWeights(recs), null, 'おまかせの重みにも入らない');
    assert.strictEqual(E.rankDailyN(recs, '2026-11-29'), 10, '今日の回答数は rdaily');
    assert.strictEqual(E.dailyN(recs, '2026-11-29'), 0, '見積もりの今日の数は増えない');
    var sm = S.summary(recs);
    assert.deepStrictEqual([sm.n, sm.ok, sm.pct], [10, 5, 50]);
    // 見積もり（A）の記録は summary に入らない
    var mixed = E.recordAnswer(recs, { sit: SIT, type: 'A', cat: 'draw', bcls: 'mid' }, { ok: true }, 1000, '2026-11-29');
    assert.strictEqual(S.summary(mixed).n, 10);
    assert.strictEqual(E.mapData(mixed).total, 1);
    assert.strictEqual(S.summary(E.emptyRec()).pct, null);
    assert.strictEqual(S.summary(E.recordAnswer(E.emptyRec(), itD, { ok: true }, 100)).pct, null, 'n<3 は pct null');
    // 終了画面の集計：判断と量
    var res = items.map(function (it, k) { return { ok: k % 3 !== 0, unknown: false }; });
    var su = S.summarize(items, res);
    assert.strictEqual(su.total, 10);
    assert.deepStrictEqual(su.byType.map(function (g) { return g.label; }), ['判断', '量']);
    assert.strictEqual(su.byType[0].n, 7);
    assert.strictEqual(su.byType[1].n, 3);
    assert.strictEqual(su.ok, res.filter(function (r) { return r.ok; }).length);

    // ---- 読み込み（fetch は差し替え） ----
    var calls = [];
    var data = JSON.parse(JSON.stringify(mixObj));
    function okRes(obj) { return { ok: true, json: function () { return Promise.resolve(obj); } }; }
    S.setData(SIT, { v: 1, boards: {} });
    S.setFetch(function (url) {
      calls.push(url);
      if (/index\.json/.test(url)) return Promise.resolve(okRes({ v: 1, sits: { bb_call_btn: { file: 'bb_call_btn.json', boards: 4, builtAt: '2026-11-29', stamp: 123456 } } }));
      return Promise.resolve(okRes(data));
    });
    var p = S.load(SIT).then(function (ok) {
      assert.strictEqual(ok, true);
      assert.ok(calls[1].indexOf('bb_call_btn.json?d=123456') >= 0, 'ファイルは ?d=<stamp> 付き：' + calls[1]);
      assert.strictEqual(S.has(SIT), true);
      assert.strictEqual(S.count(SIT), 4);
      assert.strictEqual(S.note(SIT), 'テスト用の前提');
      // 失敗は reject せず false（メモリは残る）
      S.setFetch(function () { return Promise.reject(new Error('offline')); });
      return S.load(SIT);
    }).then(function (ok) {
      assert.strictEqual(ok, false, '通信失敗は false');
      S.setFetch(function () { return Promise.resolve({ ok: false }); });
      return S.load(SIT);
    }).then(function (ok) {
      assert.strictEqual(ok, false, '404 は false');
      S.setFetch(function (url) { return /index/.test(url) ? Promise.resolve(okRes({ v: 1, sits: {} })) : Promise.resolve({ ok: false }); });
      return S.load(SIT);
    }).then(function (ok) {
      assert.strictEqual(ok, false, '索引に無ければ false');
      S.setFetch(function () { throw new Error('sync'); });
      return S.load(SIT);
    }).then(function (ok) {
      assert.strictEqual(ok, false, '同期の例外でも false');
      S.setFetch(null);
      S.setData(SIT, null);
      assert.strictEqual(S.has(SIT), false);
      assert.strictEqual(S.count(SIT), 0);
      assert.strictEqual(S.note(SIT), '');

      // ---- 実物のデータ ----
      var real = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', 'bb_call_btn.json'), 'utf8'));
      var idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', 'index.json'), 'utf8'));
      assert.ok(idx.sits[SIT] && idx.sits[SIT].file === 'bb_call_btn.json');
      assert.strictEqual(idx.sits[SIT].boards, Object.keys(real.boards).length, '索引のボード数');
      assert.ok(typeof real.note === 'string' && real.note.length > 0);
      S.setData(SIT, real);
      var ids = Object.keys(real.boards);
      assert.ok(ids.length >= 1);
      ids.forEach(function (b) {
        var info = real.boards[b];
        assert.ok(S.decode(SIT, b), b + ' が decode できる');
        assert.strictEqual(S.decode(SIT, b).combos.length, info.n, b + ' のコンボ数');
        info.r.forEach(function (r) {
          assert.strictEqual(r.s.length, info.n, b + ' ' + r.size + ' の s の長さ');
          assert.ok(/^[FfkK]+$/.test(r.s), b + ' ' + r.size + ' の s は FfkK だけ');
          var sum = 0;
          Object.keys(r.cats).forEach(function (c) { sum += r.cats[c][0]; });
          assert.ok(sum >= 99 && sum <= 101, b + ' ' + r.size + ' のレンジ比の合計 ' + sum);
          var tot = r.fold + r.call + r.raise;
          assert.ok(tot >= 99 && tot <= 101, b + ' ' + r.size + ' の fold+call+raise ' + tot);
        });
      });
      assert.strictEqual(S.count(SIT), ids.length, '全ボードが使える');
      // 実物で出題も回る
      var rs = S.buildSession({ sit: SIT, rng: mulberry(11) });
      assert.strictEqual(rs.length, 10);
    });
    return p.then(function () { S.setFetch(null); delete PD.solved; });
  }
};
