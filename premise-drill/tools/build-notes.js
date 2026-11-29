// premise-drill: 講座ノートの暗号化（private/notes-src.json → js/notes.enc.js）。Node 標準の crypto だけ。
//   node tools/build-notes.js            合言葉は private/passphrase.txt（環境変数 PD_NOTES_PASS があれば優先）
// 鍵：PBKDF2-SHA256 600,000 回・ソルト16バイト。暗号：AES-256-GCM・IV12バイト。記事配列を JSON ごと丸ごと暗号化する。
// 合言葉・鍵・平文は出力にもログにも出さない。js/notes.js の normalizePass と同じ正規化（前後の空白除去＋小文字）を使う。
'use strict';

var crypto = require('crypto');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var ITER = 600000;

function normalizePass(p) {
  return String(p == null ? '' : p).trim().toLowerCase();
}

/** 記事配列 → PD.notesEnc 相当のオブジェクト。opts.iter はテスト用（既定 600000）。opts.salt（Buffer か base64）を渡すと、そのソルトで鍵を導く（IV は毎回新しい） */
function encrypt(articles, passphrase, opts) {
  var iter = (opts && opts.iter) || ITER;
  var salt = (opts && opts.salt) ? (Buffer.isBuffer(opts.salt) ? opts.salt : Buffer.from(String(opts.salt), 'base64')) : crypto.randomBytes(16);
  var iv = crypto.randomBytes(12);
  var key = crypto.pbkdf2Sync(normalizePass(passphrase), salt, iter, 32, 'sha256');
  var cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  var ct = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(articles), 'utf8')), cipher.final(), cipher.getAuthTag()]);
  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iter: iter,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ct: ct.toString('base64'),
    count: articles.length,
    builtAt: new Date().toISOString()
  };
}

/** encrypt の出力 → 記事配列。合言葉違いは例外 */
function decrypt(enc, passphrase) {
  var key = crypto.pbkdf2Sync(normalizePass(passphrase), Buffer.from(enc.salt, 'base64'), enc.iter, 32, 'sha256');
  var buf = Buffer.from(enc.ct, 'base64');
  var d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(enc.iv, 'base64'));
  d.setAuthTag(buf.slice(buf.length - 16));
  var pt = Buffer.concat([d.update(buf.slice(0, buf.length - 16)), d.final()]);
  return JSON.parse(pt.toString('utf8'));
}

/** js/notes.enc.js の本文 */
function toFileText(enc) {
  return [
    '// premise-drill: 講座ノート（暗号文のみ）。tools/build-notes.js が生成する。手で編集しない。',
    '// 平文・合言葉はここに無い。復号は js/notes.js。',
    "var root = typeof window !== 'undefined' ? window : globalThis;",
    'var PD = root.PD = root.PD || {};',
    '',
    'PD.notesEnc = ' + JSON.stringify(enc, null, 2) + ';',
    '',
    "if (typeof module !== 'undefined') module.exports = PD.notesEnc;",
    ''
  ].join('\n');
}

/** 合言葉を読む（PD_NOTES_PASS か private/passphrase.txt の1行目）。無ければ null */
function readPass() {
  var pass = process.env.PD_NOTES_PASS;
  if (!pass) {
    var pp = path.join(ROOT, 'private', 'passphrase.txt');
    if (!fs.existsSync(pp)) return null;
    pass = fs.readFileSync(pp, 'utf8').split(/\r?\n/)[0];
  }
  return pass;
}

function main() {
  var srcPath = path.join(ROOT, 'private', 'notes-src.json');
  var pass = process.env.PD_NOTES_PASS;
  if (!pass) {
    var pp = path.join(ROOT, 'private', 'passphrase.txt');
    if (!fs.existsSync(pp)) { console.error('合言葉がありません（PD_NOTES_PASS か private/passphrase.txt）'); process.exit(1); }
    pass = fs.readFileSync(pp, 'utf8').split(/\r?\n/)[0];
  }
  if (!normalizePass(pass)) { console.error('合言葉が空です'); process.exit(1); }
  if (!fs.existsSync(srcPath)) { console.error('private/notes-src.json がありません（python3 private/make_notes_src.py）'); process.exit(1); }
  var articles = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  if (!Array.isArray(articles) || !articles.length) { console.error('記事配列が空です'); process.exit(1); }
  var enc = encrypt(articles, pass);
  var outPath = path.join(ROOT, 'js', 'notes.enc.js');
  fs.writeFileSync(outPath, toFileText(enc));
  // 作ったファイルを読み直して、同じ合言葉で復号し、記事数を確かめる
  var back = require(outPath);
  var got = decrypt(back, pass);
  if (got.length !== articles.length || got.length !== back.count) { console.error('検算に失敗：記事数が合いません'); process.exit(1); }
  console.log('js/notes.enc.js を作成：記事 ' + got.length + ' 件・' + fs.statSync(outPath).size + ' バイト・検算OK');
}

module.exports = { encrypt: encrypt, decrypt: decrypt, toFileText: toFileText, normalizePass: normalizePass, readPass: readPass, ITER: ITER };

if (require.main === module) main();
