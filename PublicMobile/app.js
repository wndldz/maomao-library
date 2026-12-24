/* ============ 猫猫资料库 · 手机版（PWA，静态目录，无登录） ============ */
(function () {
  'use strict';

  var DATA = window.LIB_DATA || { entries: [], stats: {} };
  var CATS = {
    all:    { name: '全部' },
    survey: { name: '无人机测绘技术' },
    media:  { name: '融媒体中心' },
    xcb:    { name: '数字媒体系宣传部' }
  };
  var CAT_ORDER = ['survey', 'media', 'xcb'];
  var BADGE = {
    '文档': 't-doc', 'PDF': 't-pdf', '表格': 't-xls', '演示': 't-ppt', '图片': 't-img',
    '视频': 't-vid', '音频': 't-aud', '压缩包': 't-zip', '工程图': 't-cad', 'GIS数据': 't-gis',
    'GIS工程': 't-gis', '影像数据': 't-tif', '手册': 't-chm', '资料包': 't-dir', '源文件': 't-src'
  };
  var PAGE = 40, STEP = 60;
  var state = { cat: 'all', type: 'all', q: '', limit: PAGE };
  var facets = { cats: {}, types: {} };

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function fdate(ms) { var d = new Date(ms), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function fsize(b) {
    if (!b && b !== 0) return '';
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
    if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
    return (b / 1073741824).toFixed(2) + ' GB';
  }
  function badgeText(e) { return e.kind === 'folder' ? 'DIR' : (String(e.ext || '').toUpperCase().slice(0, 4) || 'FILE'); }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function computeFacets() {
    facets = { cats: {}, types: {} };
    DATA.entries.forEach(function (e) {
      (e.cats || []).forEach(function (c) { facets.cats[c] = (facets.cats[c] || 0) + 1; });
      facets.types[e.type] = (facets.types[e.type] || 0) + 1;
    });
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var tokens = q ? q.split(/\s+/) : [];
    return DATA.entries.filter(function (e) {
      if (state.cat !== 'all' && (e.cats || []).indexOf(state.cat) === -1) return false;
      if (state.type !== 'all' && e.type !== state.type) return false;
      if (tokens.length) {
        var hay = (e.title + ' ' + e.type + ' ' + (e.tags || []).join(' ')).toLowerCase();
        for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) === -1) return false;
      }
      return true;
    }).sort(function (a, b) { return (b.mtime || 0) - (a.mtime || 0); });
  }

  function renderTabs() {
    var total = DATA.entries.length, h = '';
    ['all'].concat(CAT_ORDER).forEach(function (c) {
      var n = c === 'all' ? total : (facets.cats[c] || 0);
      h += '<button class="tab' + (state.cat === c ? ' active' : '') + '" data-cat="' + c + '">' + esc(CATS[c].name) + '<span class="num">' + n + '</span></button>';
    });
    $('catTabs').innerHTML = h;

    var types = Object.keys(facets.types).sort(function (a, b) { return facets.types[b] - facets.types[a]; });
    var th = '<button class="tab' + (state.type === 'all' ? ' active' : '') + '" data-type="all">全部类型<span class="num">' + total + '</span></button>';
    types.forEach(function (t) {
      th += '<button class="tab' + (state.type === t ? ' active' : '') + '" data-type="' + esc(t) + '">' + esc(t) + '<span class="num">' + facets.types[t] + '</span></button>';
    });
    $('typeTabs').innerHTML = th;
  }

  function renderChips() {
    var chips = [];
    if (state.q.trim()) chips.push({ k: 'q', label: '关键词：' + state.q.trim() });
    if (state.type !== 'all') chips.push({ k: 'type', label: '类型：' + state.type });
    var box = $('chips');
    if (!chips.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var h = chips.map(function (c) { return '<span class="chip">' + esc(c.label) + '<button data-chip="' + c.k + '">×</button></span>'; }).join('');
    h += '<button class="chip clear-all" data-chip="all">清除全部筛选</button>';
    box.innerHTML = h; box.classList.remove('hidden');
  }

  function cardHTML(e) {
    var tags = (e.tags || []).slice(0, 2).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    var typeInfo = e.type + (e.kind === 'folder' ? ' · ' + e.fileCount + ' 个文件' : '');
    var actions = '';
    if (e.hosted) {
      if (OFFICE_EXT[e.ext] && e.file) {
        actions += '<a class="btn-view" href="' + esc(officeUrl(e)) + '" target="_blank" rel="noopener">查看</a>';
        if (e.preview) actions += '<a class="btn-dl" href="' + esc(e.preview) + '">文字版</a>';
      } else if (e.view === 'page' && e.preview) {
        actions += '<a class="btn-view" href="' + esc(e.preview) + '">查看</a>';
      } else if (e.view === 'pdf' || e.view === 'image') {
        actions += '<a class="btn-view" href="' + esc(e.file) + '" target="_blank" rel="noopener">查看</a>';
      }
      actions += '<a class="btn-dl" href="' + esc(e.file) + '" download>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/></svg>下载</a>';
    } else {
      actions = '<span class="only">仅目录 · 大型资料/数据集</span>';
    }
    return '<div class="card">' +
      '<div class="card-top">' +
        '<span class="badge ' + (BADGE[e.type] || 't-other') + '">' + esc(badgeText(e)) + '</span>' +
        '<div class="card-body">' +
          '<div class="card-title">' + esc(e.title) + '</div>' +
          '<div class="card-meta"><span>' + esc(typeInfo) + '</span><span>' + esc(fsize(e.size)) + '</span><span>' + esc(fdate(e.mtime)) + '</span>' + tags + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="card-actions">' + actions + '</div>' +
    '</div>';
  }

  function renderList() {
    var list = filtered();
    var total = list.length;
    var meta = '共 ' + total + ' 条公开资料';
    if (state.q.trim() || state.type !== 'all' || state.cat !== 'all') meta = '筛选出 ' + total + ' 条 · 公开资料共 ' + DATA.entries.length + ' 条';
    $('resultMeta').textContent = meta;

    if (!total) {
      $('list').innerHTML = '';
      $('emptyState').classList.remove('hidden');
      $('moreWrap').classList.add('hidden');
      return;
    }
    $('emptyState').classList.add('hidden');
    var slice = list.slice(0, state.limit);
    $('list').innerHTML = slice.map(cardHTML).join('');
    var rest = total - slice.length;
    if (rest > 0) { $('moreWrap').classList.remove('hidden'); $('moreBtn').textContent = '加载更多（还有 ' + rest + ' 条）'; }
    else $('moreWrap').classList.add('hidden');
  }

  function renderAll() { renderTabs(); renderChips(); renderList(); }

  $('catTabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-cat]'); if (!b) return;
    state.cat = b.getAttribute('data-cat'); state.limit = PAGE; renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  $('typeTabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-type]'); if (!b) return;
    state.type = b.getAttribute('data-type'); state.limit = PAGE; renderAll();
  });
  var t = null;
  $('search').addEventListener('input', function () {
    var v = this.value; clearTimeout(t);
    t = setTimeout(function () { state.q = v; state.limit = PAGE; renderChips(); renderList(); }, 130);
  });
  $('chips').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-chip]'); if (!b) return;
    var k = b.getAttribute('data-chip');
    if (k === 'q' || k === 'all') { state.q = ''; $('search').value = ''; }
    if (k === 'type' || k === 'all') state.type = 'all';
    state.limit = PAGE; renderAll();
  });
  $('emptyReset').addEventListener('click', function () {
    state.q = ''; state.type = 'all'; $('search').value = ''; state.limit = PAGE; renderAll();
  });
  $('moreBtn').addEventListener('click', function () { state.limit += STEP; renderList(); });

  // 分享
  var SHARE_CODE = '7E7CXOFDLW';
  function shareUrl() {
    var u = location.href;
    if (u.indexOf('sharecode=') === -1) u += (u.indexOf('?') === -1 ? '?' : '&') + 'sharecode=' + SHARE_CODE;
    return u;
  }
  var OFFICE_EXT = { docx: 1, xlsx: 1, pptx: 1 };
  function officeUrl(e) {
    var src = location.origin + '/' + e.file + '?sharecode=' + SHARE_CODE;
    return 'https://view.officeapps.live.com/op/view.aspx?src=' + encodeURIComponent(src);
  }
  $('shareBtn').addEventListener('click', function () {
    var url = shareUrl();
    if (navigator.share) {
      navigator.share({ title: '猫猫资料库 · 手机版', text: '无人机测绘 / 融媒体中心 / 数字媒体系宣传部 的资料都在这里', url: url }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('链接已复制，粘贴发给朋友即可'); })
        .catch(function () { toast('复制失败，请手动复制地址栏链接'); });
    } else { toast('请手动复制地址栏链接分享'); }
  });

  // 安装到主屏幕（PWA）
  var deferredPrompt = null;
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  function showInstallBar(html, showBtn) {
    $('installTxt').innerHTML = html;
    $('installGo').style.display = showBtn ? 'inline-flex' : 'none';
    $('installBar').classList.add('show');
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferredPrompt = e;
    showInstallBar('<b>安装「猫猫资料库」到手机桌面</b>像 App 一样全屏打开，无需每次输网址', true);
  });
  window.addEventListener('appinstalled', function () { $('installBar').classList.remove('show'); deferredPrompt = null; toast('已安装到桌面'); });
  $('installGo').addEventListener('click', function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function () { deferredPrompt = null; $('installBar').classList.remove('show'); });
  });
  $('installClose').addEventListener('click', function () {
    $('installBar').classList.remove('show');
    try { sessionStorage.setItem('mm_install_closed', '1'); } catch (e) {}
  });
  if (!standalone && !sessionStorage.getItem('mm_install_closed')) {
    var ua = navigator.userAgent || '';
    if (/MicroMessenger/i.test(ua)) {
      showInstallBar('<b>想装到手机桌面？</b>点右上角「…」→ 在浏览器打开，再用浏览器菜单「添加到主屏幕」', false);
    } else if (/iPhone|iPad|iPod/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) {
      showInstallBar('<b>安装到主屏幕</b>点底部「分享」按钮 → 选择「添加到主屏幕」，即可像 App 一样打开', false);
    }
  }

  // Service Worker（离线壳缓存，失败不影响使用）
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  function start() { computeFacets(); renderAll(); }
  if (window.LIB_DATA && window.LIB_DATA.entries && window.LIB_DATA.entries.length) {
    DATA = window.LIB_DATA;
    start();
  } else {
    // 首次冷启动偶发目录脚本未就绪：自动重试一次
    var sc = document.createElement('script');
    sc.src = 'catalog.js?r=' + Date.now();
    sc.onload = function () {
      if (window.LIB_DATA && window.LIB_DATA.entries) { DATA = window.LIB_DATA; start(); }
      else { document.getElementById('resultMeta').textContent = '数据加载失败，请刷新页面重试'; }
    };
    sc.onerror = function () { document.getElementById('resultMeta').textContent = '数据加载失败，请检查网络后刷新重试'; };
    document.head.appendChild(sc);
  }
})();
