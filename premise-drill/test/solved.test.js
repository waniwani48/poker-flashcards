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

    // ---- lookup／heroState／handFold／foldInfo ----
    build(['Ks7h2c', 'As7h2c']);
    assert.strictEqual(S.lookup('nosuch', 'Ks7h2c', 33), null, '未読込の場面は null');
    var fx = S.lookup(SIT, 'Ks7h2c', 33);
    assert.ok(fx && fx.board === 'Ks7h2c' && fx.size === 33 && fx.sit === SIT, '完全一致');
    assert.strictEqual(fx.perm.s, 's');
    assert.strictEqual(fx.perm.h, 'h');
    assert.ok(fx.entry && fx.entry.size === 33 && fx.decoded && fx.decoded.board === 'Ks7h2c');
    assert.strictEqual(S.lookup(SIT, '2c7hKs', 33).board, 'Ks7h2c', 'カードの順番は問わない');
    assert.strictEqual(S.lookup(SIT, PD.cards.parseBoard('7h2cKs').cards, 75).board, 'Ks7h2c', 'カード配列でも');
    assert.strictEqual(S.lookup(SIT, 'Ks7h2c', 50), null, 'サイズが解に無ければ null');
    assert.strictEqual(S.lookup(SIT, 'Qs7h2c', 33), null, '解に無いボードは null');
    // スートの入れ替え（s<->h）
    var sw = S.lookup(SIT, 'Kh7s2c', 33);
    assert.ok(sw && sw.board === 'Ks7h2c', 'スートを入れ替えると一致');
    assert.deepStrictEqual([sw.perm.h, sw.perm.s, sw.perm.c, sw.perm.d], ['s', 'h', 'c', 'd']);
    // 4スートの巡回（h→s, d→h, s→c, c→d）
    var cyc = S.lookup(SIT, 'Kh7d2s', 33);
    assert.ok(cyc && cyc.board === 'Ks7h2c');
    assert.deepStrictEqual([cyc.perm.h, cyc.perm.d, cyc.perm.s, cyc.perm.c], ['s', 'h', 'c', 'd']);
    var invCyc = { s: 'h', h: 'd', c: 's', d: 'c' };   // 解のスート → 渡されたスート
    var invSw = { s: 'h', h: 's', c: 'c', d: 'd' };
    var dec0 = S.decode(SIT, 'Ks7h2c');
    var checked = 0;
    dec0.combos.forEach(function (cb, i) {
      if (i % 5) return;
      var base = S.heroState(fx, cb.cards);
      assert.strictEqual(base, cb.st[33], '元のボードの状態');
      assert.strictEqual(S.heroState(sw, S.swapSuits(cb.cards, invSw)), base, '入れ替え後も同じ状態');
      assert.strictEqual(S.heroState(cyc, S.swapSuits(cb.cards, invCyc)), base, '巡回でも同じ状態');
      assert.strictEqual(S.heroState(cyc, PD.cards.parseHand(S.swapSuits(cb.cards, invCyc)).cards), base, 'カード配列でも');
      checked++;
    });
    assert.ok(checked > 10);
    assert.strictEqual(S.heroState(fx, 'KsAd'), null, 'ボードと重なる');
    assert.strictEqual(S.heroState(fx, '3d4c'), null, 'レンジに無い');
    assert.strictEqual(S.heroState(fx, 'zz'), null);
    assert.strictEqual(S.heroState(null, 'AdAc'), null);
    // handFold：数えて確かめる
    var hands = {};
    dec0.combos.forEach(function (cb) { (hands[cb.hand] = hands[cb.hand] || []).push(cb.st[33]); });
    Object.keys(hands).forEach(function (h) {
      var hf = S.handFold(fx, h);
      assert.strictEqual(hf.n, hands[h].length, h + ' のコンボ数');
      assert.strictEqual(hf.folds, hands[h].filter(function (x) { return x === 'F' || x === 'f'; }).length, h + ' のフォールド数');
    });
    assert.strictEqual(S.handFold(fx, '72o'), null, 'レンジに無いハンドは null');
    assert.strictEqual(S.handFold(fx, 'xx'), null);
    assert.strictEqual(S.handFold(null, 'AKs'), null);
    // 全部 F のとき folds === n、全部 K なら 0
    build(['Ks7h2c'], all2('F'));
    var allF = S.handFold(S.lookup(SIT, 'Ks7h2c', 33), dec0.combos[0].hand);
    assert.ok(allF && allF.n > 0 && allF.folds === allF.n);
    build(['Ks7h2c'], all2('K'));
    assert.strictEqual(S.handFold(S.lookup(SIT, 'Ks7h2c', 33), dec0.combos[0].hand).folds, 0);
    build(['Ks7h2c', 'As7h2c']);
    var fi = S.foldInfo(S.lookup(SIT, 'Kh7s2c', 33));
    assert.strictEqual(fi.fold, 38.4);
    assert.strictEqual(fi.call, 56.6);
    assert.strictEqual(fi.raise, 5);
    assert.deepStrictEqual(fi.cats, S.catRows(SIT, 'Ks7h2c', 33));
    assert.deepStrictEqual(fi.cats.map(function (c) { return c.cat; }), ['rest', 'kHigh', 'aHigh', 'draw', 'pairPlus']);
    assert.strictEqual(S.foldInfo(null), null);
    function all2(code) { return function () { return code; }; }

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

    // ---- 出題 D（a あり＝フォールド・コール・レイズの3択） ----
    // i%5：0=F／-、1=K／C、2=K／R、3=K／-（コールとレイズが混ざる）、4=f／-
    function stI(c, i) { return 'FKKKf'.charAt(i % 5); }
    function actStr(n, f) { var o = ''; for (var q = 0; q < n; q++) o += f(q); return o; }
    function withA(a) { return function (o) { o.r.forEach(function (e) { e.a = typeof a === 'function' ? a(o.n) : a; }); }; }
    function actI(n) { return actStr(n, function (q) { return '-CR--'.charAt(q % 5); }); }
    build(BOARDS, stI, withA(actI));
    var cnt3 = { fold: 0, call: 0, raise: 0 };
    for (i = 0; i < 900; i++) {
      var i3 = S.makeItem({ type: 'D', sit: SIT }, mulberry(500 + i));
      assert.ok(i3 && i3.type === 'D');
      assert.deepStrictEqual(i3.opts, ['fold', 'call', 'raise'], 'a があれば3択');
      var d3 = S.decode(SIT, i3.board);
      var c3 = d3.combos.filter(function (c) { return c.cards === i3.hero.cards; })[0];
      assert.ok(c3.act && c3.act[i3.size], 'a が読まれている');
      var st3 = c3.st[i3.size];
      var ac3 = c3.act[i3.size];
      assert.ok(st3 === 'F' || (st3 === 'K' && (ac3 === 'C' || ac3 === 'R')), 'K＋- や f は出さない：' + st3 + ac3);
      assert.strictEqual(i3.answer, st3 === 'F' ? 'fold' : (ac3 === 'C' ? 'call' : 'raise'), '答えは s／a の文字と一致');
      cnt3[i3.answer]++;
    }
    assert.ok(cnt3.fold > 0 && cnt3.call > 0 && cnt3.raise > 0, '3つとも出る：' + JSON.stringify(cnt3));
    assert.ok(cnt3.fold > cnt3.raise && cnt3.call > cnt3.raise, 'レイズは少なめ：' + JSON.stringify(cnt3));
    assert.ok(Math.abs(cnt3.fold / 900 - 0.45) < 0.08 && Math.abs(cnt3.call / 900 - 0.40) < 0.08, '配分はおよそ45／40／15：' + JSON.stringify(cnt3));
    // ある種類が無ければ残りで割り直す（落ちない・止まらない）
    build(BOARDS, stI, withA(function (n) { return actStr(n, function (q) { return '-C---'.charAt(q % 5); }); }));
    for (i = 0; i < 120; i++) assert.notStrictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(i)).answer, 'raise', 'R が無ければ出ない');
    build(BOARDS, function (c, q) { return q % 2 ? 'K' : 'F'; }, withA(function (n) { return actStr(n, function () { return 'R'; }); }));
    var only = {};
    for (i = 0; i < 120; i++) only[S.makeItem({ type: 'D', sit: SIT }, mulberry(i)).answer] = true;
    assert.deepStrictEqual(Object.keys(only).sort(), ['fold', 'raise'], 'C が無ければ fold と raise だけ');
    build(['Ks7h2c'], function (c, q) { return q % 2 ? 'K' : 'f'; }, withA(function (n) { return actStr(n, function () { return '-'; }); }));
    assert.strictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(1)), null, 'K＋- だけなら出さない');
    // a が無い（古いデータ）は今まで通りの2択
    build(BOARDS, stI);
    for (i = 0; i < 60; i++) {
      var i2 = S.makeItem({ type: 'D', sit: SIT }, mulberry(i));
      assert.deepStrictEqual(i2.opts, ['fold', 'keep'], 'a が無ければ2択');
      assert.ok(S.decode(SIT, i2.board).combos.every(function (c) { return c.act === undefined; }), 'act は付かない');
    }
    // a が壊れていれば無視（ボードは使える）
    [['CR', function (n) { return 'C'; }], ['長さ違い', function (n) { return actStr(n - 1, function () { return 'C'; }); }],
     ['文字違い', function (n) { return actStr(n, function () { return 'X'; }); }], ['数値', function () { return 5; }]].forEach(function (bad) {
      build(['Ks7h2c', 'As7h2c'], stI, withA(bad[1]));
      assert.strictEqual(S.boardIds(SIT).length, 2, bad[0] + '：ボードは使える');
      var dm = S.decode(SIT, 'Ks7h2c');
      assert.ok(dm.combos.every(function (c) { return c.act === undefined || c.act[33] === undefined; }), bad[0] + '：a は無視');
      assert.deepStrictEqual(S.makeItem({ type: 'D', sit: SIT }, mulberry(3)).opts, ['fold', 'keep'], bad[0] + '：2択のまま');
    });
    // 片方のサイズだけ a がある場合は、そのサイズだけ3択
    build(['Ks7h2c'], stI, function (o) { o.r[0].a = actI(o.n); });
    var mixSz = {};
    for (i = 0; i < 80; i++) { var it5 = S.makeItem({ type: 'D', sit: SIT }, mulberry(i)); mixSz[it5.size] = it5.opts.length; }
    assert.deepStrictEqual(mixSz, { 33: 3, 75: 2 }, 'サイズごとに判断');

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

    // ================= 打つ側（ベット判断）=================
    var IPSIT = 'btn_open';
    function countIp(board) {
      var b = PD.cards.parseBoard(board).cards;
      var blocked = {};
      b.forEach(function (c) { blocked[c.r + c.s] = true; });
      var w = E.weightsFor(IPSIT);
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
    // 打つ側のコンボの一覧（状態 'c' で一度読んでから、本物の文字列を作る）
    function ipCombos(board) {
      var n = countIp(board);
      var o = { v: 2, sit: SIT, ipSit: IPSIT, note: 'x', boards: {} };
      o.boards[board] = { n: 0, ipn: n, ips: new Array(n + 1).join('c'), r: [] };
      S.setData(SIT, o);
      return S.decodeIp(SIT, board).combos;
    }
    // stFn(c,i) -> 'B'|'b'|'c'|'C'、ahFn(c,i,size) -> '0123?'、blFn(c,i,size) -> '+-='
    function mkIpBoard(board, stFn, ahFn, blFn, over) {
      var combos = ipCombos(board);
      var n = combos.length;
      var m = mkBoard(board, mixState);
      var rr = m.r.map(function (r) {
        return {
          size: r.size, fold: r.fold, call: r.call, raise: r.raise, cats: r.cats, s: r.s,
          ah: combos.map(function (c, i) { return (ahFn || function (c2, i2) { return '0123'.charAt(i2 % 4); })(c, i, r.size); }).join(''),
          bl: combos.map(function (c, i) { return (blFn || function (c2, i2) { return '+-='.charAt(i2 % 3); })(c, i, r.size); }).join('')
        };
      });
      var o = {
        n: m.n, expl: 0.4, ip: [52.2, 35.1, 12.7], ipn: n,
        ips: combos.map(function (c, i) { return (stFn || function (c2, i2) { return 'BbcC'.charAt((i2 * 5 + (c2.cat === 'pairPlus' ? 1 : 0)) % 4); })(c, i); }).join(''),
        ipc: { rest: [23.3, 52.6], kHigh: [15.7, 34.1], aHigh: [20.2, 30.2], draw: [8.1, 64.5], pairPlus: [32.7, 57.8] },
        r: rr
      };
      if (over) over(o);
      return o;
    }
    function buildIp(boards, stFn, ahFn, blFn, over) {
      var obj = { v: 2, sit: SIT, ipSit: IPSIT, builtAt: '2026-11-29', note: 'テスト用の前提', boards: {} };
      boards.forEach(function (b) { obj.boards[b] = mkIpBoard(b, stFn, ahFn, blFn, over); });
      S.setData(SIT, obj);
      return obj;
    }

    // ---- decodeIp：並び・数 ----
    var ipObj = buildIp(['Ks7h2c']);
    var di = S.decodeIp(SIT, 'Ks7h2c');
    assert.ok(di && di.combos.length === countIp('Ks7h2c') && di.combos.length === ipObj.boards['Ks7h2c'].ipn, '打つ側のコンボ数が ipn と一致');
    var ipOrder = [];
    di.combos.forEach(function (c) { if (ipOrder[ipOrder.length - 1] !== c.hand) ipOrder.push(c.hand); });
    var ipPos = ipOrder.map(function (h) { return grid.indexOf(h); });
    assert.ok(ipPos.every(function (x, i) { return i === 0 || x > ipPos[i - 1]; }), 'HAND_GRID の行→列の順');
    var wIp = E.weightsFor(IPSIT);
    assert.ok(ipOrder.every(function (h) { return wIp[h] > 0; }), '重み > 0 のハンドだけ');
    assert.strictEqual(di.combos[0].cards, PD.cards.fmt(E.expand(ipOrder[0])[0]), '同じハンド内は expand の順');
    di.combos.forEach(function (c, i) {
      assert.ok(!/Ks|7h|2c/.test(c.cards));
      assert.strictEqual(c.st, ipObj.boards['Ks7h2c'].ips.charAt(i), '状態は ips の並び');
      assert.strictEqual(c.ah[33], ipObj.boards['Ks7h2c'].r[0].ah.charAt(i));
      assert.strictEqual(c.bl[75], ipObj.boards['Ks7h2c'].r[1].bl.charAt(i));
      assert.ok(c.cat);
    });
    // ipn が合わなければ null。そのボードは打つ側から外れるが、フォールド判断では使える
    var ipBad = buildIp(['Ks7h2c', 'As7h2c', 'Ad9s6s']);
    ipBad.boards['As7h2c'].ipn += 1;
    S.setData(SIT, ipBad);
    assert.strictEqual(S.decodeIp(SIT, 'As7h2c'), null, 'ipn 不一致は null');
    assert.deepStrictEqual(S.boardIdsIp(SIT), ['Ks7h2c', 'Ad9s6s']);
    assert.ok(S.decode(SIT, 'As7h2c'), 'フォールド判断の側は落とさない');
    assert.strictEqual(S.count(SIT), 3);
    for (i = 0; i < 40; i++) assert.ok(S.makeIpItem({ type: 'J', sit: SIT }, mulberry(i)).board !== 'As7h2c');
    var ipBad2 = buildIp(['Ks7h2c']);
    ipBad2.boards['Ks7h2c'].ips = ipBad2.boards['Ks7h2c'].ips.slice(1);
    S.setData(SIT, ipBad2);
    assert.strictEqual(S.decodeIp(SIT, 'Ks7h2c'), null, 'ips の長さが違えば null');
    assert.strictEqual(S.makeIpItem({ type: 'J', sit: SIT }, mulberry(1)), null);
    S.setData(SIT, { v: 1, boards: { 'Ks7h2c': mkBoard('Ks7h2c', mixState) } });
    assert.strictEqual(S.decodeIp(SIT, 'Ks7h2c'), null, 'v1（打つ側の項目なし）は null');
    assert.strictEqual(S.decodeIp(SIT, 'nosuch'), null);
    assert.strictEqual(S.decodeIp('nosuch', 'Ks7h2c'), null);

    // ---- ipCellView ----
    var allIp = function (ch) { return function () { return ch; }; };
    var inIp = {};
    buildIp(['Ks7h2c'], allIp('B'));
    S.decodeIp(SIT, 'Ks7h2c').combos.forEach(function (c) { inIp[c.hand] = true; });
    var cvi = S.ipCellView(S.decodeIp(SIT, 'Ks7h2c'), 'AKs');
    assert.strictEqual(cvi.length, 169, '169個');
    assert.deepStrictEqual(cvi.map(function (c) { return c.hand; }), grid);
    cvi.forEach(function (c) {
      if (inIp[c.hand]) assert.ok(c.kind === 'bet' && !c.part, c.hand);
      else assert.strictEqual(c.kind, 'none');
    });
    assert.strictEqual(cvi.filter(function (c) { return c.target; }).length, 1);
    buildIp(['Ks7h2c'], allIp('C'));
    cvi = S.ipCellView(S.decodeIp(SIT, 'Ks7h2c'), null);
    assert.ok(cvi.filter(function (c) { return inIp[c.hand]; }).every(function (c) { return c.kind === 'check' && !c.part; }), 'C だけ＝チェック');
    assert.ok(cvi.every(function (c) { return !c.target; }));
    buildIp(['Ks7h2c'], allIp('c'));
    cvi = S.ipCellView(S.decodeIp(SIT, 'Ks7h2c'), null);
    assert.ok(cvi.filter(function (c) { return inIp[c.hand]; }).every(function (c) { return c.kind === 'check' && c.part; }), 'c（0.33）＝混ざる');
    buildIp(['Ks7h2c'], allIp('b'));
    cvi = S.ipCellView(S.decodeIp(SIT, 'Ks7h2c'), null);
    assert.ok(cvi.filter(function (c) { return inIp[c.hand]; }).every(function (c) { return c.part; }), 'b（0.67）＝混ざる（0.75 未満）');
    var b88 = 0;
    buildIp(['Ks7h2c'], function (c) { if (c.hand !== '88') return 'B'; return (b88++ % 6) < 3 ? 'B' : 'C'; });
    cvi = S.ipCellView(S.decodeIp(SIT, 'Ks7h2c'), null);
    assert.ok(cvi.filter(function (c) { return c.hand === '88'; })[0].part === true, '半々は混ざる');
    assert.deepStrictEqual(S.ipCellView(null, null).map(function (c) { return c.kind; }).filter(function (k) { return k !== 'none'; }), []);

    // ---- J ----
    var IPB = ['Ks7h2c', 'As7h2c', 'Ad9s6s', 'Jc8d3h'];
    var ipMix = buildIp(IPB);
    var jBet = 0;
    var jChk = 0;
    for (i = 0; i < 400; i++) {
      var jt = S.makeIpItem({ type: 'J', sit: SIT }, mulberry(i));
      assert.ok(jt && jt.type === 'J' && jt.sit === SIT && jt.ipSit === IPSIT);
      assert.strictEqual(jt.q, 'BB がチェック。このハンドは？');
      assert.deepStrictEqual(jt.opts, ['bet', 'check']);
      var jd = S.decodeIp(SIT, jt.board).combos.filter(function (c) { return c.cards === jt.hero.cards; })[0];
      assert.ok(jd && 'BC'.indexOf(jd.st) >= 0, '状態は B か C だけ');
      assert.strictEqual(jt.answer, jd.st === 'B' ? 'bet' : 'check', '正解は状態と一致');
      assert.strictEqual(jt.hero.bl, jd.bl[33]);
      assert.strictEqual(jt.cat, jd.cat);
      var jinv = {};
      Object.keys(jt.display.map).forEach(function (k) { jinv[jt.display.map[k]] = k; });
      assert.strictEqual(S.swapSuits(jt.display.board, jinv), jt.board);
      assert.strictEqual(S.swapSuits(jt.display.hero, jinv), jt.hero.cards);
      if (jt.answer === 'bet') jBet++; else jChk++;
    }
    assert.ok(jBet > 150 && jChk > 150, '半々ほど：' + jBet + '/' + jChk);
    buildIp(IPB, allIp('B'));
    for (i = 0; i < 30; i++) assert.strictEqual(S.makeIpItem({ type: 'J', sit: SIT }, mulberry(i)).answer, 'bet', 'C が無ければベット側');
    buildIp(IPB, allIp('C'));
    for (i = 0; i < 30; i++) assert.strictEqual(S.makeIpItem({ type: 'J', sit: SIT }, mulberry(i)).answer, 'check');
    buildIp(['Ks7h2c'], function (c, k) { return k % 2 ? 'b' : 'c'; });
    assert.strictEqual(S.makeIpItem({ type: 'J', sit: SIT }, mulberry(1)), null, 'B も C も無ければ出さない');

    // ---- Q ----
    buildIp(IPB);
    for (i = 0; i < 60; i++) {
      var qt = S.makeIpItem({ type: 'Q', sit: SIT }, mulberry(i));
      assert.strictEqual(qt.type, 'Q');
      assert.strictEqual(qt.q, 'このボードで、BTN は全体の何%をチェックする？');
      assert.strictEqual(qt.opts.length, 4);
      assert.ok(qt.opts.indexOf(qt.answer) >= 0 && Math.abs(qt.answer - 52.2) <= 2.5 + 1e-9);
      assert.ok(qt.opts.every(function (o) { return o >= 0 && o <= 100 && o % 5 === 0; }));
      assert.ok(qt.display && !qt.display.hero);
    }

    // ---- R ----
    var rCats = {};
    for (i = 0; i < 200; i++) {
      var rt = S.makeIpItem({ type: 'R', sit: SIT }, mulberry(i));
      assert.strictEqual(rt.type, 'R');
      var rv = ipMix.boards[rt.board].ipc[rt.cat];
      assert.ok(rv[0] >= 8);
      [25, 50, 75].forEach(function (e) { assert.ok(Math.abs(rv[1] - e) >= 4, '境目から 4pt 以上：' + rt.cat + ' ' + rv[1]); });
      assert.strictEqual(rt.answer, BAND(rv[1]));
      assert.deepStrictEqual(rt.opts, ['0-25', '25-50', '50-75', '75-100']);
      assert.strictEqual(rt.q, S.CAT_LABEL[rt.cat] + 'のうち、ベットするのは何割？');
      rCats[rt.cat] = true;
    }
    assert.ok(Object.keys(rCats).length >= 3, 'ばらける：' + Object.keys(rCats));
    buildIp(IPB, null, null, null, function (o) { o.ipc = { rest: [30, 25], kHigh: [10, 50], aHigh: [5, 10], draw: [10, 74], pairPlus: [45, 77] }; });
    for (i = 0; i < 20; i++) assert.strictEqual(S.makeIpItem({ type: 'R', sit: SIT }, mulberry(i)).type, 'Q', '聞ける区分が無ければ Q');
    buildIp(IPB, null, null, null, function (o) { o.ipc = { rest: [30, 98], kHigh: [7.9, 90], aHigh: [10, 52], draw: [10, 22.5], pairPlus: [42.1, 10] }; });
    for (i = 0; i < 60; i++) { var rc = S.makeIpItem({ type: 'R', sit: SIT }, mulberry(i)); assert.ok(rc.cat === 'rest' || rc.cat === 'pairPlus', rc.cat); }

    // ---- H ----
    var BANDS4 = ['0-25', '25-50', '50-75', '75-100'];
    buildIp(IPB, null, function (c, k) { return '0123?'.charAt((k * 3 + (c.cat === 'pairPlus' ? 0 : 1)) % 5); });
    var hPair = 0;
    var hN = 600;
    for (i = 0; i < hN; i++) {
      var ht = S.makeIpItem({ type: 'H', sit: SIT }, mulberry(i));
      assert.strictEqual(ht.type, 'H');
      assert.strictEqual(ht.size, 33);
      assert.strictEqual(ht.q, 'このハンドで 33% を打つ。相手がフォールドするハンドのうち、いま自分に勝っているのは何割？');
      assert.deepStrictEqual(ht.opts, BANDS4);
      var hd = S.decodeIp(SIT, ht.board).combos.filter(function (c) { return c.cards === ht.hero.cards; })[0];
      assert.ok('0123'.indexOf(hd.ah[33]) >= 0 && hd.ah[33] !== '?', '? は出さない');
      assert.strictEqual(ht.answer, BANDS4[Number(hd.ah[33])]);
      assert.strictEqual(ht.value, 38.4, '全体のフォールド量');
      assert.strictEqual(ht.hero.bl, hd.bl[33]);
      if (ht.hero.cat === 'pairPlus') hPair++;
    }
    assert.ok(hPair / hN < 0.3, 'pairPlus は2割前後に抑える：' + (hPair / hN).toFixed(2));
    assert.ok(hPair / hN > 0.05, 'pairPlus も出る：' + (hPair / hN).toFixed(2));
    buildIp(['Ks7h2c'], null, allIp('?'));
    assert.strictEqual(S.makeIpItem({ type: 'H', sit: SIT }, mulberry(1)), null, '全部 ? なら出さない');
    // ah・bl が壊れていたら、その分は出さない／出ない
    buildIp(['Ks7h2c'], null, null, null, function (o) { o.r[0].ah = o.r[0].ah.slice(1); o.r[0].bl = 'x'; });
    var brk = S.decodeIp(SIT, 'Ks7h2c');
    assert.ok(brk && brk.combos.every(function (c) { return c.ah[33] === '?' && c.bl[33] === '='; }));
    assert.strictEqual(S.makeIpItem({ type: 'H', sit: SIT }, mulberry(1)), null);

    // ---- buildIpSession ----
    buildIp(IPB);
    var ises = S.buildIpSession({ sit: SIT, rng: mulberry(5) });
    assert.strictEqual(ises.length, 10);
    assert.strictEqual(ises.map(function (x) { return x.type; }).join(''), 'JJHJJHJJHJ', '並び');
    for (var sdq = 0; sdq < 20; sdq++) {
      S.buildIpSession({ sit: SIT, rng: mulberry(sdq) }).forEach(function (x) { assert.ok(x.type !== 'Q' && x.type !== 'R', 'Q・R は出さない'); });
    }
    for (var sd2 = 0; sd2 < 30; sd2++) {
      var s3 = S.buildIpSession({ sit: SIT, n: 10, rng: mulberry(sd2) });
      assert.strictEqual(s3.length, 10);
      for (i = 1; i < s3.length; i++) assert.notStrictEqual(s3[i].board, s3[i - 1].board);
    }
    assert.strictEqual(S.buildIpSession({ sit: SIT, n: 4, rng: mulberry(1) }).length, 4);
    var sig = function (x) { return x.board + x.type + (x.hero ? x.hero.cards : '') + x.display.board; };
    assert.deepStrictEqual(S.buildIpSession({ sit: SIT, rng: mulberry(9) }).map(sig), S.buildIpSession({ sit: SIT, rng: mulberry(9) }).map(sig), '同じ種で同じ出題');
    S.setData(SIT, { v: 1, boards: {} });
    assert.deepStrictEqual(S.buildIpSession({ sit: SIT, rng: mulberry(5) }), []);

    // ---- 記録：他の集計に混ざらない ----
    buildIp(IPB);
    var brecs = E.emptyRec();
    var bitems = S.buildIpSession({ sit: SIT, rng: mulberry(3) });
    bitems.forEach(function (it2, k) { brecs = E.recordAnswer(brecs, it2, { ok: k % 2 === 0, unknown: false }, 1000, '2026-11-29'); });
    assert.ok(Object.keys(brecs.stats).every(function (k) { return /^bb_call_btn\|[JQRH]\|/.test(k); }));
    assert.strictEqual(E.statKey(bitems[0]), [SIT, 'J', bitems[0].cat, bitems[0].bcls].join('|'));
    assert.strictEqual(E.statKey(S.makeIpItem({ type: 'Q', sit: SIT }, mulberry(1))).split('|')[1], 'Q', '古い記録の Q も読める');
    assert.strictEqual(E.mapData(brecs).total, 0);
    assert.ok(E.catSummary(brecs).every(function (c) { return c.n === 0; }));
    assert.strictEqual(E.hasRecords(brecs), false);
    assert.strictEqual(E.catWeights(brecs), null);
    assert.strictEqual(S.summary(brecs).n, 0, 'フォールド判断の集計に混ざらない');
    assert.strictEqual(S.ipSummary(brecs).n, 10);
    assert.deepStrictEqual([S.ipSummary(brecs).ok, S.ipSummary(brecs).pct], [5, 50]);
    assert.strictEqual(E.betDailyN(brecs, '2026-11-29'), 10, '専用の今日の回答数');
    assert.strictEqual(E.rankDailyN(brecs, '2026-11-29'), 0);
    assert.strictEqual(E.dailyN(brecs, '2026-11-29'), 0);
    var withFold = E.recordAnswer(brecs, S.buildSession({ sit: SIT, rng: mulberry(3) })[0], { ok: true }, 1000, '2026-11-29');
    assert.strictEqual(S.ipSummary(withFold).n, 10, 'フォールド判断は ipSummary に入らない');
    assert.strictEqual(S.summary(withFold).n, 1);
    var bsu = S.summarize(bitems, bitems.map(function () { return { ok: true, unknown: false }; }));
    assert.deepStrictEqual(bsu.byType.map(function (g) { return g.label + g.n; }), ['判断7', '降ろせるハンド3']);
    assert.strictEqual(bsu.ok, 10);
    assert.strictEqual(S.summarize(S.buildSession({ sit: SIT, rng: mulberry(3) }), []).byType.length, 0, 'フォールド判断の集計は今まで通り');

    // ---- 分割ファイルの読み込み ----
    function okRes2(obj) { return { ok: true, json: function () { return Promise.resolve(obj); } }; }
    var chunkObjs = {};
    ['k0', 'k1', 'k2'].forEach(function (k, ci) {
      var bs = [IPB[ci]];
      var o = { v: 2, sit: SIT, ipSit: IPSIT, note: 'チャンクの前提', boards: {} };
      bs.forEach(function (b) { o.boards[b] = mkIpBoard(b); });
      chunkObjs['bb_call_btn.' + ci + '.json'] = o;
    });
    var chunkIdx = { v: 2, sits: { bb_call_btn: { file: 'bb_call_btn.json', chunks: [
      { file: 'bb_call_btn.0.json', boards: 1 }, { file: 'bb_call_btn.1.json', boards: 1 }, { file: 'bb_call_btn.2.json', boards: 1 } ],
      boards: 3, ipSit: IPSIT, stamp: 987, note: '索引の前提' } } };
    var urls = [];
    S.setData(SIT, null);
    S.setFetch(function (url) {
      urls.push(url);
      if (/index\.json/.test(url)) return Promise.resolve(okRes2(chunkIdx));
      var f = url.replace(/\?.*$/, '').replace(/^.*\//, '');
      return chunkObjs[f] ? Promise.resolve(okRes2(chunkObjs[f])) : Promise.resolve({ ok: false });
    });
    var cp = S.load(SIT, function () { return 0.5; }).then(function (ok) {
      assert.strictEqual(ok, true);
      var files = urls.filter(function (u) { return !/index/.test(u); });
      assert.strictEqual(files.length, 1, 'まず1つだけ読む');
      assert.ok(/bb_call_btn\.1\.json\?d=987$/.test(files[0]), '乱数で選んだ分割に ?d=<stamp>：' + files[0]);
      assert.ok(files[0].indexOf('bb_call_btn.json') < 0, '旧版のファイルは読まない');
      assert.strictEqual(S.count(SIT), 3, '総数は索引');
      assert.strictEqual(S.loadedCount(SIT), 1);
      assert.deepStrictEqual(S.boardIds(SIT), [IPB[1]]);
      assert.deepStrictEqual(S.boardIdsIp(SIT), [IPB[1]]);
      assert.strictEqual(S.note(SIT), 'チャンクの前提');
      assert.strictEqual(S.ipSit(SIT), IPSIT);
      assert.ok(S.makeIpItem({ type: 'J', sit: SIT }, mulberry(1)).board === IPB[1], '出題は読み込み済みだけから');
      return S.loadMore(SIT, function () { return 0; });
    }).then(function (ok) {
      assert.strictEqual(ok, true);
      var files = urls.filter(function (u) { return !/index/.test(u); });
      assert.strictEqual(files.length, 2);
      assert.ok(/bb_call_btn\.0\.json\?d=987$/.test(files[1]), '読んでいないものから：' + files[1]);
      assert.strictEqual(S.loadedCount(SIT), 2);
      assert.strictEqual(S.count(SIT), 3);
      return S.loadMore(SIT);
    }).then(function (ok) {
      assert.strictEqual(ok, true);
      assert.strictEqual(S.loadedCount(SIT), 3);
      assert.deepStrictEqual(S.boardIds(SIT).slice().sort(), IPB.slice(0, 3).sort());
      var before = urls.length;
      return S.loadMore(SIT).then(function (ok2) {
        assert.strictEqual(ok2, false, '全部読んだら何もしない');
        assert.strictEqual(urls.length, before, '通信もしない');
      });
    }).then(function () {
      // 同時に2回呼んでも同じ分割を二重に読まない
      S.setData(SIT, null);
      urls.length = 0;
      return S.load(SIT, function () { return 0; });
    }).then(function () {
      var a1 = S.loadMore(SIT, function () { return 0; });
      var a2 = S.loadMore(SIT, function () { return 0; });
      return Promise.all([a1, a2]);
    }).then(function (rs) {
      var files = urls.filter(function (u) { return !/index/.test(u); });
      assert.strictEqual(files.length, 3, '読んだのは3ファイル（load 1＋loadMore 2）。重複なし：' + files.join(','));
      assert.strictEqual(new Set(files).size, 3);
      assert.strictEqual(S.loadedCount(SIT), 3);
      // 失敗した分割は false。読み込み済みはそのまま
      S.setData(SIT, null);
      S.setFetch(function (url) {
        if (/index\.json/.test(url)) return Promise.resolve(okRes2(chunkIdx));
        return /\.0\.json/.test(url) ? Promise.resolve(okRes2(chunkObjs['bb_call_btn.0.json'])) : Promise.reject(new Error('offline'));
      });
      return S.load(SIT, function () { return 0; });
    }).then(function (ok) {
      assert.strictEqual(ok, true);
      return S.loadMore(SIT);
    }).then(function (ok) {
      assert.strictEqual(ok, false, '通信失敗は false（reject しない）');
      assert.strictEqual(S.loadedCount(SIT), 1);
      // 旧形式の索引（chunks 無し）は file を読む。loadMore は何もしない
      S.setData(SIT, null);
      var u2 = [];
      S.setFetch(function (url) {
        u2.push(url);
        if (/index\.json/.test(url)) return Promise.resolve(okRes2({ v: 1, sits: { bb_call_btn: { file: 'bb_call_btn.json', boards: 4, stamp: 5 } } }));
        return Promise.resolve(okRes2(JSON.parse(JSON.stringify(mixObj))));
      });
      return S.load(SIT).then(function (ok3) {
        assert.strictEqual(ok3, true);
        assert.ok(/bb_call_btn\.json\?d=5$/.test(u2[1]));
        assert.strictEqual(S.count(SIT), 4);
        assert.strictEqual(S.loadedCount(SIT), 4);
        return S.loadMore(SIT);
      }).then(function (ok4) {
        assert.strictEqual(ok4, false);
        assert.strictEqual(u2.length, 2, '旧形式は追加の通信なし');
        S.setData(SIT, null);
        assert.strictEqual(S.loadedCount(SIT), 0);
        S.setFetch(null);
        return S.loadMore(SIT);
      });
    }).then(function (ok) {
      assert.strictEqual(ok, false, 'データが無ければ何もしない');
      S.setFetch(null);
      S.setData(SIT, null);
    });

    return cp.then(function () {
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
      var pubIdx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', 'index.json'), 'utf8'));
      assert.deepStrictEqual(Object.keys(pubIdx.sits), ['bb_call_btn'], '公開の索引は BTN vs BB だけ（3ベットポットは暗号化した側）');
      // 3ベットポットは作り物の6枚（同梱の4状態レンジで解いた旧版）を足して、場面が2つあるときの動きを確かめる
      var FXD = require('./solved-fixture');
      var idx = FXD.readData(ROOT, 'index.json');
      assert.ok(idx.sits[SIT] && idx.sits[SIT].file === 'bb_call_btn.json');
      // 総数は索引＝各分割の合計（何枚・何分割でもよい）。旧形式のファイルは先頭の分割のコピー
      assert.ok(Array.isArray(idx.sits[SIT].chunks) && idx.sits[SIT].chunks.length >= 1);
      assert.strictEqual(idx.sits[SIT].boards, idx.sits[SIT].chunks.reduce(function (a, c) { return a + c.boards; }, 0), '索引のボード数＝各分割の合計');
      assert.strictEqual(Object.keys(real.boards).length, idx.sits[SIT].chunks[0].boards, '旧形式は先頭の分割と同じ枚数');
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
      // ---- 実物：索引に載っている全場面・全分割（受ける席・打つ席とも、全ボードで並びの数が合うこと） ----
      var sitKeys = Object.keys(idx.sits);
      assert.ok(sitKeys.indexOf('bb_call_btn') >= 0 && sitKeys.indexOf('btn_call_3bet') >= 0, '2場面が索引にある');
      var realBySit = {};
      sitKeys.forEach(function (key) {
        var ent = idx.sits[key];
        assert.ok(E.sitById(key), key + ' が登録簿にある');
        assert.ok(Array.isArray(ent.chunks) && ent.chunks.length >= 1, key + ' の索引は分割つき');
        assert.strictEqual(ent.chunks.reduce(function (a, c) { return a + c.boards; }, 0), ent.boards, key + ' の分割のボード数の合計が総数');
        assert.ok(typeof ent.ipSit === 'string' && E.sitById(ent.ipSit), key + ' の打つ側の席が登録簿にある');
        assert.ok(ent.mode === 'ipbet' || ent.mode === 'oopbet', key + ' の mode');
        ['potName', 'defSeat', 'betSeat', 'note'].forEach(function (k) { assert.ok(typeof ent[k] === 'string' && ent[k].length > 0, key + ' の ' + k); });
        var allChunk = { v: 2, boards: {} };
        var seenIp = {};
        ent.chunks.forEach(function (ch) {
          var co = FXD.readData(ROOT, ch.file);
          assert.strictEqual(Object.keys(co.boards).length, ch.boards, ch.file + ' のボード数');
          Object.keys(co.boards).forEach(function (b) {
            assert.ok(!seenIp[b], key + ' ' + b + ' が分割をまたいで重複していない');
            seenIp[b] = true;
            allChunk.boards[b] = co.boards[b];
            var info = co.boards[b];
            assert.strictEqual(typeof info.ipn, 'number');
            assert.strictEqual(info.ips.length, info.ipn, b + ' の ips の長さ');
            assert.ok(/^[BbcC]+$/.test(info.ips), b + ' の ips は BbcC だけ');
            info.r.forEach(function (r) {
              assert.strictEqual(r.ah.length, info.ipn, b + ' ' + r.size + ' の ah の長さ');
              assert.ok(/^[0123?]+$/.test(r.ah), b + ' の ah は 0123? だけ');
              assert.strictEqual(r.bl.length, info.ipn, b + ' ' + r.size + ' の bl の長さ');
              assert.ok(/^[+\-=]+$/.test(r.bl), b + ' の bl は +-= だけ');
            });
            var shareSum = 0;
            Object.keys(info.ipc).forEach(function (c) { shareSum += info.ipc[c][0]; });
            assert.ok(shareSum >= 99 && shareSum <= 101, b + ' の ipc のレンジ比の合計 ' + shareSum);
            var ipSum = info.ip[0] + info.ip[1] + info.ip[2];
            assert.ok(ipSum >= 99 && ipSum <= 101, b + ' の ip の合計 ' + ipSum);
          });
        });
        realBySit[key] = Object.assign({ ipSit: ent.ipSit, mode: ent.mode, potName: ent.potName, defSeat: ent.defSeat, betSeat: ent.betSeat, note: ent.note }, allChunk);
        S.setData(key, realBySit[key]);
        var badBoards = [];
        Object.keys(allChunk.boards).forEach(function (b) {
          var info = allChunk.boards[b];
          if (!S.decode(key, b)) badBoards.push(key + ' ' + b + '（受ける席：n=' + info.n + ' / 並び=' + (S.decode(key, b) ? 'ok' : 'ng') + '）');
          if (!S.decodeIp(key, b)) badBoards.push(key + ' ' + b + '（打つ席：ipn=' + info.ipn + '）');
        });
        assert.deepStrictEqual(badBoards, [], '並びの数が合わないボード');
        assert.strictEqual(S.boardIds(key).length, ent.boards, key + ' の全ボードが受ける席で使える');
        assert.strictEqual(S.boardIdsIp(key).length, ent.boards, key + ' の全ボードが打つ席で使える');
        var ris = S.buildIpSession({ sit: key, rng: mulberry(12) });
        if (S.BET_EXCLUDED_SITS.indexOf(key) >= 0) {
          assert.strictEqual(ris.length, 0, key + ' はベット判断に出さない');
        } else {
          assert.strictEqual(ris.length, 10);
          assert.strictEqual(ris.map(function (x) { return x.type; }).join(''), 'JJHJJHJJHJ');
        }
        var rs = S.buildSession({ sit: key, rng: mulberry(11) });
        assert.strictEqual(rs.length, 10);
        var mt = S.meta(key);
        assert.deepStrictEqual([mt.ipSit, mt.mode, mt.potName, mt.defSeat, mt.betSeat, mt.note, mt.count, mt.loaded],
          [ent.ipSit, ent.mode, ent.potName, ent.defSeat, ent.betSeat, ent.note, ent.boards, ent.boards], key + ' の meta');
      });
      assert.deepStrictEqual(S.sits(), ['bb_call_btn', 'btn_call_3bet'], 'データのある場面（登録簿の順）');
      assert.deepStrictEqual(S.BET_EXCLUDED_SITS.slice().sort(), ['bb_call_hj', 'btn_call_3bet'], 'ベット判断に出さない場面');
      assert.deepStrictEqual(S.ipSits(), ['bb_call_btn'], '3ベットポットはベット判断の場面に出ない（フォールド判断には出る）');

      // ---- 複数場面：'all'・席の名前・ボード1枚 ----
      var oneBoard = function (key, seats) {
        var o = JSON.parse(JSON.stringify(realBySit[key]));
        var b0 = Object.keys(o.boards)[0];
        var only = {}; only[b0] = o.boards[b0];
        o.boards = only;
        Object.keys(seats || {}).forEach(function (k) { o[k] = seats[k]; });
        return o;
      };
      S.setData('bb_call_btn', oneBoard('bb_call_btn'));
      S.setData('btn_call_3bet', oneBoard('btn_call_3bet'));
      var mix = S.buildSession({ sit: 'all', n: 40, rng: mulberry(5) });
      var seenSits = {};
      mix.forEach(function (x) { seenSits[x.sit] = (seenSits[x.sit] || 0) + 1; });
      assert.ok(seenSits.bb_call_btn > 8 && seenSits.btn_call_3bet > 8, "'all' は両方の場面から出る：" + JSON.stringify(seenSits));
      var mixIp = S.buildIpSession({ sit: 'all', n: 40, rng: mulberry(6) });
      var seenIpSits = {};
      mixIp.forEach(function (x) { seenIpSits[x.sit] = true; assert.strictEqual(x.ipSit, S.meta(x.sit).ipSit); });
      assert.ok(seenIpSits.bb_call_btn && !seenIpSits.btn_call_3bet, "打つ席の 'all' に除外した場面は出ない");
      // 場面を等確率で選ぶ（ボード数に比例しない）
      var many = S.buildSession({ sit: 'all', n: 400, rng: mulberry(8) });
      var c3 = many.filter(function (x) { return x.sit === 'btn_call_3bet'; }).length;
      assert.ok(c3 > 140 && c3 < 260, '場面は等確率：' + c3 + '/400');
      // ボードが1枚の場面でも10問（同じボードが続いてよい）
      var one = S.buildSession({ sit: 'btn_call_3bet', rng: mulberry(9) });
      assert.strictEqual(one.length, 10);
      assert.ok(one.every(function (x) { return x.board === Object.keys(realBySit.btn_call_3bet.boards)[0]; }));
      // 除外した場面は、明示しても出題を作らない
      assert.strictEqual(S.buildIpSession({ sit: 'btn_call_3bet', rng: mulberry(10) }).length, 0);
      assert.strictEqual(S.makeIpItem({ type: 'Q', sit: 'btn_call_3bet' }, mulberry(10)), null);
      // 問いの文の確認のため、除外を一時的に外す（oopbet の言い回しは、ほかに試せる場面が無い）
      var EX = S.BET_EXCLUDED_SITS; var exSaved = EX.slice(); EX.length = 0;
      var oneIp = S.buildIpSession({ sit: 'btn_call_3bet', rng: mulberry(10) });
      assert.strictEqual(oneIp.length, 10);
      // 問いの文：席の名前（oopbet は最初の番）
      var jOop = oneIp.filter(function (x) { return x.type === 'J'; })[0];
      assert.strictEqual(jOop.q, 'フロップ、最初の番。このハンドは？');
      assert.strictEqual(S.makeIpItem({ type: 'Q', sit: 'btn_call_3bet' }, mulberry(10)).q, 'このボードで、BB は全体の何%をチェックする？');
      assert.strictEqual(one.filter(function (x) { return x.type === 'N'; })[0].q.indexOf('このボードで、BTN は '), 0);
      var jIp = S.buildIpSession({ sit: 'bb_call_btn', rng: mulberry(10) }).filter(function (x) { return x.type === 'J'; })[0];
      assert.strictEqual(jIp.q, 'BB がチェック。このハンドは？');
      // 席の名前は場面のデータに従う
      S.setData('btn_call_3bet', oneBoard('btn_call_3bet', { defSeat: 'SB', betSeat: 'CO', mode: 'ipbet' }));
      assert.strictEqual(S.buildSession({ sit: 'btn_call_3bet', rng: mulberry(9) }).filter(function (x) { return x.type === 'N'; })[0].q.indexOf('このボードで、SB は '), 0);
      var q2 = S.buildIpSession({ sit: 'btn_call_3bet', rng: mulberry(10) });
      assert.strictEqual(S.makeIpItem({ type: 'Q', sit: 'btn_call_3bet' }, mulberry(10)).q, 'このボードで、CO は全体の何%をチェックする？');
      assert.strictEqual(q2.filter(function (x) { return x.type === 'J'; })[0].q, 'SB がチェック。このハンドは？');
      EX.push.apply(EX, exSaved);
      assert.strictEqual(S.buildIpSession({ sit: 'btn_call_3bet', rng: mulberry(10) }).length, 0, '除外を戻した');
      // 使える場面が無ければ null
      S.setData('bb_call_btn', null);
      S.setData('btn_call_3bet', null);
      assert.deepStrictEqual(S.sits(), []);
      assert.strictEqual(S.makeItem({ type: 'D', sit: 'all' }, mulberry(1)), null);
      assert.strictEqual(S.makeIpItem({ type: 'J', sit: 'all' }, mulberry(1)), null);

      // ---- loadAll：索引にある全場面を1つずつ ----
      S.setFetch(function (url) {
        var f = String(url).replace(/\?.*$/, '').replace(/^.*\//, '');
        return Promise.resolve(okRes(FXD.readData(ROOT, f)));
      });
      return S.loadAll().then(function (ok) {
        assert.strictEqual(ok, true);
        assert.deepStrictEqual(S.sits(), ['bb_call_btn', 'btn_call_3bet']);
        assert.strictEqual(S.meta('btn_call_3bet').mode, 'oopbet');
        assert.strictEqual(S.meta('btn_call_3bet').defSeat, 'BTN');
        assert.strictEqual(S.meta('btn_call_3bet').betSeat, 'BB');
        assert.strictEqual(S.meta('btn_call_3bet').potName, '3ベットポット');
        S.setFetch(function () { return Promise.reject(new Error('offline')); });
        return S.loadAll();
      }).then(function (ok2) {
        assert.strictEqual(ok2, false, '通信失敗は false');
        S.setFetch(null);
        S.setData('bb_call_btn', null);
        S.setData('btn_call_3bet', null);
      });
    });
    return p.then(function () { S.setFetch(null); delete PD.solved; });
    });
  }
};
