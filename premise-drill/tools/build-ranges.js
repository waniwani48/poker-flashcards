// premise-drill: 追加レンジの暗号化（private/ranges-src.json → js/ranges.enc.js）。Node 標準の crypto だけ。
//   node tools/build-ranges.js           合言葉は build-notes.js と同じ読み方（PD_NOTES_PASS か private/passphrase.txt）
// 端末に保存される鍵は講座ノートの salt から導いたもの。同じ鍵で開けるように、js/notes.enc.js の salt・iter をそのまま使い、
// IV だけ新しく作る。合言葉・鍵・平文は出力にもログにも出さない。
'use strict';

var fs = require('fs');
var path = require('path');
var notes = require('./build-notes.js');

var ROOT = path.join(__dirname, '..');

var RANKS = 'AKQJT98765432';
/** 169 名（行優先。js/range.js の HANDS と同じ並び）と、名前 → { idx, n } */
var HAND_IDX = {};
(function () {
  var k = 0;
  for (var i = 0; i < 13; i++) for (var j = 0; j < 13; j++) {
    var name = i === j ? RANKS[i] + RANKS[j] : (i < j ? RANKS[i] + RANKS[j] + 's' : RANKS[j] + RANKS[i] + 'o');
    HAND_IDX[name] = { idx: k++, n: i === j ? 6 : (i < j ? 4 : 12) };
  }
})();

/** grid の重み付き集計（%）。M は raise と call に半分ずつ。分母は 1326 コンボ */
function gridPcts(grid) {
  var r = 0, c = 0, f = 0;
  Object.keys(HAND_IDX).forEach(function (h) {
    var ch = grid.charAt(HAND_IDX[h].idx), n = HAND_IDX[h].n;
    if (ch === 'R') r += n; else if (ch === 'C') c += n; else if (ch === 'M') { r += n / 2; c += n / 2; } else f += n;
  });
  return { raise: r / 1326 * 100, call: c / 1326 * 100, fold: f / 1326 * 100 };
}

/** nodes／handGroups（どちらも任意）の検査と、grid 集計の検算 */
function validateNodes(src) {
  var ids = {};
  if (src.nodes !== undefined) {
    if (!Array.isArray(src.nodes)) throw new Error('nodes が配列ではありません');
    src.nodes.forEach(function (n) {
      if (!n || !n.id || !n.label || n.statesKind !== 'grid' || !src.grids[n.states]) throw new Error('nodes の形が違います（states が grids に無い等）');
      if (typeof n.raiseLabel !== 'string' || !n.raiseLabel) throw new Error('raiseLabel がありません：' + n.id);
      if (ids[n.id]) throw new Error('nodes の id が重複：' + n.id);
      ids[n.id] = true;
      var ck = n.check;
      if (!ck || ['raise', 'call', 'fold', 'tol'].some(function (k) { return typeof ck[k] !== 'number'; })) throw new Error('check の形が違います：' + n.id);
      var p = gridPcts(src.grids[n.states].grid);
      ['raise', 'call', 'fold'].forEach(function (k) {
        if (Math.abs(p[k] - ck[k]) > ck.tol) throw new Error('grid の集計が check と合いません：' + n.id + ' ' + k + ' 計算 ' + p[k].toFixed(1) + ' / check ' + ck[k] + '（許容 ' + ck.tol + '）');
      });
    });
  }
  if (src.handGroups !== undefined) {
    if (!Array.isArray(src.handGroups)) throw new Error('handGroups が配列ではありません');
    src.handGroups.forEach(function (g) {
      if (!g || typeof g.grp !== 'number' || !ids[g.node] || !Array.isArray(g.hands) || !g.hands.length || typeof g.note !== 'string') throw new Error('handGroups の形が違います（node が nodes に無い等）');
      g.hands.forEach(function (h) { if (!Object.prototype.hasOwnProperty.call(HAND_IDX, h)) throw new Error('ハンド名が違います：' + h); });
    });
  }
}

/** conf:'two' のハンドは、Zeno 由来の grid と Wizard の grid の文字が同じこと。wiz は wizard-nodes-src.json の中身（無ければ null）。戻り値は照合した数 */
function crossCheck(src, wiz) {
  var n = 0;
  if (!wiz || !wiz.nodes || !Array.isArray(src.handGroups)) return n;
  var nodeById = {};
  (src.nodes || []).forEach(function (x) { nodeById[x.id] = x; });
  src.handGroups.forEach(function (g) {
    if (g.conf !== 'two') return;
    var w = wiz.nodes[g.node] && wiz.nodes[g.node].grid;
    if (typeof w !== 'string' || w.length !== 169) throw new Error('Wizard の grid がありません：' + g.node);
    var z = src.grids[nodeById[g.node].states].grid;
    g.hands.forEach(function (h) {
      var i = HAND_IDX[h].idx;
      if (z.charAt(i) !== w.charAt(i)) throw new Error('Zeno と Wizard で食い違い：' + g.node + ' ' + h);
      n++;
    });
  });
  return n;
}

/** 入力の検査。問題があれば Error */
function validate(src) {
  if (!src || typeof src !== 'object' || !src.grids || !Array.isArray(src.situations) || !src.situations.length) throw new Error('形が違います（grids / situations）');
  var keys = Object.keys(src.grids);
  if (!keys.length) throw new Error('grids が空です');
  keys.forEach(function (k) {
    var g = src.grids[k] && src.grids[k].grid;
    if (typeof g !== 'string' || !/^[FCRM]{169}$/.test(g)) throw new Error('grid の形が違います：' + k);
  });
  var seen = {};
  src.situations.forEach(function (s) {
    if (!s || !s.id || !s.label || !s.source || s.source.kind !== 'grid') throw new Error('situations の形が違います');
    if (!src.grids[s.source.key]) throw new Error('grids に無い key：' + s.id);
    if (seen[s.id]) throw new Error('id が重複：' + s.id);
    seen[s.id] = true;
  });
  validateNodes(src);
  validateOverrides(src);
}

/** weights／overrides（どちらも任意）の検査。overrides の check は 1326 コンボに対する % */
function validateOverrides(src) {
  if (src.weights !== undefined) {
    if (!src.weights || typeof src.weights !== 'object' || Array.isArray(src.weights)) throw new Error('weights の形が違います');
    Object.keys(src.weights).forEach(function (k) {
      if (src.grids[k]) throw new Error('weights と grids で key が重複：' + k);
      var w = src.weights[k] && src.weights[k].w;
      if (!w || typeof w !== 'object' || !Object.keys(w).length) throw new Error('weights の中身がありません：' + k);
      Object.keys(w).forEach(function (h) {
        if (!Object.prototype.hasOwnProperty.call(HAND_IDX, h)) throw new Error('ハンド名が違います：' + k);
        if (typeof w[h] !== 'number' || !(w[h] > 0) || w[h] > 1) throw new Error('重みは 0 より大きく 1 以下：' + k);
      });
    });
  }
  if (src.overrides !== undefined) {
    if (!Array.isArray(src.overrides)) throw new Error('overrides が配列ではありません');
    var seen = {};
    src.overrides.forEach(function (o) {
      if (!o || !o.id || !o.source || o.source.kind !== 'hands' || !src.weights || !src.weights[o.source.key]) throw new Error('overrides の形が違います（weights に無い key 等）');
      if (seen[o.id]) throw new Error('overrides の id が重複：' + o.id);
      seen[o.id] = true;
      var ck = o.check;
      if (!ck || typeof ck.pct !== 'number' || typeof ck.tol !== 'number') throw new Error('overrides の check がありません：' + o.id);
      var w = src.weights[o.source.key].w, c = 0;
      Object.keys(w).forEach(function (h) { c += w[h] * HAND_IDX[h].n; });
      var pct = c / 1326 * 100;
      if (Math.abs(pct - ck.pct) > ck.tol) throw new Error('重みの合計が check と合いません：' + o.id + ' 計算 ' + pct.toFixed(1) + ' / check ' + ck.pct + '（許容 ' + ck.tol + '）');
    });
  }
}

/** src → 暗号化。notesEnc の salt・iter を使う。opts.iter はテスト用 */
function build(src, passphrase, notesEnc, opts) {
  validate(src);
  var enc = notes.encrypt(src, passphrase, { iter: notesEnc.iter, salt: notesEnc.salt });
  enc.count = src.situations.length;
  return enc;
}

function toFileText(enc) {
  return [
    '// premise-drill: 追加レンジ（暗号文のみ）。tools/build-ranges.js が生成する。手で編集しない。',
    '// 平文・合言葉はここに無い。復号は js/ranges-x.js（js/notes.js の鍵を使う）。',
    "var root = typeof window !== 'undefined' ? window : globalThis;",
    'var PD = root.PD = root.PD || {};',
    '',
    'PD.rangesEnc = ' + JSON.stringify(enc, null, 2) + ';',
    '',
    "if (typeof module !== 'undefined') module.exports = PD.rangesEnc;",
    ''
  ].join('\n');
}

function main() {
  var srcPath = path.join(ROOT, 'private', 'ranges-src.json');
  var pass = notes.readPass();
  if (pass === null) { console.error('合言葉がありません（PD_NOTES_PASS か private/passphrase.txt）'); process.exit(1); }
  if (!notes.normalizePass(pass)) { console.error('合言葉が空です'); process.exit(1); }
  if (!fs.existsSync(srcPath)) { console.error('private/ranges-src.json がありません'); process.exit(1); }
  var notesEnc = require(path.join(ROOT, 'js', 'notes.enc.js'));
  var src = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  var enc;
  var crossN = 0;
  try {
    enc = build(src, pass, notesEnc);
    var wizPath = path.join(ROOT, 'private', 'wizard-nodes-src.json');
    crossN = crossCheck(src, fs.existsSync(wizPath) ? JSON.parse(fs.readFileSync(wizPath, 'utf8')) : null);
  } catch (e) { console.error('入力の検査に失敗：' + e.message); process.exit(1); }
  if (enc.salt !== notesEnc.salt || enc.iter !== notesEnc.iter) { console.error('salt／iter が講座ノートと違います'); process.exit(1); }
  // 書く前に復号して一致を確かめる（講座ノートの合言葉で開けることの確認も兼ねる）
  var back = notes.decrypt(enc, pass);
  if (JSON.stringify(back) !== JSON.stringify(src)) { console.error('検算に失敗：復号結果が元と合いません'); process.exit(1); }
  var outPath = path.join(ROOT, 'js', 'ranges.enc.js');
  fs.writeFileSync(outPath, toFileText(enc));
  var again = notes.decrypt(require(outPath), pass);
  if (JSON.stringify(again) !== JSON.stringify(src)) { console.error('検算に失敗：書き出したファイルが合いません'); process.exit(1); }
  console.log('js/ranges.enc.js を作成：シチュエーション ' + enc.count + ' 件・' + fs.statSync(outPath).size + ' バイト・検算OK（場面 ' + (src.nodes ? src.nodes.length : 0) + ' 件・Wizard 照合 ' + crossN + ' ハンド）');
}

module.exports = { gridPcts: gridPcts, crossCheck: crossCheck, build: build, validate: validate, toFileText: toFileText };

if (require.main === module) main();
