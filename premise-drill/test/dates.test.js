// 記録の日付（PD.util.dateOf）のテスト。
//   node test/run.js dates
// 記録の at は UTC の ISO 文字列。先頭10文字を切ると UTC の日付になり、日本では 0:00〜9:00 の記録が
// 「前の日」に数えられる（2026-11-30・12-01 の深夜に自動公開のテストが落ち続けた原因）。
// 時計に頼らず、子プロセスでタイムゾーンを固定して確かめる。
'use strict';

var path = require('path');
var cp = require('child_process');

var UTIL = path.join(__dirname, '..', 'js', 'util.js');

/** タイムゾーン tz の node で PD.util.dateOf(at) を呼ぶ */
function dateOfIn(tz, at) {
  var code = 'var u = require(' + JSON.stringify(UTIL) + '); process.stdout.write(String(u.dateOf(' + JSON.stringify(at) + ')));';
  var env = {};
  Object.keys(process.env).forEach(function (k) { env[k] = process.env[k]; });
  env.TZ = tz;
  return cp.execFileSync(process.execPath, ['-e', code], { env: env, encoding: 'utf8' });
}

module.exports = {
  name: 'dates（記録の日付はローカル日付で数える）',
  run: function (assert) {
    // 日本の 12-01 0:30（＝UTC では 11-30 15:30）。日本では 12-01 と数える
    assert.strictEqual(dateOfIn('Asia/Tokyo', '2026-11-30T15:30:00.000Z'), '2026-12-01');
    // 日本の 12-01 8:59 も 12-01
    assert.strictEqual(dateOfIn('Asia/Tokyo', '2026-11-30T23:59:00.000Z'), '2026-12-01');
    // 日本の 11-30 23:59 は 11-30
    assert.strictEqual(dateOfIn('Asia/Tokyo', '2026-11-30T14:59:00.000Z'), '2026-11-30');
    // UTC の端末では文字列のとおり
    assert.strictEqual(dateOfIn('UTC', '2026-11-30T15:30:00.000Z'), '2026-11-30');
    // UTC より遅れている地域（ロサンゼルス）では前の日になる
    assert.strictEqual(dateOfIn('America/Los_Angeles', '2026-12-01T03:00:00.000Z'), '2026-11-30');
    // 読めない値・空は ''。日付だけの文字列はそのまま
    assert.strictEqual(dateOfIn('Asia/Tokyo', ''), '');
    assert.strictEqual(dateOfIn('Asia/Tokyo', 'abc'), '');

    // アプリ側が先頭10文字の切り出しに戻っていないこと（数える箇所）
    var fs = require('fs');
    var app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
    assert.ok(app.indexOf("String(e.at || '').slice(0, 10) === today") < 0, 'app.js が UTC の日付で「今日」を数えていない');
    assert.ok(app.indexOf('dateOfAt(e.at) === today') >= 0, 'app.js はローカル日付で数える');
  }
};
