// テスト用：解いたデータ（data/solved/）の読み出し。3ベットポットは 2026-12-18 から暗号化した側に移したので、
// 公開の索引には無い。「場面が2つあるとき」の動きを確かめるために、同梱の4状態レンジで解いた旧版の6枚を作り物として足す。
//   readData(ROOT, fname) : data/solved/<fname> を読む。index.json には作り物の場面を足し、作り物の分割ファイルはここから返す
//   SIT / entry / chunk / file : 作り物の場面の id・索引の1件・分割の中身・分割のファイル名
'use strict';

var fs = require('fs');
var path = require('path');

var FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'solved-3bp.json'), 'utf8'));
var SIT = 'btn_call_3bet';
var FILE = Object.keys(FX.chunks)[0];

function clone(o) { return JSON.parse(JSON.stringify(o)); }

function readData(ROOT, fname) {
  if (Object.prototype.hasOwnProperty.call(FX.chunks, fname)) return clone(FX.chunks[fname]);
  var o = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'solved', fname), 'utf8'));
  if (fname === 'index.json') { o.sits = o.sits || {}; o.sits[SIT] = clone(FX.entry); }
  return o;
}

module.exports = { SIT: SIT, file: FILE, entry: clone(FX.entry), chunk: clone(FX.chunks[FILE]), readData: readData };
