// premise-drill: 追加レンジの暗号化（private/ranges-src.json → js/ranges.enc.js）。Node 標準の crypto だけ。
//   node tools/build-ranges.js           合言葉は build-notes.js と同じ読み方（PD_NOTES_PASS か private/passphrase.txt）
// 端末に保存される鍵は講座ノートの salt から導いたもの。同じ鍵で開けるように、js/notes.enc.js の salt・iter をそのまま使い、
// IV だけ新しく作る。合言葉・鍵・平文は出力にもログにも出さない。
'use strict';

var fs = require('fs');
var path = require('path');
var notes = require('./build-notes.js');

var ROOT = path.join(__dirname, '..');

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
  try { enc = build(src, pass, notesEnc); } catch (e) { console.error('入力の検査に失敗：' + e.message); process.exit(1); }
  if (enc.salt !== notesEnc.salt || enc.iter !== notesEnc.iter) { console.error('salt／iter が講座ノートと違います'); process.exit(1); }
  // 書く前に復号して一致を確かめる（講座ノートの合言葉で開けることの確認も兼ねる）
  var back = notes.decrypt(enc, pass);
  if (JSON.stringify(back) !== JSON.stringify(src)) { console.error('検算に失敗：復号結果が元と合いません'); process.exit(1); }
  var outPath = path.join(ROOT, 'js', 'ranges.enc.js');
  fs.writeFileSync(outPath, toFileText(enc));
  var again = notes.decrypt(require(outPath), pass);
  if (JSON.stringify(again) !== JSON.stringify(src)) { console.error('検算に失敗：書き出したファイルが合いません'); process.exit(1); }
  console.log('js/ranges.enc.js を作成：シチュエーション ' + enc.count + ' 件・' + fs.statSync(outPath).size + ' バイト・検算OK');
}

module.exports = { build: build, validate: validate, toFileText: toFileText };

if (require.main === module) main();
