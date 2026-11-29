// premise-drill: PD.biasX（偏りカードの取り込み）。js/bias.enc.js の PD.biasEnc を、講座ノートと同じ鍵で開く。
//   available() / isLoaded() / restore() → Promise<boolean> / unload()
// 取り込むと PD.memo.addDeck でデッキとカードが増える（暗記の「今日の分」に出る）。unload() で外す（学習記録は残る）。
// 鍵の読み出しと復号は PD.notes.decryptOther。例外は外に出さない（false を返す）。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

PD.biasX = (function () {
  'use strict';

  var loaded = false;
  var deckId = null;

  function enc() { return PD.biasEnc || null; }
  function available() { var e = enc(); return !!(e && e.ct && e.salt && e.iv); }
  function isLoaded() { return loaded; }

  function valid(p) {
    if (!p || typeof p !== 'object' || !p.deck || typeof p.deck.id !== 'string' || !p.deck.id || !Array.isArray(p.cards) || !p.cards.length) return false;
    var seen = {};
    for (var i = 0; i < p.cards.length; i++) {
      var c = p.cards[i];
      if (!c || typeof c.id !== 'string' || !c.id || seen[c.id]) return false;
      seen[c.id] = true;
      if (typeof c.grp !== 'number' || !Array.isArray(c.opts) || c.opts.length !== 4 || c.opts.indexOf(c.a) < 0) return false;
      if (typeof c.q !== 'string' || !c.q) return false;
    }
    return true;
  }

  function restore() {
    return Promise.resolve().then(function () {
      if (loaded) return true;
      if (!available() || !PD.notes || typeof PD.notes.decryptOther !== 'function' || !PD.memo || typeof PD.memo.addDeck !== 'function') return false;
      return PD.notes.decryptOther(enc()).then(function (p) {
        if (!valid(p)) return false;
        PD.memo.addDeck({ id: p.deck.id, label: p.deck.label }, p.cards);
        deckId = p.deck.id;
        loaded = true;
        return true;
      });
    }).catch(function () { return false; });
  }

  function unload() {
    if (deckId && PD.memo && typeof PD.memo.removeDeck === 'function') PD.memo.removeDeck(deckId);
    deckId = null;
    loaded = false;
  }

  return { available: available, isLoaded: isLoaded, restore: restore, unload: unload };
})();

if (typeof module !== 'undefined') module.exports = PD.biasX;
