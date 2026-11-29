// premise-drill: PD.est。「見積もり」練習の中身（純粋ロジック＋記録の保存）。DOM は触らない。
//   breakdown(sitId, board)  : ボード上の自レンジを5区分に分けた割合（合計100）。レンジ表からコンボを数えて出す
//   buildSession(sel, n, rng): n 問の出題を作る（A＝内訳当て／B＝線当て）。rng は [0,1) を返す関数で差し替え可
//     第1引数にオブジェクト { sit, cat, bcls, n, rec?, rng? } も渡せる（区分・ボードの種類で絞る）。buildSessionInfo は { items, note } を返す
//   mapData / worstCell / catSummary : 記録（pd_est_v1）から「見積もりの地図」（区分6×ボードの種類6）を作る
//   recordAnswer / loadRec / saveRec : localStorage 'pd_est_v1'（シチュエーション｜種類｜区分｜ボードの種類 ごとの回数）
// 区分の定義：pairPlus（ポケット／ボードと同ランク／ストレート・フラッシュ完成）→ draw（ペア以上でないものだけ。
//   フラッシュドロー or ストレートドロー）→ aHigh → kHigh → rest。ボードと被るコンボは除く。
// 数字はすべてアプリ内の計算。ソルバーの頻度・記事名・著者名は書かない。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

if (typeof require === 'function') {
  if (!PD.cards) { try { require('./cards'); } catch (e) { /* 無ければ breakdown は使えない */ } }
  if (!PD.rangeData) { try { require('./range-data'); } catch (e) { /* 無ければ btn_open は使えない */ } }
  if (!PD.range) { try { require('./range'); } catch (e) { /* 無ければ BB 側は使えない */ } }
  if (!PD.memo) { try { require('./memo'); } catch (e) { /* ALPHA_MEMO が既定値になる */ } }
  if (!PD.gen) { try { require('./generator'); } catch (e) { /* 無ければボードは randomBoard で引く */ } }
}

PD.est = (function () {
  'use strict';

  var KEY = 'pd_est_v1';
  var SESSION_N = 10;
  var SUIT_CHARS = 'shdc';
  var CATS = ['pairPlus', 'draw', 'aHigh', 'kHigh', 'rest'];
  /** 弱い順（帯の左→右。線当てで足していく順）。目安であって実際の強さ順ではない */
  var BAND_ORDER = ['rest', 'kHigh', 'aHigh', 'draw', 'pairPlus'];
  var CAT_LABEL = { pairPlus: 'ペア以上', draw: 'ドロー', aHigh: 'Aハイ', kHigh: 'Kハイ', rest: '残り' };
  /** 内訳当てで聞く区分。air は aHigh＋kHigh＋rest（ペアもドローも無いハンド） */
  var ASK_LABEL = { pairPlus: 'ペア以上', draw: 'ドロー', air: 'ペアもドローも無いハンド', aHigh: 'Aハイ', kHigh: 'Kハイ' };
  var ASK_KEYS = ['pairPlus', 'draw', 'air', 'aHigh', 'kHigh'];
  /** 登録簿 PD.rangeData.situations と同じ配列（足すだけで増える）。無ければ空 */
  var SITUATIONS = (PD.rangeData && PD.rangeData.situations) || [];
  var RANDOM_SEL = 'random';
  var BOARD_CLASSES = ['dry_high', 'bw_sd', 'mid', 'low', 'paired', 'mono'];
  var SIZES = [33, 50, 75];
  var ALPHA_FALLBACK = { 33: 30, 50: 40, 75: 50 };
  var AMBIGUOUS_PT = 3;
  /** 地図の行（記録のキー）。air＝降りる原資、line＝線当て（種類 B の回答） */
  var MAP_CATS = ['pairPlus', 'draw', 'air', 'aHigh', 'kHigh', 'line'];
  var MAP_LABEL = { pairPlus: 'ペア以上', draw: 'ドロー', air: '降りる原資', aHigh: 'Aハイ', kHigh: 'Kハイ', line: '線当て' };
  /** 地図の列の短い表記（375px に収める）と正式名 */
  var BCLS_SHORT = { dry_high: 'ドライ', bw_sd: 'BW', mid: 'ミドル', low: 'ロー', paired: 'ペア', mono: 'モノ' };
  var BCLS_LABEL = { dry_high: 'ドライ・ハイ', bw_sd: 'ブロードウェイSD', mid: 'ミドル', low: 'ロー', paired: 'ペア', mono: 'モノトーン' };
  /** 地図のマスは、回答がこの件数以上で初めて正答率を出す */
  var MAP_MIN_N = 3;

  function cardsLib() { return PD.cards; }

  function sitById(id) {
    for (var i = 0; i < SITUATIONS.length; i++) if (SITUATIONS[i].id === id) return SITUATIONS[i];
    return null;
  }

  var GROUP_RANK = { defend: 0, attack: 1 };
  var POS_RANK = { utg: 0, hj: 1, co: 2, btn: 3, sb: 4 };

  /** 登録簿の並べ替え（コピー）：受ける側→攻める側（group 順）、同じグループでは BB 側の場面→オープン側、その中で UTG→HJ→CO→BTN→SB。同順位は登録順 */
  function orderedSits() {
    var list = SITUATIONS.map(function (s, i) {
      var pos = 9;
      String(s.id).split('_').forEach(function (t) { if (POS_RANK[t] !== undefined) pos = POS_RANK[t]; });
      var g = GROUP_RANK[s.group];
      return { s: s, i: i, g: g === undefined ? 5 : g, fam: String(s.id).indexOf('bb_') === 0 ? 0 : 1, pos: pos };
    });
    list.sort(function (a, b) { return (a.g - b.g) || (a.fam - b.fam) || (a.pos - b.pos) || (a.i - b.i); });
    return list.map(function (x) { return x.s; });
  }

  function alphaOf(size) {
    var t = PD.memo && PD.memo.ALPHA_MEMO;
    return (t && typeof t[size] === 'number') ? t[size] : ALPHA_FALLBACK[size];
  }

  // ---------------------------------------------------------------- 重み表（手の名前 → 重み）

  /** 登録簿の source を読んで 手の名前 → 重み。cells は状態→重み、grid は文字→重み。bb_vs_btn_25 だけ設定画面のレンジ表を優先（range で差し替え可） */
  function weightsFor(sitId, range) {
    var w = {};
    var i;
    var sit = sitById(sitId);
    var src = sit && sit.source;
    if (!src || !src.weights) return w;
    var hands = PD.range.HANDS;
    if (src.kind === 'grid') {
      var d = PD.rangeData && PD.rangeData[src.key];
      var grid = d && d.grid;
      var G = PD.range.HAND_GRID;
      if (typeof grid !== 'string' || grid.length !== 169) return w;
      for (i = 0; i < 169; i++) {
        var v = src.weights[grid.charAt(i)];
        w[G[Math.floor(i / 13)][i % 13]] = typeof v === 'number' ? v : 0;
      }
      return w;
    }
    var cells;
    if (src.key === 'bb_vs_btn_25') {
      var rg = range || PD.range.load();
      cells = (rg && rg.cells) || {};
    } else {
      var dd = PD.rangeData && PD.rangeData[src.key];
      cells = (dd && dd.cells) || {};
    }
    for (i = 0; i < hands.length; i++) {
      var x = src.weights[cells[hands[i]] || 'fold'];
      w[hands[i]] = typeof x === 'number' ? x : 0;
    }
    return w;
  }

  // ---------------------------------------------------------------- 手の展開とストレート判定

  var expandCache = {};

  /** 'AKs' / 'AKo' / 'AA' → 具体カードの組。結果は共有（変更しない） */
  function expand(name) {
    if (expandCache[name]) return expandCache[name];
    var C = cardsLib();
    var hi = C.rankValue(name.charAt(0));
    var lo = C.rankValue(name.charAt(1));
    var kind = name.length === 2 ? 'pair' : name.charAt(2);
    var out = [];
    var a, b;
    for (a = 0; a < 4; a++) {
      if (kind === 's') out.push([{ r: hi, s: SUIT_CHARS.charAt(a) }, { r: lo, s: SUIT_CHARS.charAt(a) }]);
      else {
        for (b = (kind === 'pair' ? a + 1 : 0); b < 4; b++) {
          if (kind === 'o' && a === b) continue;
          out.push([{ r: hi, s: SUIT_CHARS.charAt(a) }, { r: lo, s: SUIT_CHARS.charAt(b) }]);
        }
      }
    }
    expandCache[name] = out;
    return out;
  }

  /** ランク配列 → ビットマスク（A は 14 とビット1の両方） */
  function maskOf(ranks) {
    var m = 0;
    for (var i = 0; i < ranks.length; i++) {
      m |= (1 << ranks[i]);
      if (ranks[i] === 14) m |= 2;
    }
    return m;
  }

  function hasStraight(mask) {
    for (var lo = 1; lo <= 10; lo++) {
      var run = 0x1F << lo;
      if ((mask & run) === run) return true;
    }
    return false;
  }

  /** あと1枚で完成するランクが1つでもあるか（完成済みは呼ばない） */
  function hasStraightOut(mask) {
    for (var r = 14; r >= 2; r--) {
      if (mask & (1 << r)) continue;
      if (hasStraight(mask | (1 << r) | (r === 14 ? 2 : 0))) return true;
    }
    return false;
  }

  /** ホール2枚＋ボード3枚 → 'pairPlus'|'draw'|'aHigh'|'kHigh'|'rest' */
  function classifyCombo(h, b) {
    var pocket = h[0].r === h[1].r;
    var pair = false;
    var i;
    for (i = 0; i < 3; i++) if (b[i].r === h[0].r || b[i].r === h[1].r) pair = true;
    var all = [h[0], h[1], b[0], b[1], b[2]];
    var mask = maskOf(all.map(function (c) { return c.r; }));
    var made = hasStraight(mask);
    var cnt = {};
    var flush = false;
    var fd = false;
    for (i = 0; i < 5; i++) cnt[all[i].s] = (cnt[all[i].s] || 0) + 1;
    for (i = 0; i < 4; i++) {
      var s = SUIT_CHARS.charAt(i);
      if (cnt[s] >= 5) flush = true;
      else if (cnt[s] === 4 && (h[0].s === s || h[1].s === s)) fd = true;
    }
    if (pocket || pair || made || flush) return 'pairPlus';
    if (fd || hasStraightOut(mask)) return 'draw';
    if (h[0].r === 14 || h[1].r === 14) return 'aHigh';
    if (h[0].r === 13 || h[1].r === 13) return 'kHigh';
    return 'rest';
  }

  /**
   * breakdown(sitId, board, opts?) -> { pairPlus, draw, aHigh, kHigh, rest, total }（% で合計100。total は重み付きコンボ数）
   *   board は 'Ks7d2c' か Card[]。opts.range でレンジ表を差し替え。ボードと重なるコンボは除く。
   */
  function breakdown(sitId, board, opts) {
    var C = cardsLib();
    var b = Array.isArray(board) ? board : C.parseBoard(board).cards;
    var w = weightsFor(sitId, opts && opts.range);
    var blocked = {};
    b.forEach(function (c) { blocked[c.r + c.s] = true; });
    var sum = { pairPlus: 0, draw: 0, aHigh: 0, kHigh: 0, rest: 0 };
    var total = 0;
    var hands = PD.range.HANDS;
    for (var i = 0; i < hands.length; i++) {
      var wt = w[hands[i]] || 0;
      if (wt <= 0) continue;
      var list = expand(hands[i]);
      for (var k = 0; k < list.length; k++) {
        var h = list[k];
        if (blocked[h[0].r + h[0].s] || blocked[h[1].r + h[1].s]) continue;
        sum[classifyCombo(h, b)] += wt;
        total += wt;
      }
    }
    var out = { total: total };
    CATS.forEach(function (c) { out[c] = total > 0 ? sum[c] * 100 / total : 0; });
    return out;
  }

  /** 全シチュエーション共通：重み付きコンボ数（ボード無し）。btn_open は 592 になる */
  function weightedCombos(sitId, range) {
    var w = weightsFor(sitId, range);
    var t = 0;
    PD.range.HANDS.forEach(function (h) { t += (w[h] || 0) * expand(h).length; });
    return t;
  }

  // ---------------------------------------------------------------- 小道具

  function rnd(r) { return typeof r === 'function' ? r : Math.random; }

  function pickOne(arr, r) {
    var i = Math.floor(rnd(r)() * arr.length);
    if (i >= arr.length) i = arr.length - 1;
    return arr[i];
  }

  function shuffle(arr, r) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd(r)() * (i + 1));
      if (j > i) j = i;
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** 合計が100ちょうどになる整数に丸める（最大剰余法） */
  function roundTo100(bd) {
    var fl = {};
    var rem = [];
    var s = 0;
    CATS.forEach(function (c) { fl[c] = Math.floor(bd[c] + 1e-9); s += fl[c]; rem.push({ c: c, f: bd[c] - fl[c] }); });
    rem.sort(function (a, b) { return b.f - a.f; });
    for (var i = 0; s < 100 && i < rem.length; i++, s++) fl[rem[i].c]++;
    return fl;
  }

  // ---------------------------------------------------------------- 問題

  function askValue(bd, key) {
    return key === 'air' ? bd.aHigh + bd.kHigh + bd.rest : bd[key];
  }

  function boardHasRank(board, ch) {
    var s = String(board);
    for (var i = 0; i < s.length; i += 2) if (s.charAt(i) === ch) return true;
    return false;
  }

  /** この区分をこのボードで聞いてよいか（答えが自明になるものを外す） */
  function askAllowed(key, board) {
    if (key === 'aHigh') return !boardHasRank(board, 'A');
    if (key === 'kHigh') return !boardHasRank(board, 'K');
    if (key === 'draw') {
      var c = cardsLib().classifyBoard(board);
      var d = cardsLib().drawRanks(board);
      if (c.suit === 'rainbow' && !d.gut.length && !d.oesd.length) return false;
    }
    return true;
  }

  /** 正解 v（小数）→ 5刻みに丸めた c を含む10刻み4択。c の位置は乱数。0〜100 に収める */
  function makeOptions(v, rng) {
    var c = Math.round(v / 5) * 5;
    if (c < 0) c = 0;
    if (c > 100) c = 100;
    var p = Math.floor(rnd(rng)() * 4);
    if (p > 3) p = 3;
    var start = c - p * 10;
    while (start < 0) start += 10;
    while (start > 70) start -= 10;
    return { answer: c, opts: [start, start + 10, start + 20, start + 30] };
  }

  /** 弱い順の累積で、線（alpha）が落ちる区分と、各境目の累積値 */
  function lineCat(bd, alpha) {
    var cum = 0;
    var bounds = [];
    var ans = null;
    for (var i = 0; i < BAND_ORDER.length; i++) {
      var c = BAND_ORDER[i];
      var before = cum;
      cum += bd[c];
      bounds.push(cum);
      if (ans === null && bd[c] > 0 && before < alpha && alpha <= cum + 1e-9) ans = c;
    }
    var ambiguous = false;
    for (var k = 0; k < 4; k++) if (Math.abs(bounds[k] - alpha) < AMBIGUOUS_PT) ambiguous = true;
    return { cat: ans, bounds: bounds, ambiguous: ambiguous };
  }

  function drawBoard(cls, rng) {
    var C = cardsLib();
    var arr;
    if (PD.gen && typeof PD.gen.sampleBoard === 'function') arr = PD.gen.sampleBoard(cls, rnd(rng));
    else arr = C.randomBoard(rnd(rng));
    return C.fmt(arr);
  }

  /**
   * 1問を作る。spec = { sitId, type:'A'|'B', cls, askCounts?, cat?（A で聞く区分を固定）, weights?（区分 → 重み。あれば重みで選ぶ） }
   * A: { type, sit, board, bcls, cat(聞く区分), q, opts, answer, value, shown, bd(整数の内訳) }
   * B: { type, sit, board, bcls, cat:'line', size, alpha, q, opts(区分id5つ)、zero(押せない区分)、answer(区分id), bd, bounds }
   */
  function makeItem(spec, rng) {
    var C = cardsLib();
    var sit = sitById(spec.sitId);
    var counts = spec.askCounts || {};
    var tries, board, bd, bcls;
    for (tries = 0; tries < 60; tries++) {
      board = drawBoard(spec.cls, rng);
      bcls = C.classifyBoard(board).cls;
      bd = breakdown(sit.id, board);
      if (spec.type === 'B') {
        var L = lineCat(bd, alphaOf(spec.size));
        if (L.ambiguous || !L.cat) continue;
        return {
          type: 'B', sit: sit.id, board: board, bcls: bcls, cat: 'line',
          size: spec.size, alpha: alphaOf(spec.size),
          q: spec.size + '% ベット。' + alphaOf(spec.size) + '% 降りるなら、線はどの区分に入りますか？',
          opts: BAND_ORDER.slice(),
          zero: BAND_ORDER.filter(function (c) { return bd[c] < 0.5; }),
          answer: L.cat, bd: roundTo100(bd), raw: bd, bounds: L.bounds
        };
      }
      var allowed = ASK_KEYS.filter(function (k) { return askAllowed(k, board); });
      if (spec.cat) allowed = allowed.filter(function (k) { return k === spec.cat; });
      if (!allowed.length) continue;
      var key;
      if (spec.weights) key = weightedPick(allowed, spec.weights, rng);
      else {
        var min = Math.min.apply(null, allowed.map(function (k) { return counts[k] || 0; }));
        key = pickOne(allowed.filter(function (k) { return (counts[k] || 0) === min; }), rng);
      }
      var v = askValue(bd, key);
      var o = makeOptions(v, rng);
      var rd = roundTo100(bd);
      return {
        type: 'A', sit: sit.id, board: board, bcls: bcls, cat: key,
        q: askText(key, sit.role),
        opts: o.opts, answer: o.answer, value: v,
        shown: key === 'air' ? rd.aHigh + rd.kHigh + rd.rest : rd[key],
        bd: rd, raw: bd
      };
    }
    return null;
  }

  function askText(key, role) {
    if (key === 'pairPlus') return 'ペア以上は自レンジの何%？';
    if (key === 'draw') return 'ドロー（ペアなし）は自レンジの何%？';
    if (key === 'air') return role === 'defend' ? '降りる原資（ペアもドローも無いハンド）は？' : 'ペアもドローも無いハンドは？';
    if (key === 'aHigh') return 'ペアもドローも無い Aハイ は？';
    return 'ペアもドローも無い Kハイ は？';
  }

  /** keys から重み付きで1つ（重みが無い・0 以下の区分は 0.5 扱い）。乱数は1回だけ使う */
  function weightedPick(keys, weights, rng) {
    var ws = keys.map(function (k) { var w = weights[k]; return (typeof w === 'number' && w > 0) ? w : 0.5; });
    var total = 0;
    ws.forEach(function (w) { total += w; });
    var x = rnd(rng)() * total;
    for (var i = 0; i < keys.length; i++) {
      x -= ws[i];
      if (x < 0) return keys[i];
    }
    return keys[keys.length - 1];
  }

  /**
   * 内訳当ての区分ごとの重み＝（不正解＋わからない＋1）÷（回答数＋2）。内訳当て（A）の記録が1件も無ければ null（均等）。
   */
  function catWeights(rec) {
    var agg = {};
    var any = false;
    var stats = (rec && rec.stats) || {};
    Object.keys(stats).forEach(function (k) {
      var p = k.split('|');
      if (p[1] !== 'A' || ASK_KEYS.indexOf(p[2]) < 0) return;
      var s = stats[k];
      var n = num(s && s.n);
      if (!n) return;
      var a = agg[p[2]] || (agg[p[2]] = { n: 0, ok: 0 });
      a.n += n;
      a.ok += num(s.ok);
      any = true;
    });
    if (!any) return null;
    var w = {};
    ASK_KEYS.forEach(function (c) {
      var a = agg[c] || { n: 0, ok: 0 };
      w[c] = (Math.max(0, a.n - a.ok) + 1) / (a.n + 2);
    });
    return w;
  }

  var RELAX_NOTE = {
    line: '線当ては受ける側の場面だけなので、内訳当てで出しています。',
    cat: 'この区分が出せるボードが少ないため、一部は別の区分で出しています。',
    bcls: 'この種類のボードが引けなかったため、一部は別の種類で出しています。'
  };

  /**
   * buildSessionInfo(arg, n, rng) -> { items, note }。arg は シチュエーション id か 'random'（毎問ランダム）、
   * またはオブジェクト { sit, cat, bcls, n, rec?, rng? }。
   *   cat  : pairPlus|draw|air|aHigh|kHigh|line。その区分だけを聞く（line は受ける側だけ）
   *   bcls : ボードの種類（dry_high|bw_sd|mid|low|paired|mono）。その種類のボードだけ
   *   rec  : 記録。sit がおまかせで cat 未指定のとき、外している区分に寄せる（無ければ均等）
   * 条件どおりに引けない問いは、cat → bcls の順で条件を緩め、note に1行の理由を入れる。
   * defend は A と B を交互（A から）、attack は A だけ。ボードは classifyBoard の種類を順に回す。
   */
  function buildSessionInfo(arg, n, rng) {
    var f = (arg && typeof arg === 'object') ? arg : { sit: arg };
    n = f.n || n || SESSION_N;
    var r = rnd(rng || f.rng);
    var sel = f.sit || RANDOM_SEL;
    var cat = (f.cat && MAP_CATS.indexOf(f.cat) >= 0) ? f.cat : null;
    var bcls = (f.bcls && BOARD_CLASSES.indexOf(f.bcls) >= 0) ? f.bcls : null;
    var relaxed = { line: false, cat: false, bcls: false };
    var pool = sel === RANDOM_SEL ? SITUATIONS : [sitById(sel) || SITUATIONS[0]];
    if (cat === 'line') {
      var dp = pool.filter(function (s) { return s.role === 'defend'; });
      if (dp.length) pool = dp; else { cat = null; relaxed.line = true; }
    }
    var weights = (!cat && sel === RANDOM_SEL && f.rec) ? catWeights(f.rec) : null;
    var clsOrder = shuffle(BOARD_CLASSES, r);
    var items = [];
    var askCounts = {};
    var defendN = 0;
    for (var i = 0; i < n; i++) {
      var sit = sel === RANDOM_SEL ? pickOne(pool, r) : pool[0];
      var type = 'A';
      if (cat === 'line') type = 'B';
      else if (!cat && sit.role === 'defend') { type = (defendN % 2 === 0) ? 'A' : 'B'; defendN++; }
      var cls = bcls || clsOrder[i % clsOrder.length];
      var size = pickOne(SIZES, r);
      var it = makeItem({
        sitId: sit.id, type: type, cls: cls, size: size, askCounts: askCounts,
        cat: (cat && cat !== 'line') ? cat : null, weights: weights
      }, r);
      if (!it && cat) {
        relaxed.cat = true;
        it = makeItem({ sitId: sit.id, type: 'A', cls: cls, askCounts: askCounts, weights: weights }, r);
      }
      if (!it && bcls) {
        relaxed.bcls = true;
        it = makeItem({ sitId: sit.id, type: type === 'B' ? 'A' : type, cls: clsOrder[i % clsOrder.length], askCounts: askCounts, weights: weights }, r);
      }
      if (!it) { it = makeItem({ sitId: sit.id, type: 'A', cls: clsOrder[i % clsOrder.length], askCounts: askCounts }, r); }
      if (!it) continue;
      if (it.type === 'A') askCounts[it.cat] = (askCounts[it.cat] || 0) + 1;
      items.push(it);
    }
    var notes = [];
    if (relaxed.line) notes.push(RELAX_NOTE.line);
    if (relaxed.cat) notes.push(RELAX_NOTE.cat);
    if (relaxed.bcls) notes.push(RELAX_NOTE.bcls);
    return { items: items, note: notes[0] ? (notes.length > 1 ? '条件に合うボードが少ないため、一部は条件を緩めて出しています。' : notes[0]) : '' };
  }

  function buildSession(arg, n, rng) { return buildSessionInfo(arg, n, rng).items; }

  /** 英字で始まる区分名（Aハイ・Kハイ）は、アプリの表記に合わせて前後に半角スペースを入れる */
  function spaced(label) { return /^[A-Z]/.test(label) ? ' ' + label + ' ' : label; }

  /** B の答え合わせの一文（帯の上の線がどこに落ちたか） */
  function lineSentence(item) {
    var order = BAND_ORDER;
    var idx = order.indexOf(item.answer);
    var dropped = [];
    for (var i = 0; i < idx; i++) if (item.raw[order[i]] >= 0.5) dropped.push(spaced(CAT_LABEL[order[i]]));
    var ans = CAT_LABEL[item.answer];
    if (!dropped.length) return ans + '（' + item.bd[item.answer] + '%）の中だけで払えます';
    return dropped.join('と').replace(/\s{2,}/g, ' ').replace(/^\s+/, '') + 'を全部降ろして、' + spaced(ans).replace(/^\s+/, '') + 'の途中まで降ろします';
  }

  // ---------------------------------------------------------------- 結果の集計

  /** results: [{ cat, ok, unknown }]（item と同じ並び）。区分ごと（A は聞いた区分、B は「線当て」）の n と正答数 */
  function summarize(items, results) {
    var by = {};
    var order = [];
    var ok = 0, unknown = 0;
    for (var i = 0; i < items.length; i++) {
      var res = results[i];
      if (!res) continue;
      var key = items[i].type === 'B' ? 'line' : items[i].cat;
      if (!by[key]) { by[key] = { cat: key, label: key === 'line' ? '線当て' : ASK_LABEL[key], n: 0, ok: 0 }; order.push(key); }
      by[key].n++;
      if (res.ok) { by[key].ok++; ok++; }
      if (res.unknown) unknown++;
    }
    return { total: items.length, answered: results.filter(Boolean).length, ok: ok, unknown: unknown, byCat: order.map(function (k) { return by[k]; }) };
  }

  // ---------------------------------------------------------------- 見積もりの地図（記録 → 区分6 × ボードの種類6）

  /** 記録に1件でも回答があるか */
  function hasRecords(rec) {
    var st = (rec && rec.stats) || {};
    return Object.keys(st).some(function (k) { return num(st[k] && st[k].n) > 0; });
  }

  /** 記録のあるシチュエーション id（登録簿の順） */
  function recSits(rec) {
    var seen = {};
    var st = (rec && rec.stats) || {};
    Object.keys(st).forEach(function (k) { if (num(st[k] && st[k].n) > 0) seen[k.split('|')[0]] = true; });
    return orderedSits().filter(function (s) { return seen[s.id]; }).map(function (s) { return s.id; });
  }

  function levelOf(n, pct) {
    if (n < MAP_MIN_N) return 'empty';
    return pct < 50 ? 'weak' : (pct < 80 ? 'mid' : 'good');
  }

  /**
   * mapData(rec, sit?) -> { rows:[{cat,label,cells:[{bcls,n,ok,unknown,pct,level}]}], worst, total }
   *   sit は絞り込み（'all' か省略ですべて）。n<3 は pct=null・level='empty'。
   *   level：weak（50%未満）／mid（50〜79%）／good（80%以上）
   *   worst：n>=3 のマスのうち正答率が最も低いもの（同率は回答数が多い方、それも同じなら行・列の順）。無ければ null
   */
  function mapData(rec, sit) {
    var st = (rec && rec.stats) || {};
    var all = !sit || sit === 'all';
    var rows = MAP_CATS.map(function (c) {
      return { cat: c, label: MAP_LABEL[c], cells: BOARD_CLASSES.map(function (b) { return { bcls: b, n: 0, ok: 0, unknown: 0, pct: null, level: 'empty' }; }) };
    });
    var total = 0;
    Object.keys(st).forEach(function (k) {
      var p = k.split('|');
      if (!all && p[0] !== sit) return;
      var ri = MAP_CATS.indexOf(p[1] === 'B' ? 'line' : p[2]);
      var ci = BOARD_CLASSES.indexOf(p[3]);
      if (ri < 0 || ci < 0) return;
      var c = rows[ri].cells[ci];
      c.n += num(st[k].n);
      c.ok += num(st[k].ok);
      c.unknown += num(st[k].unknown);
      total += num(st[k].n);
    });
    var worst = null;
    rows.forEach(function (row) {
      row.cells.forEach(function (c) {
        if (c.n >= MAP_MIN_N) {
          c.pct = Math.round(c.ok * 100 / c.n);
          c.level = levelOf(c.n, c.pct);
          var rate = c.ok / c.n;
          if (!worst || rate < worst.rate - 1e-12 || (Math.abs(rate - worst.rate) < 1e-12 && c.n > worst.n)) {
            worst = { cat: row.cat, bcls: c.bcls, n: c.n, ok: c.ok, pct: c.pct, rate: rate };
          }
        } else {
          c.level = 'empty';
        }
      });
    });
    if (worst) delete worst.rate;
    return { rows: rows, worst: worst, total: total };
  }

  /** 区分6つの全体の正答率（ホームの要約用）。n<3 は pct=null */
  function catSummary(rec) {
    var agg = {};
    MAP_CATS.forEach(function (c) { agg[c] = { cat: c, label: MAP_LABEL[c], n: 0, ok: 0, pct: null }; });
    var st = (rec && rec.stats) || {};
    Object.keys(st).forEach(function (k) {
      var p = k.split('|');
      var c = p[1] === 'B' ? 'line' : p[2];
      if (!agg[c]) return;
      agg[c].n += num(st[k].n);
      agg[c].ok += num(st[k].ok);
    });
    return MAP_CATS.map(function (c) {
      var a = agg[c];
      if (a.n >= MAP_MIN_N) a.pct = Math.round(a.ok * 100 / a.n);
      return a;
    });
  }

  /** 終了画面用：そのセッションでいちばん外した区分（外し数が最大、同数なら正答率が低い方、なお同じなら先に出た方）。無ければ null */
  function worstCat(items, results) {
    var sum = summarize(items, results);
    var best = null;
    sum.byCat.forEach(function (c) {
      var miss = c.n - c.ok;
      if (miss <= 0) return;
      if (!best || miss > best.miss || (miss === best.miss && c.ok / c.n < best.ok / best.n)) best = { cat: c.cat, label: c.label, miss: miss, n: c.n, ok: c.ok };
    });
    return best;
  }

  /** この絞り込み（シチュエーション）で線当ての行が押せないか（attack だけの絞り込み） */
  function lineBlocked(sit) {
    if (!sit || sit === 'all' || sit === RANDOM_SEL) return false;
    var s = sitById(sit);
    return !!s && s.role !== 'defend';
  }

  // ---------------------------------------------------------------- 記録（localStorage 'pd_est_v1'）

  var mem = {};

  function lsGet() {
    try {
      var s = root.localStorage;
      if (s && typeof s.getItem === 'function') return s.getItem(KEY);
    } catch (e) { /* 触れない環境はメモリへ */ }
    return Object.prototype.hasOwnProperty.call(mem, KEY) ? mem[KEY] : null;
  }

  function lsSet(text) {
    try {
      var s = root.localStorage;
      if (s && typeof s.setItem === 'function') { s.setItem(KEY, text); return true; }
    } catch (e) { return false; }
    mem[KEY] = text;
    return true;
  }

  function lsRemove() {
    try {
      var s = root.localStorage;
      if (s && typeof s.removeItem === 'function') s.removeItem(KEY);
    } catch (e) { /* 無視 */ }
    delete mem[KEY];
  }

  function emptyRec() { return { v: 1, sel: SITUATIONS[0].id, stats: {}, daily: { date: '', n: 0 } }; }

  /** 'YYYY-MM-DD'（PD.util.today があればそれ、無ければ端末の日付） */
  function todayStr() {
    var u = root.PD && root.PD.util;
    if (u && typeof u.today === 'function') return u.today();
    var d = new Date();
    var m = String(d.getMonth() + 1), day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
  }

  /** 今日の回答数（日付が今日でなければ 0） */
  function dailyN(rec, today) {
    var d = rec && rec.daily;
    return (d && d.date === (today || todayStr())) ? num(d.n) : 0;
  }

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  function num(x) { return (typeof x === 'number' && isFinite(x) && x >= 0) ? x : 0; }

  /** 壊れた入力から安全な記録を作る */
  function normalizeRec(obj) {
    var rec = emptyRec();
    if (!isObj(obj)) return rec;
    if (obj.sel === RANDOM_SEL || sitById(obj.sel)) rec.sel = obj.sel;
    if (isObj(obj.stats)) {
      Object.keys(obj.stats).forEach(function (k) {
        var s = obj.stats[k];
        if (!isObj(s)) return;
        rec.stats[k] = { n: num(s.n), ok: num(s.ok), unknown: num(s.unknown), ms: num(s.ms) };
      });
    }
    if (isObj(obj.daily) && /^\d{4}-\d{2}-\d{2}$/.test(String(obj.daily.date))) {
      rec.daily = { date: obj.daily.date, n: Math.floor(num(obj.daily.n)) };
    }
    return rec;
  }

  function loadRec() {
    var raw = lsGet();
    if (raw === null) return emptyRec();
    try { return normalizeRec(JSON.parse(raw)); } catch (e) { return emptyRec(); }
  }

  function saveRec(rec) { return lsSet(JSON.stringify(normalizeRec(rec))); }

  /** シチュエーション｜種類｜区分｜ボードの種類。B の区分は正解の区分 */
  function statKey(item) {
    return [item.sit, item.type, item.type === 'B' ? item.answer : item.cat, item.bcls].join('|');
  }

  /** 純粋：rec に1回答を足した新しい rec を返す。res = { ok, unknown } */
  function recordAnswer(rec, item, res, ms, today) {
    var out = normalizeRec(rec);
    var day = today || todayStr();
    out.daily = { date: day, n: dailyN(out, day) + 1 };
    var k = statKey(item);
    var s = out.stats[k] || { n: 0, ok: 0, unknown: 0, ms: 0 };
    s.n += 1;
    if (res && res.unknown) s.unknown += 1;
    else if (res && res.ok) s.ok += 1;
    s.ms += Math.min(Math.max(num(ms), 0), 600000);
    out.stats[k] = s;
    return out;
  }

  function exportState() { return loadRec(); }

  /** バックアップの取り込み：キーごとに回数が多い方を残す（同じものを2回入れても増えない） */
  function importState(obj) {
    if (!isObj(obj)) return { ok: false };
    var inc = normalizeRec(obj);
    var cur = loadRec();
    Object.keys(inc.stats).forEach(function (k) {
      if (!cur.stats[k] || inc.stats[k].n > cur.stats[k].n) cur.stats[k] = inc.stats[k];
    });
    // 日ごとの回答数：新しい日付を残し、同じ日なら多い方（同じものを2回入れても増えない）
    if (inc.daily.date > cur.daily.date || (inc.daily.date === cur.daily.date && inc.daily.n > cur.daily.n)) cur.daily = inc.daily;
    return { ok: saveRec(cur) };
  }

  return {
    KEY: KEY,
    SESSION_N: SESSION_N,
    CATS: CATS,
    BAND_ORDER: BAND_ORDER,
    CAT_LABEL: CAT_LABEL,
    ASK_LABEL: ASK_LABEL,
    SITUATIONS: SITUATIONS,
    RANDOM_SEL: RANDOM_SEL,
    BOARD_CLASSES: BOARD_CLASSES,
    SIZES: SIZES,
    sitById: sitById,
    orderedSits: orderedSits,
    alphaOf: alphaOf,
    weightedCombos: weightedCombos,
    breakdown: breakdown,
    classifyCombo: classifyCombo,
    askAllowed: askAllowed,
    makeOptions: makeOptions,
    lineCat: lineCat,
    makeItem: makeItem,
    buildSession: buildSession,
    buildSessionInfo: buildSessionInfo,
    catWeights: catWeights,
    MAP_CATS: MAP_CATS,
    MAP_LABEL: MAP_LABEL,
    MAP_MIN_N: MAP_MIN_N,
    BCLS_SHORT: BCLS_SHORT,
    BCLS_LABEL: BCLS_LABEL,
    mapData: mapData,
    catSummary: catSummary,
    worstCat: worstCat,
    lineBlocked: lineBlocked,
    hasRecords: hasRecords,
    recSits: recSits,
    lineSentence: lineSentence,
    roundTo100: roundTo100,
    summarize: summarize,
    emptyRec: emptyRec,
    loadRec: loadRec,
    saveRec: saveRec,
    clearRec: lsRemove,
    statKey: statKey,
    recordAnswer: recordAnswer,
    dailyN: dailyN,
    exportState: exportState,
    importState: importState
  };
})();

if (typeof module !== 'undefined') module.exports = PD.est;
