/* 猫猫资料库 · 公开版访问密码门（纯前端校验；静态站无法替代服务端鉴权） */
(function () {
  'use strict';
  var HASH = '4bdd0d5beb2efc2e'; // 访问密码的校验值（轻量哈希，见 mix()）
  var KEY = 'mm_pub_gate';
  var SALT = 'maomao-public-v1:';

  function mix(s) {
    var h1 = 0x811c9dc5 >>> 0, h2 = 0x9e3779b9 >>> 0, i, c, r;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = (h2 + c) >>> 0;
      h2 = Math.imul(h2 ^ (h2 >>> 13), 0x5bd1e995) >>> 0;
      h2 = (h2 ^ (h1 >>> 7)) >>> 0;
    }
    for (r = 0; r < 1000; r++) {
      h1 = Math.imul(h1 ^ (h2 >>> 11) ^ r, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (h1 >>> 9) ^ (r + 0x9e37), 0x5bd1e995) >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }

  function isAuthed() {
    try { return sessionStorage.getItem(KEY) === HASH; } catch (e) { return false; }
  }
  function sync() {
    var g = document.getElementById('gate');
    if (!g) return;
    if (isAuthed()) {
      g.classList.add('gate-hide');
    } else {
      g.classList.remove('gate-hide');
      var inp = document.getElementById('gatePass');
      if (inp) setTimeout(function () { inp.focus(); }, 80);
    }
  }
  function init() {
    var form = document.getElementById('gateForm');
    if (!form) return;
    try { localStorage.removeItem(KEY); } catch (e) {} // 清理旧版永久登录标记
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var inp = document.getElementById('gatePass'), err = document.getElementById('gateErr');
      var v = String(inp.value || '').trim();
      if (!v) { err.textContent = '请输入访问密码'; return; }
      if (mix(SALT + v) === HASH) {
        try { sessionStorage.setItem(KEY, HASH); } catch (e) {}
        err.textContent = ''; inp.value = '';
        sync();
      } else {
        err.textContent = '密码不正确，请重新输入';
        inp.value = ''; inp.focus();
        var card = document.getElementById('gateCard');
        if (card) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); }
      }
    });
    document.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-gate-logout]') : null;
      if (b) {
        ev.preventDefault();
        try { sessionStorage.removeItem(KEY); } catch (e) {}
        location.reload();
      }
    });
    sync();
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
  if (typeof window !== 'undefined') window.MM_GATE = { mix: mix, isAuthed: isAuthed, hash: HASH };
})();
