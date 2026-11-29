// premise-drill: 偏りカードの暗号化（private/bias-src.json → js/bias.enc.js）。Node 標準の crypto だけ。
//   node tools/build-bias.js             合言葉は build-notes.js と同じ読み方（PD_NOTES_PASS か private/passphrase.txt）
// js/notes.enc.js の salt・iter をそのまま使い、IV だけ新しく作る（追加レンジと同じ）。合言葉・鍵・平文は出力にもログにも出さない。
'use strict';

var fs = require('fs');
var path = require('path');
var notes = require('./build-notes.js');

var ROOT = path.join(__dirname, '..');

/** 入力の検査。問題があれば Error */
function validate(src) {
  if (!src || typeof src !== 'object' || !src.deck || !Array.isArray(src.cards) || !src.cards.length) throw new Error('形が違います（deck / cards）');
  if (!src.deck.id || !src.deck.label) throw new Error('deck の形が違います');
  var seen = {};
  src.cards.forEach(function (c) {
    if (!c || !c.id) throw new Error('カードに id がありません');
    if (seen[c.id]) throw new Error('id が重複：' + c.id);
    seen[c.id] = true;
    if (!Array.isArray(c.opts) || c.opts.length !== 4) throw new Error('opts は4つです：' + c.id);
    if (c.opts.indexOf(c.a) < 0) throw new Error('a が opts に含まれません：' + c.id);
  });
}

/** src → 暗号化。notesEnc の salt・iter を使う */
function build(src, passphrase, notesEnc) {
  validate(src);
  var enc = notes.encrypt(src, passphrase, { iter: notesEnc.iter, salt: notesEnc.salt });
  enc.count = src.cards.length;
  return enc;
}

function toFileText(enc) {
  return [
    '// premise-drill: 偏りカード（暗号文のみ）。tools/build-bias.js が生成する。手で編集しない。',
    '// 平文・合言葉はここに無い。復号は js/bias-x.js（js/notes.js の鍵を使う）。',
    "var root = typeof window !== 'undefined' ? window : globalThis;",
    'var PD = root.PD = root.PD || {};',
    '',
    'PD.biasEnc = ' + JSON.stringify(enc, null, 2) + ';',
    '',
    "if (typeof module !== 'undefined') module.exports = PD.biasEnc;",
    ''
  ].join('\n');
}

function main() {
  var srcPath = path.join(ROOT, 'private', 'bias-src.json');
  var pass = notes.readPass();
  if (pass === null) { console.error('合言葉がありません（PD_NOTES_PASS か private/passphrase.txt）'); process.exit(1); }
  if (!notes.normalizePass(pass)) { console.error('合言葉が空です'); process.exit(1); }
  if (!fs.existsSync(srcPath)) { console.error('private/bias-src.json がありません'); process.exit(1); }
  var notesEnc = require(path.join(ROOT, 'js', 'notes.enc.js'));
  var src = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  var enc;
  try { enc = build(src, pass, notesEnc); } catch (e) { console.error('入力の検査に失敗：' + e.message); process.exit(1); }
  if (enc.salt !== notesEnc.salt || enc.iter !== notesEnc.iter) { console.error('salt／iter が講座ノートと違います'); process.exit(1); }
  var back = notes.decrypt(enc, pass);
  if (JSON.stringify(back) !== JSON.stringify(src)) { console.error('検算に失敗：復号結果が元と合いません'); process.exit(1); }
  var outPath = path.join(ROOT, 'js', 'bias.enc.js');
  fs.writeFileSync(outPath, toFileText(enc));
  var again = notes.decrypt(require(outPath), pass);
  if (JSON.stringify(again) !== JSON.stringify(src)) { console.error('検算に失敗：書き出したファイルが合いません'); process.exit(1); }
  console.log('js/bias.enc.js を作成：カード ' + enc.count + ' 枚・' + fs.statSync(outPath).size + ' バイト・検算OK');
}

module.exports = { build: build, validate: validate, toFileText: toFileText };

if (require.main === module) main();
