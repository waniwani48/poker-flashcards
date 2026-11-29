// premise-drill: PD.notes（講座ノートの復号と保持）。js/notes.enc.js の PD.notesEnc を WebCrypto で開く。
//   available() / count() / unlock(pass) → Promise<boolean> / restore() → Promise<boolean> /
//   isUnlocked() / list() / get(id) / lock()
// 鍵の導出：PBKDF2-SHA256（iter・salt は PD.notesEnc）。暗号：AES-256-GCM。導出した鍵（生32バイトの base64）だけを
// localStorage の pd_notes_key_v1 に保存する。合言葉そのものは保存しない。例外は外に出さない（false を返す）。
// 合言葉は前後の空白を除き小文字にそろえてから使う（tools/build-notes.js と同じ正規化）。
// ブラウザは self.crypto.subtle、Node のテストは require('crypto').webcrypto。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

PD.notes = (function () {
  'use strict';

  var KEY = 'pd_notes_key_v1';
  var articles = null; // 復号済みの記事配列。未解錠は null
  var lastRaw = null;  // 解錠直後の鍵（保存できない環境でも、同じ鍵で作った別の暗号文を開くため）

  function enc() { return PD.notesEnc || null; }

  function subtle() {
    var c = root.crypto;
    if (c && c.subtle) return c.subtle;
    try {
      /* global require */
      if (typeof require === 'function') { var w = require('crypto').webcrypto; if (w && w.subtle) return w.subtle; }
    } catch (e) { /* 無ければ null */ }
    return null;
  }

  function normalizePass(p) { return String(p == null ? '' : p).trim().toLowerCase(); }

  function b64ToBytes(s) {
    if (typeof atob === 'function') {
      var bin = atob(s);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(s, 'base64'));
  }

  function bytesToB64(u8) {
    if (typeof btoa === 'function') {
      var s = '';
      for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
      return btoa(s);
    }
    return Buffer.from(u8).toString('base64');
  }

  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function saveKey(b64) { try { var s = store(); if (s) s.setItem(KEY, b64); } catch (e) { /* 保存できなくても解錠は有効 */ } }
  function loadKey() { try { var s = store(); return s ? s.getItem(KEY) : null; } catch (e) { return null; } }
  function clearKey() { try { var s = store(); if (s) s.removeItem(KEY); } catch (e) { /* 何もしない */ } }

  /** 生の鍵バイト → 記事配列。合わなければ例外 */
  function decryptWith(raw, e) {
    var sb = subtle();
    return sb.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']).then(function (k) {
      return sb.decrypt({ name: 'AES-GCM', iv: b64ToBytes(e.iv) }, k, b64ToBytes(e.ct));
    }).then(function (buf) {
      var arr = JSON.parse(new TextDecoder('utf-8').decode(buf));
      if (!Array.isArray(arr)) throw new Error('bad payload');
      return arr;
    });
  }

  function available() { var e = enc(); return !!(e && e.ct && e.salt && e.iv); }
  function count() { var e = enc(); return e && typeof e.count === 'number' ? e.count : 0; }

  function unlock(passphrase) {
    return Promise.resolve().then(function () {
      var e = enc();
      var sb = subtle();
      if (!available() || !sb) return false;
      var pass = normalizePass(passphrase);
      if (!pass) return false;
      var raw;
      return sb.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']).then(function (base) {
        return sb.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64ToBytes(e.salt), iterations: e.iter }, base, 256);
      }).then(function (bits) {
        raw = new Uint8Array(bits);
        return decryptWith(raw, e);
      }).then(function (arr) {
        articles = arr;
        lastRaw = raw;
        saveKey(bytesToB64(raw));
        return true;
      });
    }).catch(function () { return false; });
  }

  function restore() {
    return Promise.resolve().then(function () {
      var e = enc();
      var saved = loadKey();
      if (!saved || !available() || !subtle()) return false;
      return Promise.resolve().then(function () { return decryptWith(b64ToBytes(saved), e); }).then(function (arr) {
        articles = arr;
        return true;
      }).catch(function () {
        clearKey(); // 暗号文が作り直された等で合わない
        return false;
      });
    }).catch(function () { return false; });
  }

  function isUnlocked() { return articles !== null; }

  function list() {
    if (!articles) return [];
    return articles.map(function (a) { return { id: a.id, title: a.title, summary: a.summary }; });
  }

  function get(id) {
    if (!articles) return null;
    for (var i = 0; i < articles.length; i++) if (articles[i].id === id) return articles[i];
    return null;
  }

  /**
   * 同じ鍵（同じ salt・iter）で作った別の暗号文 { iv, ct } を開いて JSON を返す。保存済みの鍵、無ければ解錠直後の鍵を使う。
   * 鍵が無い・合わないときは Promise が拒否される（保存済みの鍵は消さない）
   */
  function decryptOther(e) {
    return Promise.resolve().then(function () {
      var sb = subtle();
      if (!sb || !e || !e.iv || !e.ct) throw new Error('unavailable');
      var saved = loadKey();
      var raw = saved ? b64ToBytes(saved) : lastRaw;
      if (!raw) throw new Error('no key');
      return sb.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']).then(function (k) {
        return sb.decrypt({ name: 'AES-GCM', iv: b64ToBytes(e.iv) }, k, b64ToBytes(e.ct));
      });
    }).then(function (buf) { return JSON.parse(new TextDecoder('utf-8').decode(buf)); });
  }

  function lock() { articles = null; lastRaw = null; clearKey(); }

  return {
    KEY: KEY,
    available: available, count: count, unlock: unlock, restore: restore,
    isUnlocked: isUnlocked, list: list, get: get, lock: lock, decryptOther: decryptOther
  };
})();

if (typeof module !== 'undefined') module.exports = PD.notes;
