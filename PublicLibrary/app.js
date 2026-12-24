/* ============ 猫猫资料库 · 公开版（静态目录，无登录、无本机文件操作） ============ */
(function () {
  'use strict';

  var DATA = window.LIB_DATA || { entries: [], catCount: {}, typeCount: {}, stats: {} };
  var CATS = {
    all:    { name: '全部资料', desc: '无人机测绘技术、融媒体中心、数字媒体系宣传部三个分类的公开学习与工作资料目录。' },
    survey: { name: '无人机测绘技术', desc: '无人机航测、倾斜摄影、点云与三维建模、GNSS 控制测量，以及 CASS / ArcGIS / PIX4D / EPS 等软件资料、数据集与工程文件。', color: '#2b6e8f' },
    media:  { name: '融媒体中心', desc: '融媒体中心工作汇报与换届、新闻稿与公众号推文、直播方案与流程、短视频与新媒体运营策划。', color: '#b8532a' },
    xcb:    { name: '数字媒体系宣传部', desc: '宣传部工作大纲与职责、纳新与竞选、团学活动、宣传策划与制度细则等资料。', color: '#6a4fa3' }
  };
  var CAT_ORDER = ['survey', 'media', 'xcb'];
  var BADGE_BY_TYPE = {
    '文档': 't-doc', 'PDF': 't-pdf', '表格': 't-xls', '演示': 't-ppt', '图片': 't-img',
    '视频': 't-vid', '音频': 't-aud', '压缩包': 't-zip', '工程图': 't-cad', 'GIS数据': 't-gis',
    'GIS工程': 't-gis', '影像数据': 't-tif', '手册': 't-chm', '资料包': 't-dir', '源文件': 't-src'
  };
  var PAGE = 60, PAGE_STEP = 80;
  var SHARE_CODE = 'TKHB6O47PC'; // 与部署链接里的 sharecode 保持一致
  var OFFICE_EXT = { docx: 1, xlsx: 1, pptx: 1 };
  function officeUrl(e) {
    var src = location.origin + '/' + e.file + '?sharecode=' + SHARE_CODE;
    return 'https://view.officeapps.live.com/op/view.aspx?src=' + encodeURIComponent(src);
  }

  var state = { cat: 'all', type: 'all', q: '', sort: 'mtime', view: 'list', limit: PAGE };
  var facets = { cats: {}, types: {} };
  var currentList = [];

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function fdate(ms) {
    var d = new Date(ms);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function fsize(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
    return (bytes / 1073741824).toFixed(2) + ' GB';
  }
  function badgeText(e) {
    if (e.kind === 'folder') return 'DIR';
    return String(e.ext || '').toUpperCase().slice(0, 4) || 'FILE';
  }
  function badgeClass(e) { return BADGE_BY_TYPE[e.type] || 't-other'; }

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
    var out = DATA.entries.filter(function (e) {
      if (state.cat !== 'all' && !(e.cats && e.cats.indexOf(state.cat) > -1)) return false;
      if (state.type !== 'all' && e.type !== state.type) return false;
      if (tokens.length) {
        var hay = (e.title + ' ' + e.type + ' ' + (e.tags || []).join(' ')).toLowerCase();
        for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) === -1) return false;
      }
      return true;
    });
    if (state.sort === 'name') out.sort(function (a, b) { return a.title.localeCompare(b.title, 'zh-Hans-CN'); });
    else if (state.sort === 'size') out.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
    else out.sort(function (a, b) { return (b.mtime || 0) - (a.mtime || 0); });
    return out;
  }

  function sideItem(label, count, active, color) {
    return '<button class="side-item' + (active ? ' active' : '') + '" data-nav>' +
      (color ? '<span class="dot" style="background:' + color + '"></span>' : '') +
      '<span class="label">' + esc(label) + '</span><span class="num">' + count + '</span></button>';
  }

  function buildSidebars() {
    var total = DATA.entries.length;
    var html = sideItem('全部资料', total, state.cat === 'all', '#1e1c19');
    CAT_ORDER.forEach(function (c) { html += sideItem(CATS[c].name, facets.cats[c] || 0, state.cat === c, CATS[c].color); });
    $('catNav').innerHTML = html;

    var types = Object.keys(facets.types).sort(function (a, b) { return facets.types[b] - facets.types[a]; });
    var th = sideItem('全部类型', total, state.type === 'all', '');
    types.forEach(function (t) { th += sideItem(t, facets.types[t], state.type === t, ''); });
    $('typeNav').innerHTML = th;

    var mh = '';
    ['all'].concat(CAT_ORDER).forEach(function (c) {
      var n = c === 'all' ? total : (facets.cats[c] || 0);
      mh += '<button class="mcat' + (state.cat === c ? ' active' : '') + '" data-mcat="' + c + '">' + esc(CATS[c].name) + '<span class="num">' + n + '</span></button>';
    });
    $('mobileCats').innerHTML = mh;

    var st = DATA.stats || {};
    $('sideNote').innerHTML =
      '公开目录共 <b>' + total + '</b> 条资料<br>' +
      '其中 <b>' + (st.hostedCount || 0) + '</b> 条可在线查看或下载（约 <b>' + (st.hostedMB || 0) + ' MB</b>）<div class="sep"></div>' +
      '已隐藏 <b>' + ((st.omittedSensitive || 0) + (st.omittedOther || 0)) + '</b> 条涉及个人 / 同学隐私或非资料类文档；大型数据集仅展示目录。';
  }

  function renderHead() {
    var c = CATS[state.cat];
    $('catTitle').textContent = c.name;
    $('catDesc').textContent = c.desc;
  }

  function renderChips() {
    var chips = [];
    if (state.q.trim()) chips.push({ k: 'q', label: '关键词：' + state.q.trim() });
    if (state.type !== 'all') chips.push({ k: 'type', label: '类型：' + state.type });
    var box = $('chips');
    if (!chips.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var h = chips.map(function (c) {
      return '<span class="chip">' + esc(c.label) + '<button data-chip="' + c.k + '" title="移除筛选">×</button></span>';
    }).join('');
    h += '<button class="chip clear-all" data-chip="all">清除全部筛选</button>';
    box.innerHTML = h;
    box.classList.remove('hidden');
  }

  function entryHTML(e) {
    var tags = (e.tags || []).slice(0, 2).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    var typeInfo = e.type + (e.kind === 'folder' ? ' · ' + e.fileCount + ' 个文件' : '');
    var actions = '';
    if (e.hosted) {
      if (OFFICE_EXT[e.ext] && e.file) {
        actions += '<a class="act-open" href="' + esc(officeUrl(e)) + '" target="_blank" rel="noopener">查看</a>';
        if (e.preview) actions += '<a class="act-text" href="' + esc(e.preview) + '" target="_blank" rel="noopener" title="纯文字版预览">文字版</a>';
      } else if (e.view === 'page' && e.preview) {
        actions += '<a class="act-open" href="' + esc(e.preview) + '" target="_blank" rel="noopener">查看</a>';
      } else if (e.view === 'pdf' || e.view === 'image') {
        actions += '<a class="act-open" href="' + esc(e.file) + '" target="_blank" rel="noopener">查看</a>';
      }
      actions += '<a class="act-ico" href="' + esc(e.file) + '" download title="下载原文件">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/></svg></a>';
    } else {
      actions = '<span class="pub-only" title="大型资料包 / 数据集，仅展示目录，不提供在线下载">仅目录</span>';
    }
    return '<div class="row">' +
      '<div class="badge ' + badgeClass(e) + '" title="' + esc(e.type) + '">' + esc(badgeText(e)) + '</div>' +
      '<div class="row-body">' +
        '<div class="row-title" title="' + esc(e.title) + '">' + esc(e.title) + '</div>' +
        '<div class="row-meta">' +
          '<span class="m">' + esc(typeInfo) + '</span>' +
          '<span class="m">' + esc(fsize(e.size)) + '</span>' +
          '<span class="m">' + esc(fdate(e.mtime)) + '</span>' +
          tags +
        '</div>' +
      '</div>' +
      '<div class="row-actions">' + actions + '</div>' +
    '</div>';
  }

  function renderList() {
    var list = filtered();
    currentList = list;
    var box = $('list');
    var total = list.length;
    var meta = '共 ' + total + ' 条公开资料';
    if (state.q.trim() || state.type !== 'all') meta = '筛选出 ' + total + ' 条（共 ' + DATA.entries.length + ' 条公开资料）';
    $('resultMeta').textContent = meta;

    box.className = 'list' + (state.view === 'grid' ? ' grid' : '');
    if (!total) {
      box.innerHTML = '';
      $('emptyState').classList.remove('hidden');
      $('moreWrap').classList.add('hidden');
      return;
    }
    $('emptyState').classList.add('hidden');
    var slice = list.slice(0, state.limit);
    box.innerHTML = slice.map(entryHTML).join('');
    var rest = total - slice.length;
    if (rest > 0) { $('moreWrap').classList.remove('hidden'); $('moreBtn').textContent = '加载更多（还有 ' + rest + ' 条）'; }
    else $('moreWrap').classList.add('hidden');
  }

  function renderAll() { buildSidebars(); renderHead(); renderChips(); renderList(); }
  function resetLimit() { state.limit = PAGE; }

  $('catNav').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-nav]'); if (!b) return;
    var i = Array.prototype.indexOf.call(this.children, b);
    state.cat = i <= 0 ? 'all' : CAT_ORDER[i - 1];
    resetLimit(); renderAll();
  });
  $('typeNav').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-nav]'); if (!b) return;
    var i = Array.prototype.indexOf.call(this.children, b);
    state.type = i <= 0 ? 'all' : b.querySelector('.label').textContent;
    resetLimit(); renderAll();
  });
  $('mobileCats').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-mcat]'); if (!b) return;
    state.cat = b.getAttribute('data-mcat');
    resetLimit(); renderAll();
  });

  var searchTimer = null;
  $('search').addEventListener('input', function () {
    var v = this.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { state.q = v; resetLimit(); renderChips(); renderList(); }, 130);
  });
  $('search').addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { this.value = ''; state.q = ''; resetLimit(); renderChips(); renderList(); this.blur(); }
  });
  $('chips').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-chip]'); if (!b) return;
    var k = b.getAttribute('data-chip');
    if (k === 'all') { state.q = ''; state.type = 'all'; $('search').value = ''; }
    else if (k === 'q') { state.q = ''; $('search').value = ''; }
    else if (k === 'type') state.type = 'all';
    resetLimit(); renderAll();
  });
  $('emptyReset').addEventListener('click', function () {
    state.q = ''; state.type = 'all'; $('search').value = '';
    resetLimit(); renderAll();
  });
  $('sortSel').addEventListener('change', function () { state.sort = this.value; resetLimit(); renderList(); });
  document.querySelector('.view-toggle').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-view]'); if (!b) return;
    state.view = b.getAttribute('data-view');
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('active', x === b); });
    renderList();
  });
  $('moreBtn').addEventListener('click', function () { state.limit += PAGE_STEP; renderList(); });

  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (ev.key === '/' && !typing) { ev.preventDefault(); $('search').focus(); }
  });

  computeFacets();
  renderAll();
})();
