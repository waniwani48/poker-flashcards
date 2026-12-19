// premise-drill: PD.solved。「フォールド判断」練習の中身（純粋ロジック。DOM は触らない）。
//   ソルバーで実際に解いたボード（data/solved/<sit>.json）の答えをそのまま出題に使う。目安の並びでは答えを決めない。
//   load(sit) / loadAll() / setData(sit, obj) / has / boardIds / count / note : データの読み込みと参照（読み込みは差し替え可）
//   meta(sit) / sits() / ipSits() : 場面ごとの情報（打つ席・ポットの種類・席の名前・前提・枚数）と、出題できる場面の一覧。出題の sit に 'all' を渡すと場面を等確率で選ぶ
//   lookup(sit, board, size) / heroState / handFold / foldInfo : 採点用。渡されたボードを（スートの入れ替えも含めて）解から探し、hero の状態・ハンド名ごとのフォールド数・全体の量を返す
//   decode(sit, board)        : コンボごとの状態（F／f／k／K）を、ハンドと区分に結びつける。数が合わなければ null
//   cellView(decoded, size, heroHand) : 13×13 のレンジ表の各マス { hand, kind, part, target }
//   decodeIp / ipCellView / makeIpItem / buildIpSession / ipSummary : 打つ側（ベット判断）。J＝判断／Q＝チェックの量／R＝区分のベット率／H＝降ろせるハンドの中身
//   load / loadMore / count / loadedCount : 分割ファイル（chunks）を1つずつ足していく
//   makeItem / buildSession   : 出題。D＝判断（フォールド・コール・レイズ。a が無い古いデータは フォールドか続けるか）／N＝全体のフォールド量／P＝区分ごとのフォールド割合
//   loadEnc / unloadEnc      : 暗号化された場面（data/solved/index-x.json と <sit>.<k>.enc.json）。講座ノートの鍵で開く（PD.notes.decryptOther）。
//                              鍵が無い・復号に失敗・追加レンジ（PD.rangesX）が未取り込みなら、その場面は存在しない扱い（sits() に出ない・count 0・例外も出さない）
//   summary(rec) / summarize  : 記録（PD.est の pd_est_v1）と終了画面の集計
// コンボの並び順（データ生成側と同じ）：PD.range.HAND_GRID を行→列の順に回し、重み > 0 のハンド（その場面のレンジ。PD.est.weightsFor）を
//   PD.est.expand の順に並べる。ボードのカードと重なるコンボは飛ばす。
// 3ベットポット（btn_call_3bet）は v43 から暗号化した側だけに置く。レンジは追加レンジ（PD.rangesX）がハンドごとの重みに置き換えたものを使うので、
//   施錠中は場面ごと存在しない（同梱の4状態レンジとはコンボ数が合わない＝decode が null を返すので、古いデータが混ざっても出題されない）。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

if (typeof require === 'function') {
  if (!PD.est) { try { require('./est'); } catch (e) { /* 無ければ出題は作れない */ } }
}

PD.solved = (function () {
  'use strict';

  var SESSION_N = 10;
  var PATTERN = 'DDNDDPDDND';
  var IP_PATTERN = 'JJHJJHJJHJ';
  var IP_PAIR_SHARE = 0.2;
  var IP_SIZE = 33;
  var DIR = 'data/solved/';
  var ENC_INDEX = 'index-x.json';
  var SIZES = [33, 75];
  var EPS = 1e-9;
  var BANDS = ['0-25', '25-50', '50-75', '75-100'];
  var BAND_LABEL = { '0-25': '0〜25%', '25-50': '25〜50%', '50-75': '50〜75%', '75-100': '75〜100%' };
  var EDGES = [25, 50, 75];
  var EDGE_MARGIN = 4;
  var P_MIN_SHARE = 8;
  var PAIR_SHARE = 0.3;
  var DEG = { F: 1, f: 0.67, k: 0.33, K: 0 };
  var IP_DEG = { B: 1, b: 0.67, c: 0.33, C: 0 };
  /** 区分の表示名（弱い方から） */
  var CAT_ORDER = ['rest', 'kHigh', 'aHigh', 'draw', 'pairPlus'];
  var CAT_LABEL = { rest: '残り（Q以下）', kHigh: 'Kハイ', aHigh: 'Aハイ', draw: 'ドロー', pairPlus: 'ペア以上' };
  var TYPE_LABEL = { D: '判断', N: '量', P: '量', J: '判断', Q: '量', R: '量', H: '降ろせるハンド' };

  var ALL = 'all';
  /**
   * ベット判断（打つ側の出題）に出さない場面。GTO Wizard と照合したら、ベットかチェックかの向きが逆のハンドの種類が見つかった
   * （bb_call_hj は3種類、btn_call_3bet は1種類。2026-11-30。3ベットポットはレンジを直した解でも K72r・A72r で1種類ずつ逆。2026-12-02）。フォールド判断（受ける側）には今まで通り出る。
   * ipSits（場面選び・おまかせ）と makeIpItem／buildIpSession（明示の場面も）の両方で外す。
   */
  var BET_EXCLUDED_SITS = ['bb_call_hj', 'btn_call_3bet'];
  function betExcluded(sit) { return BET_EXCLUDED_SITS.indexOf(sit) >= 0; }
  var DEFAULT_META = { ipSit: 'btn_open', mode: 'ipbet', potName: 'シングルレイズドポット', defSeat: 'BB', betSeat: 'BTN' };
  var META_KEYS = ['ipSit', 'mode', 'potName', 'defSeat', 'betSeat'];

  var store = {};          // sit -> { enc（暗号化された場面なら true）, boards, note, ipSit, mode, potName, defSeat, betSeat, total, entry, loaded, pending, decoded, decodedIp, usable, usableIp }
  var fetcher = null;      // テスト用の差し替え

  function est() { return PD.est; }
  function cards() { return PD.cards; }
  function rnd(r) { return typeof r === 'function' ? r : Math.random; }
  function round1(x) { return Math.round(x * 10) / 10; }

  function pickOne(arr, r) {
    var i = Math.floor(rnd(r)() * arr.length);
    if (i >= arr.length) i = arr.length - 1;
    return arr[i];
  }

  // ---------------------------------------------------------------- 読み込み

  /** 暗号化された場面を開ける状態か（鍵があり、追加レンジが取り込まれている） */
  function encReady() {
    var n = PD.notes;
    var x = PD.rangesX;
    return !!(n && typeof n.decryptOther === 'function' && x && typeof x.isLoaded === 'function' && x.isLoaded());
  }

  /** 場面の中身。暗号化された場面は、いま開けられる状態でなければ無いものとして扱う */
  function st(sit) {
    var s = store[sit];
    if (!s) return null;
    if (s.enc && !encReady()) return null;
    return s;
  }

  function setFetch(fn) { fetcher = typeof fn === 'function' ? fn : null; }

  function getFetch() {
    if (fetcher) return fetcher;
    return (typeof root.fetch === 'function') ? function (u, o) { return root.fetch(u, o); } : null;
  }

  function validObj(o) { return !!o && typeof o === 'object' && o.boards && typeof o.boards === 'object'; }

  function newStore() {
    return { enc: false, boards: {}, note: '', ipSit: '', mode: '', potName: '', defSeat: '', betSeat: '', total: null, entry: null, loaded: {}, pending: {}, decoded: {}, decodedIp: {}, usable: null, usableIp: null, canon: null };
  }

  /** 分割（または全体）のボードを手元に足す。同じボードは新しい方で置き換え、展開済みの結果は捨てる */
  function mergeChunk(s, obj) {
    Object.keys(obj.boards).forEach(function (b) {
      s.boards[b] = obj.boards[b];
      delete s.decoded[b];
      delete s.decodedIp[b];
    });
    s.usable = null;
    s.usableIp = null;
    s.canon = null;
    if (typeof obj.note === 'string' && obj.note) s.note = obj.note;
    setMeta(s, obj);
  }

  /** 場面の情報（打つ席・ポットの種類・席の名前）を、あるものだけ写す */
  function setMeta(s, o) {
    META_KEYS.forEach(function (k) { if (o && typeof o[k] === 'string' && o[k]) s[k] = o[k]; });
  }

  /** 同期で差し込む（テスト用。1つの分割として扱う）。取り込み済みの展開結果は捨てる */
  function setData(sit, obj) {
    if (!validObj(obj)) { delete store[sit]; return false; }
    var s = newStore();
    mergeChunk(s, obj);
    store[sit] = s;
    return true;
  }

  function chunkFiles(ent) {
    var out = [];
    if (ent && Array.isArray(ent.chunks)) {
      ent.chunks.forEach(function (c) { if (c && typeof c.file === 'string' && c.file) out.push(c.file); });
    }
    return out;
  }

  /** 1ファイルを ?d=<stamp> 付きで読んで足す。enc なら復号してから足す（開けなければ足さない）。失敗は false */
  function fetchChunk(sit, ent, file, enc) {
    var f = getFetch();
    if (!f) return Promise.resolve(false);
    if (enc && !encReady()) return Promise.resolve(false);
    var url = DIR + file + '?d=' + encodeURIComponent(ent.stamp === undefined ? '' : ent.stamp);
    try {
      return Promise.resolve(f(url)).then(function (r2) {
        if (!r2 || !r2.ok) return false;
        return r2.json().then(function (raw) {
          return enc ? PD.notes.decryptOther(raw) : raw;
        }).then(function (obj) {
          if (!validObj(obj)) return false;
          if (enc && !encReady()) return false; // 読んでいる間にロックされた
          var s = store[sit] || (store[sit] = newStore());
          s.enc = !!enc;
          s.entry = ent;
          s.total = typeof ent.boards === 'number' ? ent.boards : null;
          if (typeof ent.note === 'string' && ent.note && !s.note) s.note = ent.note;
          setMeta(s, ent);
          s.loaded[file] = true;
          mergeChunk(s, obj);
          return true;
        });
      }).catch(function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  /**
   * index.json → 分割があればその中から1つをランダムに（無ければ旧形式の file を）読む。
   * 読んだ分割はメモリに足していく。失敗は reject せず false
   */
  function load(sit, rng) {
    return withIndex(function (idx) { return loadFrom(idx, sit, rng); });
  }

  /** index.json を読んで fn(idx) を呼ぶ。失敗は false */
  function withIndex(fn) {
    var f = getFetch();
    if (!f) return Promise.resolve(false);
    try {
      return Promise.resolve(f(DIR + 'index.json', { cache: 'no-cache' })).then(function (res) {
        if (!res || !res.ok) return false;
        return res.json().then(fn);
      }).catch(function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function loadFrom(idx, sit, rng, enc) {
    var ent = idx && idx.sits && idx.sits[sit];
    if (!ent) return Promise.resolve(false);
    var files = chunkFiles(ent);
    if (!files.length) {
      if (!ent.file || enc) return Promise.resolve(false);
      return fetchChunk(sit, ent, ent.file, false);
    }
    var s = store[sit];
    var left = files.filter(function (x) { return !(s && s.loaded[x]); });
    if (!left.length) { s.entry = ent; s.total = typeof ent.boards === 'number' ? ent.boards : s.total; return Promise.resolve(true); }
    return fetchChunk(sit, ent, pickOne(left, rng), enc);
  }

  /** 索引にある全場面について、分割を1つずつ読む。1つでも読めたら true。失敗は reject しない。暗号化された場面も（開けられれば）続けて読む */
  function loadAll(rng) {
    return withIndex(function (idx) {
      var keys = (idx && idx.sits) ? Object.keys(idx.sits) : [];
      if (!keys.length) return false;
      return Promise.all(keys.map(function (k) {
        return loadFrom(idx, k, rng, false).catch(function () { return false; });
      })).then(function (oks) { return oks.some(function (x) { return x === true; }); });
    }).then(function (ok) {
      return loadEnc(rng).then(function (ok2) { return ok || ok2; });
    });
  }

  /**
   * 暗号化された場面（index-x.json）を読む。開けない状態（鍵なし・追加レンジ未取り込み）なら通信もせず false。
   * 登録簿に無い場面は読まない。失敗は reject せず false
   */
  function loadEnc(rng) {
    if (!encReady()) return Promise.resolve(false);
    var f = getFetch();
    if (!f) return Promise.resolve(false);
    try {
      return Promise.resolve(f(DIR + ENC_INDEX, { cache: 'no-cache' })).then(function (res) {
        if (!res || !res.ok) return false;
        return res.json().then(function (idx) {
          var keys = (idx && idx.sits) ? Object.keys(idx.sits) : [];
          var E = est();
          keys = keys.filter(function (k) { return !!(E && typeof E.sitById === 'function' && E.sitById(k)); });
          if (!keys.length) return false;
          return Promise.all(keys.map(function (k) {
            return loadFrom(idx, k, rng, true).catch(function () { return false; });
          })).then(function (oks) { return oks.some(function (x) { return x === true; }); });
        });
      }).catch(function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  /** 暗号化された場面をメモリから外す（ロックしたとき） */
  function unloadEnc() {
    Object.keys(store).forEach(function (k) { if (store[k] && store[k].enc) delete store[k]; });
  }

  /** まだ読んでいない分割を1つ読む（無ければ何もしない＝false）。待たなくてよい */
  function loadMore(sit, rng) {
    var s = st(sit);
    if (!s || !s.entry) return Promise.resolve(false);
    var left = chunkFiles(s.entry).filter(function (x) { return !s.loaded[x] && !s.pending[x]; });
    if (!left.length) return Promise.resolve(false);
    var file = pickOne(left, rng);
    s.pending[file] = true;
    return fetchChunk(sit, s.entry, file, s.enc).then(function (ok) { delete s.pending[file]; return ok; });
  }

  function has(sit) { return !!st(sit); }

  /** 解いたボードの総数（索引の数。索引が無ければ読み込み済みの数） */
  function count(sit) {
    var s = st(sit);
    if (!s) return 0;
    var n = usableIds(sit).length;
    return (typeof s.total === 'number' && s.total > n) ? s.total : n;
  }

  /** 読み込み済みで使えるボードの数 */
  function loadedCount(sit) { return st(sit) ? usableIds(sit).length : 0; }

  function note(sit) { return (st(sit) && store[sit].note) || ''; }

  /** 打つ側のシチュエーション id（データに無ければ btn_open） */
  function ipSit(sit) { return (st(sit) && store[sit].ipSit) || DEFAULT_META.ipSit; }

  function metaVal(sit, k) { return (st(sit) && store[sit][k]) || DEFAULT_META[k]; }

  /** 場面の情報 { ipSit, mode:'ipbet'|'oopbet', potName, defSeat, betSeat, note, count, loaded } */
  function meta(sit) {
    return {
      ipSit: ipSit(sit), mode: metaVal(sit, 'mode'), potName: metaVal(sit, 'potName'),
      defSeat: metaVal(sit, 'defSeat'), betSeat: metaVal(sit, 'betSeat'),
      note: note(sit), count: count(sit), loaded: loadedCount(sit)
    };
  }

  /** 登録簿の並び（受ける側の id）。登録簿に無いものは後ろ（挿入順） */
  function sortSits(list) {
    var E = est();
    var order = (E && typeof E.orderedSits === 'function') ? E.orderedSits().map(function (x) { return x.id; }) : [];
    return list.map(function (id, i) { var p = order.indexOf(id); return { id: id, i: i, p: p < 0 ? 9999 : p }; })
      .sort(function (a, b) { return (a.p - b.p) || (a.i - b.i); })
      .map(function (x) { return x.id; });
  }

  /** データを読み込めた場面（フォールド判断の出題ができるもの） */
  function sits() { return sortSits(Object.keys(store).filter(function (k) { return !!st(k) && usableIds(k).length > 0; })); }

  /** 打つ席の出題ができる場面 */
  function ipSits() { return sortSits(Object.keys(store).filter(function (k) { return !betExcluded(k) && !!st(k) && boardIdsIp(k).length > 0; })); }

  /** データにあるボードの id（順は保存順）。数が合わず使えないものは含めない */
  function boardIds(sit) { return st(sit) ? usableIds(sit) : []; }

  function usableIds(sit) {
    var s = st(sit);
    if (!s) return [];
    if (!s.usable) {
      s.usable = Object.keys(s.boards).filter(function (b) { return !!decode(sit, b); });
    }
    return s.usable;
  }

  /** 打つ側の出題に使えるボード（decodeIp が通るもの） */
  function boardIdsIp(sit) {
    var s = st(sit);
    if (!s) return [];
    if (!s.usableIp) {
      s.usableIp = Object.keys(s.boards).filter(function (b) { return !!decodeIp(sit, b); });
    }
    return s.usableIp;
  }

  // ---------------------------------------------------------------- 展開

  /** 重み > 0 のハンドを HAND_GRID の行→列、expand の順に並べ、ボードと重なるものは飛ばす */
  function listCombos(w, b) {
    var E = est();
    var C = cards();
    var blocked = {};
    b.forEach(function (c) { blocked[c.r + c.s] = true; });
    var combos = [];
    var G = PD.range.HAND_GRID;
    for (var r = 0; r < G.length; r++) {
      for (var c = 0; c < G[r].length; c++) {
        var hand = G[r][c];
        if (!((w[hand] || 0) > 0)) continue;
        var list = E.expand(hand);
        for (var k = 0; k < list.length; k++) {
          var h = list[k];
          if (blocked[h[0].r + h[0].s] || blocked[h[1].r + h[1].s]) continue;
          combos.push({ hand: hand, cards: C.fmt(h), cat: E.classifyCombo(h, b), st: {} });
        }
      }
    }
    return combos;
  }

  function parseFlop(board) {
    var b;
    try { b = cards().parseBoard(board).cards; } catch (e) { return null; }
    return (b && b.length === 3) ? b : null;
  }

  /**
   * decode(sit, board) -> { board, info, combos:[{ hand, cards, cat, st:{ 33:'F', 75:'k' } }] } | null
   *   ボードが無い・コンボ数が n と合わない・状態の文字列の長さが合わない場合は null
   */
  function decode(sit, board) {
    var s = st(sit);
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(s.decoded, board)) return s.decoded[board];
    var out = build(sit, s, board);
    s.decoded[board] = out;
    return out;
  }

  function build(sit, s, board) {
    var info = s.boards[board];
    var E = est();
    var C = cards();
    if (!info || !E || !C || !PD.range || !PD.rangeData) return null;
    var b = parseFlop(board);
    if (!b) return null;
    var combos = listCombos(E.weightsFor(sit, PD.rangeData.bb_vs_btn_25), b);
    if (combos.length !== info.n || !Array.isArray(info.r)) return null;
    for (var i = 0; i < info.r.length; i++) {
      var ent = info.r[i];
      if (!ent || typeof ent.s !== 'string' || ent.s.length !== combos.length) return null;
      if (!/^[FfkK]+$/.test(ent.s)) return null;
      for (var j = 0; j < combos.length; j++) combos[j].st[ent.size] = ent.s.charAt(j);
      // a（C＝ほぼコール／R＝ほぼレイズ／-＝それ以外）は無くても、壊れていても無視する（古いデータ）
      if (typeof ent.a === 'string' && ent.a.length === combos.length && /^[CR-]+$/.test(ent.a)) {
        for (var m = 0; m < combos.length; m++) { (combos[m].act || (combos[m].act = {}))[ent.size] = ent.a.charAt(m); }
      }
    }
    return { board: board, info: info, combos: combos };
  }

  /**
   * decodeIp(sit, board) -> { board, info, combos:[{ hand, cards, cat, st:'B'|'b'|'c'|'C', ah:{ 33:'0' }, bl:{ 33:'+' } }] } | null
   *   打つ側（登録簿の ipSit）のコンボの並びで読む。ipn・ips の数が合わなければ null
   */
  function decodeIp(sit, board) {
    var s = st(sit);
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(s.decodedIp, board)) return s.decodedIp[board];
    var out = buildIp(sit, s, board);
    s.decodedIp[board] = out;
    return out;
  }

  function buildIp(sit, s, board) {
    var info = s.boards[board];
    var E = est();
    if (!info || !E || !cards() || !PD.range || !PD.rangeData) return null;
    if (typeof info.ipn !== 'number' || typeof info.ips !== 'string') return null;
    var b = parseFlop(board);
    if (!b) return null;
    var combos = listCombos(E.weightsFor(ipSit(sit), PD.rangeData.bb_vs_btn_25), b);
    if (combos.length !== info.ipn || info.ips.length !== combos.length || !/^[BbcC]+$/.test(info.ips)) return null;
    var j;
    for (j = 0; j < combos.length; j++) { combos[j].st = info.ips.charAt(j); combos[j].ah = {}; combos[j].bl = {}; }
    (Array.isArray(info.r) ? info.r : []).forEach(function (ent) {
      if (!ent) return;
      var okAh = typeof ent.ah === 'string' && ent.ah.length === combos.length && /^[0123?]+$/.test(ent.ah);
      var okBl = typeof ent.bl === 'string' && ent.bl.length === combos.length && /^[+\-=]+$/.test(ent.bl);
      for (var k = 0; k < combos.length; k++) {
        combos[k].ah[ent.size] = okAh ? ent.ah.charAt(k) : '?';
        combos[k].bl[ent.size] = okBl ? ent.bl.charAt(k) : '=';
      }
    });
    return { board: board, info: info, combos: combos };
  }

  function entryOf(decoded, size) {
    var r = decoded && decoded.info && decoded.info.r;
    if (!r) return null;
    for (var i = 0; i < r.length; i++) if (r[i].size === size) return r[i];
    return null;
  }

  /** 13×13（HAND_GRID の順）：フォールド寄りの度合いの平均で fold／keep／keep＋part（混ざる）／none */
  function cellView(decoded, size, heroHand) {
    var by = {};
    if (decoded) {
      decoded.combos.forEach(function (cb) {
        var a = by[cb.hand] || (by[cb.hand] = { n: 0, sum: 0 });
        a.n++;
        a.sum += DEG[cb.st[size]] || 0;
      });
    }
    var out = [];
    var G = PD.range.HAND_GRID;
    for (var r = 0; r < G.length; r++) {
      for (var c = 0; c < G[r].length; c++) {
        var hand = G[r][c];
        var a = by[hand];
        var kind = 'none';
        var part = false;
        if (a && a.n > 0) {
          var f = a.sum / a.n;
          if (f >= 0.75 - EPS) kind = 'fold';
          else if (f <= 0.25 + EPS) kind = 'keep';
          else { kind = 'keep'; part = true; }
        }
        out.push({ hand: hand, kind: kind, part: part, target: hand === heroHand });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- スートの入れ替え

  /** 4スートのランダムな並べ替え { s:'h', h:'d', ... }（全単射） */
  function suitMap(r) {
    var a = ['s', 'h', 'd', 'c'];
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd(r)() * (i + 1));
      if (j > i) j = i;
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    var m = {};
    ['s', 'h', 'd', 'c'].forEach(function (s, i2) { m[s] = a[i2]; });
    return m;
  }

  /** 'Ks7h2c' / 'AsKd' の各スート文字を入れ替える（カードは ランク＋スート の2文字ずつ） */
  function swapSuits(str, map) {
    var s = String(str || '');
    var out = '';
    for (var i = 0; i + 1 < s.length; i += 2) out += s.charAt(i) + (map[s.charAt(i + 1)] || s.charAt(i + 1));
    return out;
  }

  // ---------------------------------------------------------------- 出題

  function sizesOf(decoded) {
    return SIZES.filter(function (z) { return !!entryOf(decoded, z); });
  }

  function bandOf(pct) {
    return pct < 25 ? BANDS[0] : (pct < 50 ? BANDS[1] : (pct < 75 ? BANDS[2] : BANDS[3]));
  }

  function nearEdge(pct) {
    for (var i = 0; i < EDGES.length; i++) if (Math.abs(pct - EDGES[i]) < EDGE_MARGIN) return true;
    return false;
  }

  /** ボードと（あれば）自分のハンドにスートの入れ替えを掛けた表示用の文字列 */
  function displayOf(board, heroCards, r) {
    var map = suitMap(r);
    var d = { board: swapSuits(board, map), map: map };
    if (heroCards) d.hero = swapSuits(heroCards, map);
    return d;
  }

  function baseItem(type, sit, decoded, size, r) {
    var C = cards();
    return {
      type: type, sit: sit, board: decoded.board, bcls: C.classifyBoard(decoded.board).cls, size: size
    };
  }

  /** 配分の目標（フォールド45%／コール40%／レイズ15%）。そのボードに無い種類は、残りの種類で割り直す */
  var D_SHARE = { fold: 0.45, call: 0.40, raise: 0.15 };
  var D_ORDER = ['fold', 'call', 'raise'];

  /** コンボごとに a があるサイズか（a が無い古いデータは false） */
  function hasAct(decoded, size) {
    return decoded.combos.length > 0 && decoded.combos.every(function (cb) { return !!(cb.act && cb.act[size]); });
  }

  /** a があるボード：フォールド（F）／コール（K＋C）／レイズ（K＋R）がはっきりしたコンボだけから、3択で出す。K＋- は出さない */
  function drawD3(sit, decoded, size, r) {
    var combos = decoded.combos;
    var pools = { fold: [], call: [], raise: [] };
    combos.forEach(function (cb) {
      var c = cb.st[size];
      var a = cb.act[size];
      if (c === 'F') pools.fold.push(cb);
      else if (c === 'K' && a === 'C') pools.call.push(cb);
      else if (c === 'K' && a === 'R') pools.raise.push(cb);
    });
    var avail = D_ORDER.filter(function (k) { return pools[k].length > 0; });
    if (!avail.length) return null;
    var total = 0;
    avail.forEach(function (k) { total += D_SHARE[k]; });
    var x = rnd(r)() * total;
    var side = avail[avail.length - 1];
    for (var i = 0; i < avail.length; i++) {
      if (x < D_SHARE[avail[i]]) { side = avail[i]; break; }
      x -= D_SHARE[avail[i]];
    }
    var list = pools[side];
    if (side !== 'fold') {
      var pp = list.filter(function (cb) { return cb.cat === 'pairPlus'; });
      var np = list.filter(function (cb) { return cb.cat !== 'pairPlus'; });
      var usePair = rnd(r)() < PAIR_SHARE;
      var first = usePair ? pp : np;
      list = first.length ? first : (usePair ? np : pp);
    }
    var cb = pickOne(list, r);
    var item = baseItem('D', sit, decoded, size, r);
    item.hero = { cards: cb.cards, hand: cb.hand, cat: cb.cat };
    item.opts = ['fold', 'call', 'raise'];
    item.answer = side;
    item.cat = cb.cat;
    item.q = '相手が ' + size + '% ベット。このハンドは？';
    item.display = displayOf(decoded.board, cb.cards, r);
    return item;
  }

  function drawD(sit, decoded, size, r) {
    if (hasAct(decoded, size)) return drawD3(sit, decoded, size, r);
    var combos = decoded.combos;
    var wantFold = rnd(r)() < 0.5;
    function pool(code, pairOnly) {
      return combos.filter(function (cb) {
        if (cb.st[size] !== code) return false;
        if (pairOnly === true) return cb.cat === 'pairPlus';
        if (pairOnly === false) return cb.cat !== 'pairPlus';
        return true;
      });
    }
    function drawSide(fold) {
      if (fold) { var pf = pool('F'); return pf.length ? pickOne(pf, r) : null; }
      var pp = pool('K', true);
      var np = pool('K', false);
      var usePair = rnd(r)() < PAIR_SHARE;
      var first = usePair ? pp : np;
      var second = usePair ? np : pp;
      if (first.length) return pickOne(first, r);
      return second.length ? pickOne(second, r) : null;
    }
    var side = wantFold;
    var cb = drawSide(side);
    if (!cb) { side = !side; cb = drawSide(side); }
    if (!cb) return null;
    var item = baseItem('D', sit, decoded, size, r);
    item.hero = { cards: cb.cards, hand: cb.hand, cat: cb.cat };
    item.opts = ['fold', 'keep'];
    item.answer = side ? 'fold' : 'keep';
    item.cat = cb.cat;
    item.q = '相手が ' + size + '% ベット。このハンドは？';
    item.display = displayOf(decoded.board, cb.cards, r);
    return item;
  }

  function drawN(sit, decoded, size, r) {
    var ent = entryOf(decoded, size);
    var o = est().makeOptions(ent.fold, r);
    var item = baseItem('N', sit, decoded, size, r);
    item.opts = o.opts;
    item.answer = o.answer;
    item.value = ent.fold;
    item.cat = 'total';
    item.q = 'このボードで、' + metaVal(sit, 'defSeat') + ' は ' + size + '% ベットに全体の何%をフォールドする？';
    item.display = displayOf(decoded.board, null, r);
    return item;
  }

  /** P で聞いてよい区分：レンジ比が 8% 以上で、フォールド率が 25／50／75 から 4pt 以上離れている */
  function askableCats(ent) {
    var out = [];
    CAT_ORDER.forEach(function (c) {
      var v = ent.cats && ent.cats[c];
      if (!v || !(v[0] >= P_MIN_SHARE)) return;
      if (nearEdge(v[1])) return;
      out.push(c);
    });
    return out;
  }

  function drawP(sit, decoded, size, r) {
    var ent = entryOf(decoded, size);
    var ok = askableCats(ent);
    if (!ok.length) return null;
    var cat = pickOne(ok, r);
    var item = baseItem('P', sit, decoded, size, r);
    item.opts = BANDS.slice();
    item.answer = bandOf(ent.cats[cat][1]);
    item.value = ent.cats[cat][1];
    item.cat = cat;
    item.q = CAT_LABEL[cat] + 'のうち、フォールドするのは何割？';
    item.display = displayOf(decoded.board, null, r);
    return item;
  }

  /** 直前のボードを避けた候補（ボードが4枚以上あるときだけ） */
  function poolOf(ids, avoid) {
    if (avoid && ids.length >= 4) {
      var rest = ids.filter(function (b) { return b !== avoid; });
      if (rest.length) return rest;
    }
    return ids;
  }

  /**
   * 1問を作る。spec = { type:'D'|'N'|'P', sit, avoid?（直前のボード。ボードが4枚以上あれば避ける） }
   * 共通：{ type, sit, board, bcls, size, opts, answer, cat, q, display:{ board, hero?, map } }。D は hero:{ cards, hand, cat }
   * P で聞ける区分が引けなければ N にする。引けなければ null。
   */
  function makeItem(spec, rng) {
    var sit0 = spec && spec.sit;
    var r = rnd(rng);
    var list = sit0 === ALL ? sits() : (boardIds(sit0).length ? [sit0] : []);
    if (!list.length) return null;
    var type = (spec && (spec.type === 'N' || spec.type === 'P')) ? spec.type : 'D';
    var tries;
    for (tries = 0; tries < 30; tries++) {
      var sit = pickOne(list, r);
      var decoded = decode(sit, pickOne(poolOf(boardIds(sit), spec && spec.avoid), r));
      if (!decoded) continue;
      var sizes = sizesOf(decoded);
      if (!sizes.length) continue;
      var size = pickOne(sizes, r);
      var item = null;
      if (type === 'D') item = drawD(sit, decoded, size, r);
      else if (type === 'P') item = drawP(sit, decoded, size, r);
      else item = drawN(sit, decoded, size, r);
      if (item) return item;
      if (type === 'P' && tries >= 9) break;   // 聞ける区分が見つからない → N にする
    }
    if (type === 'P') return makeItem({ type: 'N', sit: sit0, avoid: spec.avoid }, r);
    return null;
  }

  /** buildSession({ sit, n, rng }) -> items。並びは D D N D D P D D N D（n が違えば繰り返す）。直前と同じボードは避ける */
  function buildSession(arg, n, rng) {
    var f = (arg && typeof arg === 'object') ? arg : { sit: arg };
    n = f.n || n || SESSION_N;
    var r = rnd(rng || f.rng);
    var sit = f.sit || 'bb_call_btn';
    var items = [];
    var prev = null;
    for (var i = 0; i < n; i++) {
      var type = PATTERN.charAt(i % PATTERN.length);
      var it = null;
      for (var t = 0; t < 4 && !it; t++) it = makeItem({ type: type, sit: sit, avoid: prev }, r);
      if (!it) continue;
      prev = it.board;
      items.push(it);
    }
    return items;
  }

  // ---------------------------------------------------------------- 答え合わせ用

  /** そのボード・サイズの区分ごとの表（弱い方から。レンジ比が 0 の区分は出さない）[{ cat, label, share, fold }] */
  function catRows(sit, board, size) {
    var dec = decode(sit, board);
    var ent = entryOf(dec, size);
    if (!ent || !ent.cats) return [];
    var rows = [];
    CAT_ORDER.forEach(function (c) {
      var v = ent.cats[c];
      if (v && v[0] > 0) rows.push({ cat: c, label: CAT_LABEL[c], share: v[0], fold: v[1] });
    });
    return rows;
  }

  /** そのボード・サイズの全体 { fold, call, raise }。無ければ null */
  function totals(sit, board, size) {
    var ent = entryOf(decode(sit, board), size);
    return ent ? { fold: ent.fold, call: ent.call, raise: ent.raise } : null;
  }


  // ---------------------------------------------------------------- 採点用の参照（スートの入れ替えを含む）

  var SUIT_LIST = ['s', 'h', 'd', 'c'];

  /** 4スートの全並べ替え 24 通り（先頭は恒等） */
  var PERMS = (function () {
    var out = [];
    function rec(rest, acc) {
      if (!rest.length) {
        var m = {};
        SUIT_LIST.forEach(function (s, i) { m[s] = acc[i]; });
        out.push(m);
        return;
      }
      rest.forEach(function (x, i) { rec(rest.slice(0, i).concat(rest.slice(i + 1)), acc.concat([x])); });
    }
    rec(SUIT_LIST, []);
    return out;
  })();

  /** 'Ks7h2c'／カード配列 → 'Ks7h2c' 形式の文字列。不正なら '' */
  function cardStr(x) {
    var C = cards();
    if (typeof x === 'string') return x.replace(/\s+/g, '').replace(/10/g, 'T');
    if (Array.isArray(x) && C) { try { return C.fmt(x); } catch (e) { return ''; } }
    return '';
  }

  /** カードの順番に依らない鍵（'2c7hKs' のように、2文字ずつ並べ替えて連結） */
  function canonKey(str) {
    var a = [];
    for (var i = 0; i + 1 < str.length; i += 2) a.push(str.charAt(i).toUpperCase() + str.charAt(i + 1).toLowerCase());
    return a.sort().join('');
  }

  function canonIndex(s) {
    if (!s.canon) {
      s.canon = {};
      Object.keys(s.boards).forEach(function (b) {
        var k = canonKey(b);
        if (!Object.prototype.hasOwnProperty.call(s.canon, k)) s.canon[k] = b;
      });
    }
    return s.canon;
  }

  /**
   * lookup(sit, board, size) -> { sit, board, size, decoded, entry, perm } | null
   *   読み込み済みのボードから、完全一致 → スートの入れ替え（24通り）の順に探す。カードの順番は問わない。
   *   board は解のボードの id。perm は「渡されたボードのスート → 解のボードのスート」。size が解に無ければ null
   */
  function lookup(sit, board, size) {
    var s = st(sit);
    var str = cardStr(board);
    if (!s || str.length !== 6) return null;
    var idx = canonIndex(s);
    var z = Number(size);
    for (var i = 0; i < PERMS.length; i++) {
      var id = idx[canonKey(swapSuits(str, PERMS[i]))];
      if (id === undefined) continue;
      var dec = decode(sit, id);
      var ent = dec ? entryOf(dec, z) : null;
      if (ent) return { sit: sit, board: id, size: z, decoded: dec, entry: ent, perm: PERMS[i] };
    }
    return null;
  }

  /** hero のコンボ（解のボード側の { hand, cards, cat, st }）。レンジに無い・ボードと重なる・不正なら null */
  function heroCombo(found, heroCards) {
    var str = cardStr(heroCards);
    if (!found || !found.decoded || str.length !== 4) return null;
    var a = canonKey(swapSuits(str, found.perm));
    for (var i = 0; i < found.decoded.combos.length; i++) {
      if (canonKey(found.decoded.combos[i].cards) === a) return found.decoded.combos[i];
    }
    return null;
  }

  /** hero のコンボの状態 'F'|'f'|'k'|'K'。レンジに無い・ボードと重なる・不正なら null */
  function heroState(found, heroCards) {
    var cb = heroCombo(found, heroCards);
    return cb ? (cb.st[found.size] || null) : null;
  }

  /** 'A5o'／'QJs'／'55' の種類の解のコンボ { n, folds }（folds は F か f の数）。1つも無ければ null */
  function handFold(found, handName) {
    if (!found || !found.decoded) return null;
    var n = 0;
    var folds = 0;
    found.decoded.combos.forEach(function (cb) {
      if (cb.hand !== handName) return;
      n++;
      var c = cb.st[found.size];
      if (c === 'F' || c === 'f') folds++;
    });
    return n ? { n: n, folds: folds } : null;
  }

  /** { fold, call, raise, cats:[{ cat, label, share, fold }] }（totals／catRows と同じ値） */
  function foldInfo(found) {
    if (!found) return null;
    var t = totals(found.sit, found.board, found.size);
    if (!t) return null;
    return { fold: t.fold, call: t.call, raise: t.raise, cats: catRows(found.sit, found.board, found.size) };
  }

  // ---------------------------------------------------------------- 打つ側（ベット判断）

  /** 13×13（HAND_GRID の順）：ベット寄りの度合いの平均で bet／check／check＋part（混ざる）／none */
  function ipCellView(decoded, heroHand) {
    var by = {};
    if (decoded) {
      decoded.combos.forEach(function (cb) {
        var a = by[cb.hand] || (by[cb.hand] = { n: 0, sum: 0 });
        a.n++;
        a.sum += IP_DEG[cb.st] || 0;
      });
    }
    var out = [];
    var G = PD.range.HAND_GRID;
    for (var r = 0; r < G.length; r++) {
      for (var c = 0; c < G[r].length; c++) {
        var hand = G[r][c];
        var a = by[hand];
        var kind = 'none';
        var part = false;
        if (a && a.n > 0) {
          var f = a.sum / a.n;
          if (f >= 0.75 - EPS) kind = 'bet';
          else if (f <= 0.25 + EPS) kind = 'check';
          else { kind = 'check'; part = true; }
        }
        out.push({ hand: hand, kind: kind, part: part, target: hand === heroHand });
      }
    }
    return out;
  }

  function baseIpItem(type, sit, decoded, size, r) {
    return {
      type: type, sit: sit, ipSit: ipSit(sit), board: decoded.board, bcls: cards().classifyBoard(decoded.board).cls, size: size
    };
  }

  function drawJ(sit, decoded, r) {
    var combos = decoded.combos;
    function pool(code) { return combos.filter(function (cb) { return cb.st === code; }); }
    var wantBet = rnd(r)() < 0.5;
    var list = pool(wantBet ? 'B' : 'C');
    if (!list.length) { wantBet = !wantBet; list = pool(wantBet ? 'B' : 'C'); }
    if (!list.length) return null;
    var cb = pickOne(list, r);
    var item = baseIpItem('J', sit, decoded, null, r);
    item.hero = { cards: cb.cards, hand: cb.hand, cat: cb.cat, bl: cb.bl[IP_SIZE] || '=' };
    item.opts = ['bet', 'check'];
    item.answer = wantBet ? 'bet' : 'check';
    item.cat = cb.cat;
    item.q = metaVal(sit, 'mode') === 'oopbet' ? 'フロップ、最初の番。このハンドは？' : metaVal(sit, 'defSeat') + ' がチェック。このハンドは？';
    item.display = displayOf(decoded.board, cb.cards, r);
    return item;
  }

  function drawQ(sit, decoded, r) {
    var ip = decoded.info.ip;
    if (!Array.isArray(ip) || typeof ip[0] !== 'number') return null;
    var o = est().makeOptions(ip[0], r);
    var item = baseIpItem('Q', sit, decoded, null, r);
    item.opts = o.opts;
    item.answer = o.answer;
    item.value = ip[0];
    item.cat = 'total';
    item.q = 'このボードで、' + metaVal(sit, 'betSeat') + ' は全体の何%をチェックする？';
    item.display = displayOf(decoded.board, null, r);
    return item;
  }

  /** R で聞いてよい区分：レンジ比が 8% 以上で、ベット率が 25／50／75 から 4pt 以上離れている */
  function askableIpCats(info) {
    var out = [];
    CAT_ORDER.forEach(function (c) {
      var v = info.ipc && info.ipc[c];
      if (!v || !(v[0] >= P_MIN_SHARE) || typeof v[1] !== 'number') return;
      if (nearEdge(v[1])) return;
      out.push(c);
    });
    return out;
  }

  function drawR(sit, decoded, r) {
    var ok = askableIpCats(decoded.info);
    if (!ok.length) return null;
    var cat = pickOne(ok, r);
    var v = decoded.info.ipc[cat][1];
    var item = baseIpItem('R', sit, decoded, null, r);
    item.opts = BANDS.slice();
    item.answer = bandOf(v);
    item.value = v;
    item.cat = cat;
    item.q = CAT_LABEL[cat] + 'のうち、ベットするのは何割？';
    item.display = displayOf(decoded.board, null, r);
    return item;
  }

  function drawH(sit, decoded, r) {
    var ent = entryOf(decoded, IP_SIZE);
    if (!ent) return null;
    var pool = decoded.combos.filter(function (cb) { var a = cb.ah[IP_SIZE]; return !!a && a !== '?' && '0123'.indexOf(a) >= 0; });
    var pp = pool.filter(function (cb) { return cb.cat === 'pairPlus'; });
    var np = pool.filter(function (cb) { return cb.cat !== 'pairPlus'; });
    var usePair = rnd(r)() < IP_PAIR_SHARE;
    var first = usePair ? pp : np;
    var second = usePair ? np : pp;
    var list = first.length ? first : second;
    if (!list.length) return null;
    var cb = pickOne(list, r);
    var item = baseIpItem('H', sit, decoded, IP_SIZE, r);
    item.hero = { cards: cb.cards, hand: cb.hand, cat: cb.cat, bl: cb.bl[IP_SIZE] || '=' };
    item.opts = BANDS.slice();
    item.answer = BANDS[Number(cb.ah[IP_SIZE])];
    item.value = ent.fold;
    item.cat = cb.cat;
    item.q = 'このハンドで ' + IP_SIZE + '% を打つ。相手がフォールドするハンドのうち、いま自分に勝っているのは何割？';
    item.display = displayOf(decoded.board, cb.cards, r);
    return item;
  }

  /**
   * 打つ側の1問。spec = { type:'J'|'Q'|'R'|'H', sit, avoid? }
   * 共通：{ type, sit, ipSit, board, bcls, size, opts, answer, cat, q, display }。J・H は hero:{ cards, hand, cat, bl }。
   * R で聞ける区分が引けなければ Q。引けなければ null。
   */
  function makeIpItem(spec, rng) {
    var sit0 = spec && spec.sit;
    var r = rnd(rng);
    var list = sit0 === ALL ? ipSits() : (!betExcluded(sit0) && boardIdsIp(sit0).length ? [sit0] : []);
    if (!list.length) return null;
    var type = (spec && (spec.type === 'Q' || spec.type === 'R' || spec.type === 'H')) ? spec.type : 'J';
    for (var tries = 0; tries < 30; tries++) {
      var sit = pickOne(list, r);
      var decoded = decodeIp(sit, pickOne(poolOf(boardIdsIp(sit), spec && spec.avoid), r));
      if (!decoded) continue;
      var item = null;
      if (type === 'J') item = drawJ(sit, decoded, r);
      else if (type === 'R') item = drawR(sit, decoded, r);
      else if (type === 'H') item = drawH(sit, decoded, r);
      else item = drawQ(sit, decoded, r);
      if (item) return item;
      if (type === 'R' && tries >= 9) break;
    }
    if (type === 'R') return makeIpItem({ type: 'Q', sit: sit0, avoid: spec.avoid }, r);
    return null;
  }

  /** buildIpSession({ sit, n, rng }) -> items。並びは J J H J J H J J H J（Q・R は出さない。割合は Wizard とずれるため）。直前と同じボードは避ける */
  function buildIpSession(arg, n, rng) {
    var f = (arg && typeof arg === 'object') ? arg : { sit: arg };
    n = f.n || n || SESSION_N;
    var r = rnd(rng || f.rng);
    var sit = f.sit || 'bb_call_btn';
    var items = [];
    var prev = null;
    for (var i = 0; i < n; i++) {
      var type = IP_PATTERN.charAt(i % IP_PATTERN.length);
      var it = null;
      for (var t = 0; t < 4 && !it; t++) it = makeIpItem({ type: type, sit: sit, avoid: prev }, r);
      if (!it) continue;
      prev = it.board;
      items.push(it);
    }
    return items;
  }

  /** そのボードの区分ごとの表（打つ側。弱い方から。レンジ比が 0 の区分は出さない）[{ cat, label, share, bet }] */
  function ipCatRows(sit, board) {
    var dec = decodeIp(sit, board);
    var ipc = dec && dec.info.ipc;
    if (!ipc) return [];
    var rows = [];
    CAT_ORDER.forEach(function (c) {
      var v = ipc[c];
      if (v && v[0] > 0) rows.push({ cat: c, label: CAT_LABEL[c], share: v[0], bet: v[1] });
    });
    return rows;
  }

  /** そのボードの打つ側の全体 { check, bet33, bet75 }。無ければ null */
  function ipTotals(sit, board) {
    var dec = decodeIp(sit, board);
    var ip = dec && dec.info.ip;
    return Array.isArray(ip) ? { check: ip[0], bet33: ip[1], bet75: ip[2] } : null;
  }

  /** そのボード・サイズで相手が全体の何%をフォールドするか。無ければ null */
  function ipFold(sit, board, size) {
    var ent = entryOf(decodeIp(sit, board), size);
    return ent ? ent.fold : null;
  }

  // ---------------------------------------------------------------- 集計

  function isIpType(t) { return t === 'J' || t === 'Q' || t === 'R' || t === 'H'; }

  function isSolvedType(t) { return t === 'D' || t === 'N' || t === 'P'; }

  /** 記録（pd_est_v1）のうち、フォールド判断（種類 D／N／P）だけの合計 { n, ok, pct }。n<3 は pct=null */
  function summary(rec) {
    var st = (rec && rec.stats) || {};
    var n = 0;
    var ok = 0;
    Object.keys(st).forEach(function (k) {
      if (!isSolvedType(k.split('|')[1])) return;
      var s = st[k] || {};
      n += (typeof s.n === 'number' && s.n > 0) ? s.n : 0;
      ok += (typeof s.ok === 'number' && s.ok > 0) ? s.ok : 0;
    });
    return { n: n, ok: ok, pct: n >= 3 ? Math.round(ok * 100 / n) : null };
  }

  /** 記録（pd_est_v1）のうち、ベット判断（種類 J／Q／R／H）だけの合計 { n, ok, pct }。n<3 は pct=null */
  function ipSummary(rec) {
    var st = (rec && rec.stats) || {};
    var n = 0;
    var ok = 0;
    Object.keys(st).forEach(function (k) {
      if (!isIpType(k.split('|')[1])) return;
      var s = st[k] || {};
      n += (typeof s.n === 'number' && s.n > 0) ? s.n : 0;
      ok += (typeof s.ok === 'number' && s.ok > 0) ? s.ok : 0;
    });
    return { n: n, ok: ok, pct: n >= 3 ? Math.round(ok * 100 / n) : null };
  }

  /** results: [{ ok, unknown }]（items と同じ並び）。判断（D）と量（N＋P）の内訳。ベット判断は 判断（J）・量（Q＋R）・降ろせるハンド（H） */
  function summarize(items, results) {
    if (items && items.length && isIpType(items[0].type)) return summarizeIp(items, results);
    var by = { D: { label: TYPE_LABEL.D, n: 0, ok: 0 }, N: { label: TYPE_LABEL.N, n: 0, ok: 0 } };
    var ok = 0;
    var unknown = 0;
    var answered = 0;
    for (var i = 0; i < items.length; i++) {
      var res = results && results[i];
      if (!res) continue;
      answered++;
      var g = items[i].type === 'D' ? by.D : by.N;
      g.n++;
      if (res.ok) { g.ok++; ok++; }
      if (res.unknown) unknown++;
    }
    var rows = [by.D, by.N].filter(function (g) { return g.n > 0; });
    return { total: items.length, answered: answered, ok: ok, unknown: unknown, byType: rows };
  }

  function summarizeIp(items, results) {
    var by = { J: { label: TYPE_LABEL.J, n: 0, ok: 0 }, Q: { label: TYPE_LABEL.Q, n: 0, ok: 0 }, H: { label: TYPE_LABEL.H, n: 0, ok: 0 } };
    var ok = 0;
    var unknown = 0;
    var answered = 0;
    for (var i = 0; i < items.length; i++) {
      var res = results && results[i];
      if (!res) continue;
      answered++;
      var t = items[i].type;
      var g = t === 'J' ? by.J : (t === 'H' ? by.H : by.Q);
      g.n++;
      if (res.ok) { g.ok++; ok++; }
      if (res.unknown) unknown++;
    }
    var rows = [by.J, by.Q, by.H].filter(function (g) { return g.n > 0; });
    return { total: items.length, answered: answered, ok: ok, unknown: unknown, byType: rows };
  }

  return {
    SESSION_N: SESSION_N,
    SIZES: SIZES,
    BANDS: BANDS,
    BAND_LABEL: BAND_LABEL,
    CAT_ORDER: CAT_ORDER,
    CAT_LABEL: CAT_LABEL,
    setFetch: setFetch,
    load: load,
    loadAll: loadAll,
    loadEnc: loadEnc,
    unloadEnc: unloadEnc,
    meta: meta,
    sits: sits,
    ipSits: ipSits,
    BET_EXCLUDED_SITS: BET_EXCLUDED_SITS,
    loadMore: loadMore,
    setData: setData,
    has: has,
    boardIds: boardIds,
    count: count,
    loadedCount: loadedCount,
    ipSit: ipSit,
    boardIdsIp: boardIdsIp,
    note: note,
    decode: decode,
    cellView: cellView,
    decodeIp: decodeIp,
    ipCellView: ipCellView,
    makeIpItem: makeIpItem,
    buildIpSession: buildIpSession,
    ipCatRows: ipCatRows,
    ipTotals: ipTotals,
    ipFold: ipFold,
    ipSummary: ipSummary,
    suitMap: suitMap,
    swapSuits: swapSuits,
    makeItem: makeItem,
    buildSession: buildSession,
    catRows: catRows,
    totals: totals,
    lookup: lookup,
    heroCombo: heroCombo,
    heroState: heroState,
    handFold: handFold,
    foldInfo: foldInfo,
    summary: summary,
    summarize: summarize
  };
})();

if (typeof module !== 'undefined') module.exports = PD.solved;
