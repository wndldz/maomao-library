/* 猫猫资料库 · 只读扫描与分类索引生成器（不移动、不修改任何原文件） */
const fs = require('fs');
const path = require('path');

const WS = path.join(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, '..', 'data');

const ALLOWED_EXT = new Set([
  'pdf','doc','docx','docm','wps','rtf','txt','md','csv',
  'xls','xlsx','xlsm','et','ppt','pptx','dps','ofd',
  'jpg','jpeg','png','webp','gif','bmp','psd','cdr','svg',
  'mp4','mov','avi','mkv','wmv','flv','m4v','mp3','wav','m4a',
  'zip','rar','7z','dwg','dxf','shp','kml','kmz','mxd','aprx','mapx','tif','tiff','chm'
]);
const JUNK_NAME = /^(~\$|desktop\.ini$|thumbs\.db$|\.)/i;

// 程序/安装/缓存目录：不纳入资料（也不在最终索引中）
const EXCLUDE_DIRS = new Set([
  'jianying_pro','jianyingpro materials','jianyingpro materials',
  'southlidar pro3.0激光点云处理软件','cass_3d基础版v2.1安装包','crack',
  '微软运行库','prerequisite','runtime','vcredist_x86','developplatform',
  'datastoreservice','tilestoreservice','desktopproduct','resource','sde',
  'daohu','bak','南方cass11.0','node_modules','.git','$recycle.bin',
  'system volume information','.history','dumps','images','models',
  'processing','at','records','report','.temp','temp'
]);

// 明确折叠为「资料包」目录的数据/工程目录
const COLLAPSE = [
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/倾斜样例', cat: 'survey', title: '倾斜摄影三维模型样例（OSGB 模型 + 正射影像）', tags: ['倾斜摄影','三维模型','样例数据'] },
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/CASS 3D模型数据', cat: 'survey', title: 'CASS 3D 模型数据（样例）', tags: ['CASS','三维模型','样例数据'] },
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/Production_3_ortho_part_1_1(2)', cat: 'survey', title: '正射影像成果 Production_3_ortho_part_1_1（TIF）', tags: ['正射影像','DOM'] },
  { p: 'E:/PIX4D/2026.11.17', cat: 'survey', title: 'PIX4D 航测工程 · 2026.11.17', tags: ['PIX4D','航测工程','实景三维'] },
  { p: 'E:/PIX4D/下午', cat: 'survey', title: 'PIX4D 航测工程 · 下午场', tags: ['PIX4D','航测工程'] },
  { p: 'E:/PIX4D/低', cat: 'survey', title: 'PIX4D 航测工程 · 低空航线', tags: ['PIX4D','航测工程'] },
  { p: 'E:/SLAM/数据', cat: 'survey', title: 'SLAM 点云项目数据（新建项目261030）', tags: ['SLAM','点云'] },
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/练习数据1/TIF影像', cat: 'survey', title: '练习数据1 · TIF 影像', tags: ['练习数据','影像'] },
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/练习数据1/shp数据', cat: 'survey', title: '练习数据1 · SHP 矢量数据', tags: ['练习数据','SHP'] },
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/练习数据1/mapgis6.x数据', cat: 'survey', title: '练习数据1 · MapGIS 6.x 数据', tags: ['练习数据','MapGIS'] },
  { p: 'C:/Users/Z/Desktop/无人机测绘技术/练习数据1/练习数据1', cat: 'survey', title: '练习数据1 · 原始数据包', tags: ['练习数据'] }
];

const ROOTS = [
  { p: 'C:/Users/Z/Desktop', label: '桌面', depth: 99 },
  { p: 'C:/Users/Z/Documents', label: '文档', depth: 99 },
  { p: 'C:/Users/Z/Downloads', label: '下载', depth: 99 },
  { p: 'C:/Users/Z/OneDrive', label: 'OneDrive', depth: 99 },
  { p: 'C:/Users/Z/WPS Cloud Files/.1506045930/cachedata', label: 'WPS云盘', depth: 99 },
  { p: 'C:/Users/Z/WPSDrive/1506045930/WPS云盘', label: 'WPS云盘', depth: 99 },
  { p: 'D:/', label: 'D盘', depth: 1, filesOnly: true },
  { p: 'D:/画线练习一', label: 'D盘', depth: 99 },
  { p: 'D:/DJI', label: 'D盘', depth: 99 },
  { p: 'D:/pix4d', label: 'D盘', depth: 99 },
  { p: 'E:/Documents', label: 'E盘', depth: 99 },
  { p: 'E:/PIX4D', label: 'E盘', depth: 2 },
  { p: 'E:/SLAM', label: 'E盘', depth: 2 }
];

const KW = {
  survey: {
    strong: ['无人机','测绘','航测','倾斜摄影','倾斜样例','点云','激光雷达','lidar','pix4d','大疆','dji','eps三维','三维测图','摄影测量','正射','空三','低空','gnss','控制测量','cass','arcgis','mapgis','实景三维','巡河','像控','地籍','水准','全站仪','坐标','高程','遥感','三维模型','slam','空镜新媒航测'],
    mid: ['地形','建模','地图','tif','shp','dwg','dxf','航线','分辨率','pix4d','eps','cad','测量','实训报告','课表','等级','点云处理','影像'],
    weak: ['工程','数据','样例','练习','模型','三维','航拍']
  },
  media: {
    strong: ['融媒体','融媒','新闻稿','公众号','推文','校媒','记者团','广播站','新媒体','采编','摄影摄像','短视频','直播','分镜头','出镜','播音','视频号','招生宣传','宣传矩阵','校园媒体','提莫的百宝箱','新闻宣传','宣传片','宣传视频','抖音','微信公众号'],
    mid: ['脚本','剪辑','镜头','排期','选题','爆款','图文','排版','文案','拍摄','摄像','摄影','短视频','运营','主持','配音','字幕','封面','传播','媒体','视频'],
    weak: ['素材','空镜','竖屏','横屏','成片','预告','海报']
  },
  xcb: {
    strong: ['数字媒体系','宣传部','黑板报','团学','学生会','纳新','量化管理','综合素质测评','学生干事','早操','美育','宣传委员','展板','工作大纲','竞选','例会','团员','团支部','评优','个人事迹','学生名单','班委','团支部','部门职责','工作职责','工作总结','工作计划'],
    mid: ['班级','名单','座次','统计','考核','值班','请假','假条','分工','纳新','宣讲',' ppt','总结','计划','通知','方案','细则','评选','申报表','事迹','演讲稿','报名表','测评','课表','出勤','工时'],
    weak: ['大学','学院','学生','活动','班级','风采','记录','表格']
  }
};
const STRONG_W = 6, MID_W = 2.6, WEAK_W = 0.8;
const INCLUDE_THRESHOLD = 5;

const TYPE_LABEL = {
  doc: '文档', docx: '文档', docm: '文档', wps: '文档', rtf: '文档', txt: '文档', md: '文档', pdf: 'PDF', ofd: '文档',
  xls: '表格', xlsx: '表格', xlsm: '表格', csv: '表格', et: '表格',
  ppt: '演示', pptx: '演示', dps: '演示',
  jpg: '图片', jpeg: '图片', png: '图片', webp: '图片', gif: '图片', bmp: '图片', psd: '源文件', cdr: '源文件', svg: '图片',
  mp4: '视频', mov: '视频', avi: '视频', mkv: '视频', wmv: '视频', flv: '视频', m4v: '视频', mp3: '音频', wav: '音频', m4a: '音频',
  zip: '压缩包', rar: '压缩包', '7z': '压缩包',
  dwg: '工程图', dxf: '工程图', shp: 'GIS数据', kml: 'GIS数据', kmz: 'GIS数据', mxd: 'GIS工程', aprx: 'GIS工程', mapx: 'GIS工程', tif: '影像数据', tiff: '影像数据', chm: '手册'
};

function listDir(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; }
}
function statSafe(p) { try { return fs.statSync(p); } catch (e) { return null; } }
function dirStats(dir) {
  let count = 0, size = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const ent of listDir(d)) {
      const full = path.join(d, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) stack.push(full);
      else { const st = statSafe(full); if (st) { count++; size += st.size; } }
    }
  }
  return { count, size };
}

const collapseMap = new Map(COLLAPSE.map(c => [c.p.toLowerCase(), c]));
const files = [];     // raw candidate files
const packages = [];  // folder packages
let scannedFiles = 0;
let scannedDirs = 0;

function walk(root, dir, depth, label) {
  const ents = listDir(dir);
  scannedDirs++;
  for (const ent of ents) {
    const full = path.join(dir, ent.name).replace(/\\/g, '/');
    const lower = full.toLowerCase();
    if (ent.isSymbolicLink()) continue;
    if (ent.isDirectory()) {
      if (EXCLUDE_DIRS.has(ent.name.toLowerCase())) continue;
      if (depth <= 1) continue; // filesOnly root
      const c = collapseMap.get(lower);
      if (c) {
        const st = dirStats(full);
        packages.push({ title: c.title, path: full, cat: c.cat, tags: c.tags, size: st.size, files: st.count, source: label, mtime: (statSafe(full) || {}).mtimeMs || 0 });
        scannedFiles += st.count;
        continue;
      }
      if (depth > 0) walk(root, full, depth - 1, label);
    } else {
      scannedFiles++;
      const ext = path.extname(ent.name).slice(1).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) continue;
      if (JUNK_NAME.test(ent.name)) continue;
      // 明确排除的安装包/无关压缩包
      if (/^(Crack|net4|DotNetFX|微软运行库|vcredist|Prerequisite|Runtime|CASS_3D基础版|MapGIS Desktop|mapgis运行时库|mapgis10操作手册\.rar|mapgis64证书教程|EPS三维测图20180326|Data\.rar)/i.test(ent.name)) continue;
      const st = statSafe(full);
      if (!st || st.size === 0) continue;
      files.push({ path: full, name: ent.name, ext, size: st.size, mtime: st.mtimeMs, source: label });
    }
  }
}

for (const r of ROOTS) {
  const p = r.p.replace(/\/$/, '');
  if (!fs.existsSync(r.p)) continue;
  walk(p, r.p, r.filesOnly ? 0 : (r.depth === 99 ? 60 : r.depth), r.label);
}

// ---------- 分类打分 ----------
function scoreOf(text, kw) {
  const t = text.toLowerCase();
  let s = 0; const hits = [];
  for (const k of kw.strong) if (t.includes(k.toLowerCase())) { s += STRONG_W; hits.push(k); }
  for (const k of kw.mid) if (t.includes(k.toLowerCase())) { s += MID_W; hits.push(k); }
  for (const k of kw.weak) if (t.includes(k.toLowerCase())) { s += WEAK_W; }
  return { s, hits };
}
function categoryOf(f) {
  // 相对路径上下文（最多取最近两级父目录；WPS 缓存目录名是哈希，忽略）
  const parts = f.path.split('/');
  const parents = parts.slice(0, -1).slice(-2).filter(x => !/^[0-9a-f]{20,}$/i.test(x));
  const ctx = (f.name + ' ' + parents.join(' ')).toLowerCase();
  const res = {};
  for (const c of ['survey', 'media', 'xcb']) {
    const r = scoreOf(ctx, KW[c]);
    res[c] = r;
  }
  // 路径位于「无人机测绘技术」目录下：直接视为测绘强相关
  if (/\/desktop\/无人机测绘技术\//i.test(f.path) && !/宣传部|融媒体/.test(f.name)) res.survey.s += 8;
  if (/心理黑板报\//.test(f.path)) res.xcb.s += 8;

  const ranked = Object.entries(res).filter(([, v]) => v.s >= INCLUDE_THRESHOLD).sort((a, b) => b[1].s - a[1].s);
  if (!ranked.length) return null;
  const cats = ranked.map(([k]) => k);
  const primary = ranked[0][0];
  const hits = [];
  for (const [k, v] of ranked) for (const h of v.hits) if (!hits.includes(h)) hits.push(h);
  return { cats, primary, score: ranked[0][1].s, hits: hits.slice(0, 5) };
}

// ---------- 去重（同名文件保留最新，记录副本数） ----------
function normKey(name) {
  const ext = path.extname(name).toLowerCase();
  let base = name.slice(0, name.length - ext.length).toLowerCase();
  let prev;
  do { prev = base; base = base.replace(/\s*[\(（]\s*\d{1,2}\s*[\)）]\s*$/i, '').trim(); } while (base !== prev);
  base = base.replace(/\.(docx?|xlsx?|pptx?|wps|pdf|txt)\d+$/i, '');
  base = base.replace(/[\s_\-]+/g, ' ').trim();
  return base + ext;
}
const seen = new Map();
for (const f of files) {
  const key = normKey(f.name);
  const prev = seen.get(key);
  if (!prev) { f.copies = 1; seen.set(key, f); }
  else { prev.copies++; if (f.mtime > prev.mtime) { f.copies = prev.copies; seen.set(key, f); } }
}
const uniqFiles = [...seen.values()];

const entries = [];
let idc = 0;
function pushEntry(e) {
  entries.push(Object.assign({ id: 'r' + (++idc).toString(36) }, e));
}

const catCount = { survey: 0, media: 0, xcb: 0, other: 0 };
const DOCISH = new Set(['doc','docx','docm','wps','rtf','txt','md','xls','xlsx','xlsm','csv','et','ppt','pptx','dps','pdf','ofd']);
for (const f of uniqFiles) {
  const c = categoryOf(f);
  const parentName = f.path.split('/').slice(-2, -1)[0] || '';
  let cats, primary, tags = [];
  if (c) { cats = c.cats; primary = c.primary; tags = c.hits; }
  else {
    // 未命中关键词的文档类文件：归入「综合资料」，跳过明显的空壳/临时文件
    if (!DOCISH.has(f.ext)) continue;
    if (/^(新建\s|WPS\d|工作簿\d|文档\d|演示文稿\d|未命名|测试|OneDrive 入门|D盘安全清理日志)/i.test(f.name)) continue;
    if (/~\$|^Copy of/i.test(f.name)) continue;
    cats = ['other']; primary = 'other'; tags = [];
  }
  if (!DOCISH.has(f.ext) && primary === 'other') continue;
  // 去重后无意义：其他 里的超小 txt
  for (const ct of cats) catCount[ct] = (catCount[ct] || 0) + 1;
  pushEntry({
    title: f.name.replace(/\.[^.]+$/, ''),
    file: f.name,
    path: f.path,
    ext: f.ext,
    size: f.size,
    mtime: Math.round(f.mtime),
    source: f.source,
    dir: parentName,
    cats,
    primary,
    score: c ? c.score : 0,
    tags,
    copies: f.copies,
    kind: 'file',
    type: TYPE_LABEL[f.ext] || '文件'
  });
}
for (const p of packages) {
  catCount[p.cat] = (catCount[p.cat] || 0) + 1;
  pushEntry({
    title: p.title, file: '', path: p.path, ext: 'folder', size: p.size,
    mtime: Math.round(p.mtime), source: p.source, dir: path.basename(p.path),
    cats: [p.cat], primary: p.cat, tags: p.tags, copies: 1, kind: 'folder',
    type: '资料包', fileCount: p.files
  });
}

entries.sort((a, b) => b.mtime - a.mtime);

fs.mkdirSync(OUT_DIR, { recursive: true });
const lib = {
  generatedAt: new Date().toISOString(),
  stats: { scannedFiles, scannedDirs, indexed: entries.length, beforeDedupe: files.length + packages.length },
  catCount,
  entries
};
fs.writeFileSync(path.join(OUT_DIR, 'library.json'), JSON.stringify(lib), 'utf8');

console.log('scannedFiles=' + scannedFiles, 'scannedDirs=' + scannedDirs);
console.log('candidates=' + files.length, 'afterDedupe=' + uniqFiles.length, 'packages=' + packages.length, 'entries=' + entries.length);
console.log('catCount=' + JSON.stringify(catCount));
for (const c of ['survey', 'media', 'xcb', 'other']) {
  const arr = entries.filter(e => e.cats.includes(c));
  console.log('\n### ' + c + ' (' + arr.length + ')');
  console.log(arr.slice(0, 12).map(e => `  [${e.score || ''}] ${e.title}  <${e.source}>`).join('\n'));
}
