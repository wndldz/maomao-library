/* ============ 猫猫资料库 · 前端逻辑 ============ */
(function () {
  'use strict';

  var CATS = {
    all:    { name: '全部资料', desc: '三个分类加上综合资料，一页看全本机所有已收录的学习与工作资料。' },
    survey: { name: '无人机测绘技术', desc: '无人机航测、倾斜摄影、点云与三维建模、GNSS 控制测量，以及 CASS / ArcGIS / PIX4D / EPS 等软件资料、数据集与工程文件。', color: '#2b6e8f' },
    media:  { name: '融媒体中心', desc: '融媒体中心工作汇报与换届、新闻稿与公众号推文、直播方案与流程、摄影摄像比赛、短视频与新媒体运营策划。', color: '#b8532a' },
    xcb:    { name: '数字媒体系宣传部', desc: '宣传部工作大纲与职责、纳新与竞选、例会与考核、团学活动、黑板报与美育名单、量化管理等资料。', color: '#6a4fa3' },
    other:  { name: '综合资料', desc: '未匹配到三大分类的文档（课程作业、职业规划、简历等），集中收纳，方便之后手动归位。', color: '#6b7280' }
  };
  var CAT_ORDER = ['survey', 'media', 'xcb', 'other'];
  var BADGE_BY_TYPE = {
    '文档': 't-doc', 'PDF': 't-pdf', '表格': 't-xls', '演示': 't-ppt', '图片': 't-img',
    '视频': 't-vid', '音频': 't-aud', '压缩包': 't-zip', '工程图': 't-cad', 'GIS数据': 't-gis',
    'GIS工程': 't-gis', '影像数据': 't-tif', '手册': 't-chm', '资料包': 't-dir', '源文件': 't-src'
  };
  var PAGE = 60, PAGE_STEP = 80;

  var state = {
    lib: null, user: '',
    cat: 'all', type: 'all', source: 'all', q: '',
    sort: 'mtime', view: 'list', limit: PAGE
  };
  var facets = { cats: {}, types: {}, sources: {} };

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
  function badgeClass(e) {
    return BADGE_BY_TYPE[e.type] || 't-other';
  }

  // ---------- 请求封装 ----------
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (opts.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: '响应解析失败' }; });
    });
  }

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  // ---------- 登录 ----------
  function showLogin() {
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    document.title = '登录 · 猫猫资料库';
    setTimeout(function () { var u = $('loginUser'); if (u && !u.value) u.focus(); }, 60);
  }
  function showApp(user) {
    state.user = user || '管理员';
    $('userName').textContent = state.user;
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    document.title = '猫猫资料库';
  }

  $('loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var u = $('loginUser').value.trim();
    var p = $('loginPass').value;
    var err = $('loginErr');
    if (!u || !p) { err.textContent = '请填写账号和密码。'; return; }
    var btn = $('loginBtn');
    btn.disabled = true; btn.textContent = '验证中…'; err.textContent = '';
    api('/api/login', { method: 'POST', body: { username: u, password: p } }).then(function (res) {
      btn.disabled = false; btn.textContent = '进入资料库';
      if (res && res.ok) {
        $('loginPass').value = '';
        showApp(res.user);
        return loadLibrary();
      }
      err.textContent = (res && res.error) || '登录失败，请重试。';
      var card = document.querySelector('.login-card');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
    }).catch(function () {
      btn.disabled = false; btn.textContent = '进入资料库';
      err.textContent = '无法连接本地服务，请确认通过「猫猫资料库.lnk」启动。';
    });
  });
  $('togglePass').addEventListener('click', function () {
    var inp = $('loginPass');
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    this.textContent = show ? '隐藏' : '显示';
  });
  $('logoutBtn').addEventListener('click', function () {
    api('/api/logout', { method: 'POST' }).then(function () { showLogin(); });
  });

  // ---------- 数据加载 ----------
  function loadLibrary() {
    return api('/api/library').then(function (lib) {
      if (!lib || !lib.entries) {
        if (lib && /未登录/.test(lib.error || '')) { showLogin(); return; }
        toast((lib && lib.error) || '资料索引加载失败', true);
        return;
      }
      state.lib = lib;
      computeFacets();
      renderAll();
    });
  }
  function computeFacets() {
    facets = { cats: {}, types: {}, sources: {} };
    state.lib.entries.forEach(function (e) {
      (e.cats || []).forEach(function (c) { facets.cats[c] = (facets.cats[c] || 0) + 1; });
      facets.types[e.type] = (facets.types[e.type] || 0) + 1;
      facets.sources[e.source] = (facets.sources[e.source] || 0) + 1;
    });
  }

  // ---------- 过滤 / 排序 ----------
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var tokens = q ? q.split(/\s+/) : [];
    var out = state.lib.entries.filter(function (e) {
      if (state.cat !== 'all' && !(e.cats && e.cats.indexOf(state.cat) > -1)) return false;
      if (state.type !== 'all' && e.type !== state.type) return false;
      if (state.source !== 'all' && e.source !== state.source) return false;
      if (tokens.length) {
        var hay = (e.title + ' ' + (e.file || '') + ' ' + e.path + ' ' + e.type + ' ' + e.source + ' ' + (e.tags || []).join(' ')).toLowerCase();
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
    var counts = { all: state.lib.entries.length };
    var html = '';
    html += sideItem('全部资料', counts.all, state.cat === 'all', '#1e1c19');
    CAT_ORDER.forEach(function (c) {
      html += sideItem(CATS[c].name, facets.cats[c] || 0, state.cat === c, CATS[c].color);
    });
    $('catNav').innerHTML = html;

    var types = Object.keys(facets.types).sort(function (a, b) { return facets.types[b] - facets.types[a]; });
    var th = sideItem('全部类型', state.lib.entries.length, state.type === 'all', '');
    types.forEach(function (t) { th += sideItem(t, facets.types[t], state.type === t, ''); });
    $('typeNav').innerHTML = th;

    var srcOrder = ['桌面', 'WPS云盘', 'OneDrive', 'D盘', 'E盘', '文档', '下载'];
    var srcs = Object.keys(facets.sources).sort(function (a, b) {
      var ia = srcOrder.indexOf(a), ib = srcOrder.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    var sh = sideItem('全部来源', state.lib.entries.length, state.source === 'all', '');
    srcs.forEach(function (s) { sh += sideItem(s, facets.sources[s], state.source === s, ''); });
    $('sourceNav').innerHTML = sh;

    // 移动端分类横条
    var mh = '';
    ['all'].concat(CAT_ORDER).forEach(function (c) {
      var n = c === 'all' ? counts.all : (facets.cats[c] || 0);
      mh += '<button class="mcat' + (state.cat === c ? ' active' : '') + '" data-mcat="' + c + '">' + esc(CATS[c].name) + '<span class="num">' + n + '</span></button>';
    });
    $('mobileCats').innerHTML = mh;

    // 侧栏统计
    var st = state.lib.stats || {};
    var merged = Math.max(0, (st.beforeDedupe || 0) - (st.indexed || 0));
    $('sideNote').innerHTML =
      '本次扫描 <b>' + (st.scannedFiles || 0).toLocaleString() + '</b> 个文件<br>' +
      '收录 <b>' + (st.indexed || state.lib.entries.length) + '</b> 条资料 · 合并同名 <b>' + merged + '</b> 条<div class="sep"></div>' +
      '索引生成于 ' + esc(fdate(new Date(state.lib.generatedAt || Date.now()).getTime())) + '<br>' +
      '原文件保持原位，只读索引。';
  }

  function renderHead() {
    var c = CATS[state.cat];
    $('catTitle').textContent = c.name;
    if (state.cat === 'all') {
      $('catDesc').textContent = c.desc;
    } else {
      var sub = state.cat === 'other' ? '' : '';
      $('catDesc').textContent = c.desc;
    }
  }

  function renderChips() {
    var chips = [];
    if (state.q.trim()) chips.push({ k: 'q', label: '关键词：' + state.q.trim() });
    if (state.type !== 'all') chips.push({ k: 'type', label: '类型：' + state.type });
    if (state.source !== 'all') chips.push({ k: 'source', label: '来源：' + state.source });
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
    return '<div class="row" data-id="' + e.id + '">' +
      '<div class="badge ' + badgeClass(e) + '" title="' + esc(e.type) + '">' + esc(badgeText(e)) + '</div>' +
      '<div class="row-body">' +
        '<div class="row-title" data-act="open" data-id="' + e.id + '" title="点击用系统默认程序打开">' + esc(e.title) + '</div>' +
        '<div class="row-path" title="' + esc(e.path) + '">' + esc(e.path) + '</div>' +
        '<div class="row-meta">' +
          '<span class="src-pill">' + esc(e.source) + '</span>' +
          '<span class="m">' + esc(typeInfo) + '</span>' +
          '<span class="m">' + esc(fsize(e.size)) + '</span>' +
          '<span class="m">' + esc(fdate(e.mtime)) + '</span>' +
          (e.copies > 1 ? '<span class="m copies" title="索引中另有同名副本，已合并显示">含 ' + e.copies + ' 个副本</span>' : '') +
          tags +
        '</div>' +
      '</div>' +
      '<div class="row-actions">' +
        '<button class="act-open" data-act="open" data-id="' + e.id + '">打开</button>' +
        '<button class="act-ico" data-act="reveal" data-id="' + e.id + '" title="在资源管理器中定位">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>' +
        '</button>' +
        '<button class="act-ico" data-act="copy" data-id="' + e.id + '" title="复制完整路径">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>' +
        '</button>' +
      '</div>' +
    '</div>';
  }

  var currentList = [];
  function renderList() {
    var list = filtered();
    currentList = list;
    var box = $('list');
    var total = list.length;

    // 结果概览
    var meta = '共 ' + total + ' 条资料';
    if (state.q.trim() || state.type !== 'all' || state.source !== 'all') meta = '筛选出 ' + total + ' 条资料（共 ' + state.lib.entries.length + ' 条）';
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
    if (rest > 0) {
      $('moreWrap').classList.remove('hidden');
      $('moreBtn').textContent = '加载更多（还有 ' + rest + ' 条）';
    } else {
      $('moreWrap').classList.add('hidden');
    }
  }

  function renderAll() {
    buildSidebars();
    renderHead();
    renderChips();
    renderList();
  }

  // ---------- 交互事件 ----------
  function resetLimit() { state.limit = PAGE; }

  document.getElementById('catNav').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-nav]'); if (!b) return;
    var nodes = Array.prototype.slice.call(this.children);
    var i = nodes.indexOf(b);
    state.cat = i <= 0 ? 'all' : CAT_ORDER[i - 1];
    resetLimit(); renderAll();
  });
  $('typeNav').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-nav]'); if (!b) return;
    var nodes = Array.prototype.slice.call(this.children);
    var i = nodes.indexOf(b);
    state.type = i <= 0 ? 'all' : b.querySelector('.label').textContent;
    resetLimit(); renderAll();
  });
  $('sourceNav').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-nav]'); if (!b) return;
    var nodes = Array.prototype.slice.call(this.children);
    var i = nodes.indexOf(b);
    state.source = i <= 0 ? 'all' : b.querySelector('.label').textContent;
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
    searchTimer = setTimeout(function () {
      state.q = v;
      resetLimit();
      renderChips(); renderList();
    }, 130);
  });
  $('search').addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { this.value = ''; state.q = ''; resetLimit(); renderChips(); renderList(); this.blur(); }
  });

  $('chips').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-chip]'); if (!b) return;
    var k = b.getAttribute('data-chip');
    if (k === 'all') {
      state.q = ''; state.type = 'all'; state.source = 'all'; $('search').value = '';
    } else if (k === 'q') { state.q = ''; $('search').value = ''; }
    else if (k === 'type') state.type = 'all';
    else if (k === 'source') state.source = 'all';
    resetLimit(); renderAll();
  });
  $('emptyReset').addEventListener('click', function () {
    state.q = ''; state.type = 'all'; state.source = 'all'; $('search').value = '';
    resetLimit(); renderAll();
  });

  $('sortSel').addEventListener('change', function () {
    state.sort = this.value; resetLimit(); renderList();
  });
  document.querySelector('.view-toggle').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-view]'); if (!b) return;
    state.view = b.getAttribute('data-view');
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('active', x === b); });
    renderList();
  });

  $('moreBtn').addEventListener('click', function () {
    state.limit += PAGE_STEP;
    renderList();
  });

  $('list').addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]'); if (!el) return;
    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');
    var entry = null;
    for (var i = 0; i < currentList.length; i++) if (currentList[i].id === id) { entry = currentList[i]; break; }
    if (!entry) return;

    if (act === 'copy') {
      var text = entry.path;
      var done = function () { toast('已复制完整路径'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
      } else { fallbackCopy(text); done(); }
      return;
    }
    api('/api/open', { method: 'POST', body: { id: id, action: act } }).then(function (res) {
      if (res && res.ok) {
        toast(act === 'reveal' ? '已在资源管理器中定位该文件' : '已调用系统默认程序打开');
      } else {
        toast((res && res.error) || '打开失败：文件可能已被移动', true);
      }
    }).catch(function () { toast('请求失败：本地服务未响应', true); });
  });

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  // 快捷键：/ 聚焦搜索
  document.addEventListener('keydown', function (ev) {
    if ($('appView').classList.contains('hidden')) return;
    var tag = (ev.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (ev.key === '/' && !typing) { ev.preventDefault(); $('search').focus(); }
  });

  // ---------- 启动 ----------
  api('/api/session').then(function (res) {
    if (res && res.authed) {
      showApp(res.user);
      loadLibrary();
    } else {
      showLogin();
    }
  }).catch(function () { showLogin(); });
})();
