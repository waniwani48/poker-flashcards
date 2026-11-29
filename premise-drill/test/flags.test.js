// premise-drill: PD.flags（「調べたら違った」の記録）のテスト。node test/run.js flags
'use strict';

var path = require('path');
var APP = path.join(__dirname, '..');

function makeStub() {
  var data = {};
  return {
    _data: data,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); },
    removeItem: function (k) { delete data[k]; }
  };
}

module.exports = {
  name: 'flags（調べたら違った・記録）',
  run: function (assert) {
    var root = globalThis;
    var lsDesc = Object.getOwnPropertyDescriptor(root, 'localStorage');
    var ls = makeStub();
    Object.defineProperty(root, 'localStorage', { value: ls, configurable: true, writable: true });
    try {
      var F = require(path.join(APP, 'js', 'flags.js'));
      assert.strictEqual(F.KEY, 'pd_flags_v1');
      assert.deepStrictEqual(F.list(), [], '最初は空');
      assert.strictEqual(F.toText(), '');

      // ---- add ----
      var a = F.add({ at: '2026-11-01T10:00:00.000Z', kind: 'memo', ref: 'BB が BTN の 4ベットにコール｜Aハイは自レンジの何%？', shown: '30%' });
      assert.strictEqual(a.kind, 'memo');
      assert.strictEqual(a.note, '');
      assert.strictEqual(F.list().length, 1);
      assert.ok(ls.getItem('pd_flags_v1'), 'localStorage に保存');
      // 重複（同じ kind＋ref）は1件
      var dup = F.add({ kind: 'memo', ref: 'BB が BTN の 4ベットにコール｜Aハイは自レンジの何%？', shown: '30%' });
      assert.strictEqual(dup.at, a.at, '既存の記録を返す');
      assert.strictEqual(F.list().length, 1, '2回押しても1件');
      // kind が違えば別の記録
      F.add({ at: '2026-11-02T10:00:00.000Z', kind: 'est', ref: 'BB コール vs UTG｜K♠7♥2♣｜ペア以上は自レンジの何%？', shown: '38%' });
      assert.strictEqual(F.list().length, 2);
      assert.strictEqual(F.list()[0].kind, 'est', '新しい順');
      // 受け付けない形
      assert.strictEqual(F.add(null), null);
      assert.strictEqual(F.add({ kind: 'nope', ref: 'x' }), null);
      assert.strictEqual(F.add({ kind: 'memo', ref: '' }), null);
      // at が省略されたら ISO 日時
      var auto = F.add({ kind: 'solved', ref: 'BB コール vs BTN｜A♠7♥2♣（元の並び）｜K5s｜33% ベット｜判断', shown: '続ける' });
      assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(auto.at));
      assert.strictEqual(F.list()[0].kind, 'solved');
      var betE = F.add({ kind: 'bet', ref: 'BTN がオープン（BB がコール）｜A♠7♥2♣（元の並び）｜K5s｜ベット判断｜判断', shown: 'ベット' });
      assert.strictEqual(betE.kind, 'bet');
      assert.ok(F.toText().indexOf('［ベット判断］') >= 0, 'ベット判断の種類名');
      F.remove(betE.at);
      // 同じ at でも別の記録は別の目印になる
      var s1 = F.add({ at: '2030-01-01T00:00:00.000Z', kind: 'memo', ref: 'a1', shown: '1' });
      var s2 = F.add({ at: '2030-01-01T00:00:00.000Z', kind: 'memo', ref: 'a2', shown: '2' });
      assert.notStrictEqual(s1.at, s2.at);
      F.remove(s1.at); F.remove(s2.at);

      // ---- find / setNote ----
      assert.strictEqual(F.find('memo', 'BB が BTN の 4ベットにコール｜Aハイは自レンジの何%？').at, a.at);
      assert.strictEqual(F.find('est', 'なし'), null);
      assert.strictEqual(F.setNote(a.at, '調べたら 25%'), true);
      assert.strictEqual(F.find('memo', a.ref).note, '調べたら 25%');
      assert.strictEqual(F.setNote('no-such', 'x'), false);

      // ---- toText ----
      var txt = F.toText();
      assert.ok(txt.indexOf('3件') >= 0 && txt.indexOf(a.ref) >= 0 && txt.indexOf('アプリの答え：30%') >= 0 && txt.indexOf('メモ：調べたら 25%') >= 0, txt);
      assert.ok(txt.indexOf('［暗記］') >= 0 && txt.indexOf('［見積もり］') >= 0 && txt.indexOf('［フォールド判断］') >= 0);

      // ---- remove / clear ----
      assert.strictEqual(F.remove(a.at), true);
      assert.strictEqual(F.remove(a.at), false);
      assert.strictEqual(F.list().length, 2);
      F.clear();
      assert.deepStrictEqual(F.list(), []);
      assert.strictEqual(ls.getItem('pd_flags_v1'), null);

      // ---- 最大件数（200・古いものから落ちる） ----
      for (var i = 0; i < 205; i++) F.add({ at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), kind: 'memo', ref: 'r' + i, shown: String(i) });
      var l = F.list();
      assert.strictEqual(l.length, 200);
      assert.strictEqual(l[0].ref, 'r204', '新しいものが先頭');
      assert.strictEqual(l[199].ref, 'r5', '古い5件が落ちる');
      F.clear();

      // ---- 壊れた保存データでも落ちない ----
      ls.setItem('pd_flags_v1', '{not json');
      assert.deepStrictEqual(F.list(), []);
      ls.setItem('pd_flags_v1', JSON.stringify([{ kind: 'memo' }, null, 5, { at: 'x', kind: 'memo', ref: 'ok', shown: 1 }]));
      assert.strictEqual(F.list().length, 1);
      assert.strictEqual(F.list()[0].shown, '1');
      F.clear();

      // ---- 書き出しと取り込み（at＋ref が同じものは足さない） ----
      F.add({ at: '2026-11-03T00:00:00.000Z', kind: 'memo', ref: 'p', shown: '1' });
      F.add({ at: '2026-11-04T00:00:00.000Z', kind: 'est', ref: 'q', shown: '2' });
      var out = F.exportState();
      assert.strictEqual(out.length, 2);
      F.clear();
      var r1 = F.importState(out);
      assert.deepStrictEqual(r1, { added: 2, skipped: 0 });
      var r2 = F.importState(out);
      assert.deepStrictEqual(r2, { added: 0, skipped: 2 }, '2回入れても増えない');
      assert.strictEqual(F.list().length, 2);
      assert.strictEqual(F.list()[0].ref, 'q', '新しい順に並ぶ');
      assert.deepStrictEqual(F.importState('x'), { added: 0, skipped: 0 });

      // store の書き出し・取り込みに含まれる
      require(path.join(APP, 'js', 'util.js'));
      globalThis.PD.flags = F;
      var store = require(path.join(APP, 'js', 'store.js'));
      var json = JSON.parse(store.exportJSON());
      assert.strictEqual(Array.isArray(json.flags) && json.flags.length, 2, 'エクスポートに flags');
      F.clear();
      var imp = store.importJSON(JSON.stringify(json));
      assert.strictEqual(imp.ok, true);
      assert.strictEqual(F.list().length, 2, 'インポートで戻る');
      store.importJSON(JSON.stringify(json));
      assert.strictEqual(F.list().length, 2, '重複しない');
      F.clear();
      var json2 = JSON.parse(store.exportJSON());
      assert.ok(!('flags' in json2), '0件のときは書かない');

      // ---- 表示の部品 ----
      assert.strictEqual(F.suitText('As7h2c'), 'A♠7♥2♣');
      var box0 = F.boxHtml({ kind: 'memo', ref: 'zz' });
      assert.ok(box0.indexOf('data-act="flag"') >= 0 && box0.indexOf('調べたら違った') >= 0 && box0.indexOf('記録しました') < 0);
      F.add({ at: '2026-11-05T00:00:00.000Z', kind: 'memo', ref: 'zz', shown: '1', note: 'メモ"<b>' });
      var box1 = F.boxHtml({ kind: 'memo', ref: 'zz' });
      assert.ok(box1.indexOf('記録しました') >= 0 && box1.indexOf('調べた値やメモ（任意）') >= 0 && box1.indexOf('data-act="flag"') < 0, '記録済みなら状態を出す');
      assert.ok(box1.indexOf('<b>') < 0 && box1.indexOf('&lt;b&gt;') >= 0, 'メモはエスケープ');
    } finally {
      try { require(path.join(APP, 'js', 'flags.js')).clear(); } catch (e) { /* 何もしない */ }
      if (lsDesc) Object.defineProperty(root, 'localStorage', lsDesc); else delete root.localStorage;
    }
  }
};
