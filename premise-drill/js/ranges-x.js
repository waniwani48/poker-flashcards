// premise-drill: PD.rangesX（追加レンジの取り込み）。js/ranges.enc.js の PD.rangesEnc を、講座ノートと同じ鍵で開く。
//   available() / isLoaded() / restore() → Promise<boolean> / unload()
// 取り込むと PD.rangeData[key] に grid が入り、PD.rangeData.situations（同じ配列のまま）に extra:true 付きで足される。
// nodes（場面）は PD.rangeData.nodes に extra:true 付きで足し、handGroups は PD.rangeData.handGroupsX に置いて PD.memo.addHandGroups でカードにする。
// 古い形（nodes／handGroups が無い）でも動く。unload() は足したものだけを取り除く（学習記録には触らない）。鍵の読み出しと復号は PD.notes.decryptOther。例外は外に出さない（false を返す）。
var root = typeof window !== 'undefined' ? window : globalThis;
var PD = root.PD = root.PD || {};

PD.rangesX = (function () {
  'use strict';

  var loaded = false;
  var addedKeys = [];

  function enc() { return PD.rangesEnc || null; }
  function available() { var e = enc(); return !!(e && e.ct && e.salt && e.iv); }
  function isLoaded() { return loaded; }

  function valid(p) {
    if (!p || typeof p !== 'object' || !p.grids || typeof p.grids !== 'object' || !Array.isArray(p.situations)) return false;
    var ok = true;
    Object.keys(p.grids).forEach(function (k) {
      var g = p.grids[k] && p.grids[k].grid;
      if (typeof g !== 'string' || !/^[FCRM]{169}$/.test(g)) ok = false;
    });
    p.situations.forEach(function (s) {
      if (!s || typeof s.id !== 'string' || !s.id || !s.source || s.source.kind !== 'grid' || !p.grids[s.source.key]) ok = false;
    });
    if (p.nodes !== undefined) {
      if (!Array.isArray(p.nodes)) return false;
      p.nodes.forEach(function (n) {
        if (!n || typeof n.id !== 'string' || !n.id || !p.grids[n.states] || n.statesKind !== 'grid' || typeof n.raiseLabel !== 'string') ok = false;
      });
    }
    if (p.handGroups !== undefined) {
      if (!Array.isArray(p.handGroups)) return false;
      p.handGroups.forEach(function (g) {
        if (!g || typeof g.node !== 'string' || typeof g.grp !== 'number' || !Array.isArray(g.hands) || !g.hands.length) ok = false;
      });
    }
    return ok;
  }

  function apply(p) {
    var data = PD.rangeData;
    if (!data) return false;
    if (!Array.isArray(data.situations)) data.situations = [];
    var reg = data.situations;
    Object.keys(p.grids).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(data, k) && addedKeys.indexOf(k) < 0) return; // 既存のレンジは上書きしない
      var g = p.grids[k];
      data[k] = { v: 1, grid: g.grid, updatedAt: g.updatedAt, source: g.source };
      if (addedKeys.indexOf(k) < 0) addedKeys.push(k);
    });
    p.situations.forEach(function (s) {
      for (var i = 0; i < reg.length; i++) if (reg[i].id === s.id) return;
      var e = {};
      Object.keys(s).forEach(function (f) { e[f] = s[f]; });
      e.extra = true;
      reg.push(e);
    });
    if (Array.isArray(p.nodes) && p.nodes.length) {
      if (!Array.isArray(data.nodes)) data.nodes = [];
      p.nodes.forEach(function (n) {
        for (var i = 0; i < data.nodes.length; i++) if (data.nodes[i].id === n.id) return; // 既存の id は上書きしない
        var e = {};
        Object.keys(n).forEach(function (f) { e[f] = n[f]; });
        e.extra = true;
        data.nodes.push(e);
      });
    }
    if (Array.isArray(p.handGroups) && p.handGroups.length) {
      data.handGroupsX = JSON.parse(JSON.stringify(p.handGroups));
      if (PD.memo && typeof PD.memo.addHandGroups === 'function') PD.memo.addHandGroups(data.handGroupsX);
    }
    return true;
  }

  function restore() {
    return Promise.resolve().then(function () {
      if (loaded) return true;
      if (!available() || !PD.notes || typeof PD.notes.decryptOther !== 'function') return false;
      return PD.notes.decryptOther(enc()).then(function (p) {
        if (!valid(p) || !apply(p)) return false;
        loaded = true;
        return true;
      });
    }).catch(function () { return false; });
  }

  function unload() {
    var data = PD.rangeData;
    if (data && Array.isArray(data.situations)) {
      for (var i = data.situations.length - 1; i >= 0; i--) if (data.situations[i] && data.situations[i].extra) data.situations.splice(i, 1);
    }
    if (data && Array.isArray(data.nodes)) {
      for (var j = data.nodes.length - 1; j >= 0; j--) if (data.nodes[j] && data.nodes[j].extra) data.nodes.splice(j, 1);
    }
    if (PD.memo && typeof PD.memo.removeHandGroups === 'function') PD.memo.removeHandGroups();
    if (data) delete data.handGroupsX;
    if (data) addedKeys.forEach(function (k) { delete data[k]; });
    addedKeys = [];
    loaded = false;
  }

  return { available: available, isLoaded: isLoaded, restore: restore, unload: unload };
})();

if (typeof module !== 'undefined') module.exports = PD.rangesX;
