'use strict';
/*
 * 生成「公开版」资料目录 + 可在线查看的文件：
 *  1) 过滤：只保留 无人机测绘技术 / 融媒体中心 / 数字媒体系宣传部；剔除隐私/同学信息/成绩名单等条目
 *  2) 托管：文档类且 ≤ 20MB 的原文件复制到 PublicLibrary/files/<id>.<ext>
 *  3) 预览：docx / pptx / xlsx / csv / txt 抽取文字生成 PublicLibrary/view/<id>.html；pdf、图片直接浏览器打开
 *  4) 输出 PublicLibrary/catalog.js
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const OFFICE = require('./render-office');

const APP = path.join(__dirname, '..');
const WS = path.join(APP, '..');
const SRC = path.join(APP, 'data', 'library.json');
const OUT_DIR = path.join(WS, 'PublicLibrary');
const FILES_DIR = path.join(OUT_DIR, 'files');
const VIEW_DIR = path.join(OUT_DIR, 'view');
const VIEW_MEDIA_DIR = path.join(OUT_DIR, 'view_media');
// 访问密码门（首页与每个在线预览页共用同一套）
const GATE_JS = fs.readFileSync(path.join(__dirname, 'gate.client.js'), 'utf8');
const GATE_CSS = fs.readFileSync(path.join(__dirname, 'gate.css'), 'utf8');
const GATE_HTML = fs.readFileSync(path.join(__dirname, 'gate.html'), 'utf8').trim();

const MAX_HOST_BYTES = 20 * 1024 * 1024;
const HOST_TYPES = new Set(['文档', '演示', '表格', 'PDF', '图片', '工程图']);

const SENSITIVE = new RegExp([
  '简历','求职','面试','生涯','职业规划','职规赛','个人事迹','情况说明','演讲稿','竞选','报名表','申报表','申请书','思想汇报','心得','鉴定','登记表','审批','志愿','奖学金','助学金','评优','评奖','贫困','资助','贷款','优秀团员','团员','党员','身份证','学号','电话','联系方式','银行卡','微信支付','账单','流水','财务','收支','工资','兼职','收入','提现',
  '成绩','综测','综合素质','测评','名单','花名册','座次','排名','出勤','旷操','早操','工时','违纪','处分','查寝','宿舍','晚归','请假','假条','课表','考试','试卷','答案','模拟','题库','补考','缓考','监考','考务',
  '黑板报','安全','承诺书','心理','班会','团学活动','例会','汇报表','汇总表','统计表','统计','考核','量化','管理细则','早读','晚自习','值班','评语','观察','谈话','清查','资产',
  '成员','学习进度','推荐表','推荐信息','人员','名册','佐证材料',
  '收据','发票','合同','协议','招标','投标','投标书','论文','毕业'
].join('|'));
const NAMES = /张志祥|宋翠翠|卢姿彤|李越|李佳旭|陈俊霖|李圣铎|徐崇志|朱钰|任怡静|宋学文|朱红|樊文花|小轩素材/;
const JUNK_TITLE = /^(?:[0-9a-f]{12,}|\d{1,6})$/i;
const PUBLIC_CATS = ['survey', 'media', 'xcb'];

// ---------- 文本与 HTML 工具 ----------
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function decodeXml(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; } })
    .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(+d); } catch (e) { return m; } })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) {
    try { return new TextDecoder('gbk').decode(buf); } catch (e2) { return buf.toString('utf8'); }
  }
}
function hdate(ms) {
  const d = new Date(ms); const p = n => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function hsize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}

// ---------- 极简 ZIP 读取（docx/xlsx/pptx 本质是 zip） ----------
function readZip(buf) {
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i--) { if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const map = new Map();
  for (let k = 0; k < count; k++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28), extraLen = buf.readUInt16LE(off + 30), cmtLen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    map.set(name, { method, compSize, lho });
    off += 46 + nameLen + extraLen + cmtLen;
  }
  return {
    names: Array.from(map.keys()),
    read(name) {
      const e = map.get(name); if (!e) return null;
      const lh = e.lho; if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) return null;
      const nl = buf.readUInt16LE(lh + 26), el = buf.readUInt16LE(lh + 28);
      const start = lh + 30 + nl + el;
      const data = buf.slice(start, start + e.compSize);
      try { return e.method === 0 ? data : zlib.inflateRawSync(data); } catch (err) { return null; }
    }
  };
}

// ---------- 各格式文字抽取 ----------
function cleanLines(s) {
  return s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function docxText(zip) {
  const xml = zip.read('word/document.xml'); if (!xml) return null;
  let s = xml.toString('utf8');
  s = s.replace(/<w:tab[^>]*\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n');
  s = s.replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, ' ｜ ');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeXml(s);
  s = cleanLines(s);
  return s ? s.slice(0, 60000) : null;
}
function pptxSlides(zip) {
  const slides = zip.names
    .map(n => { const m = n.match(/^ppt\/slides\/slide(\d+)\.xml$/); return m ? { n, idx: +m[1] } : null; })
    .filter(Boolean).sort((a, b) => a.idx - b.idx);
  const out = [];
  for (const sl of slides) {
    const xml = zip.read(sl.n); if (!xml) continue;
    let s = xml.toString('utf8');
    s = s.replace(/<a:br[^>]*\/>/g, '\n').replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, '');
    s = cleanLines(decodeXml(s));
    // 清掉 PPT 模板里夹带的样式标记噪声（如 style.visibilityppt_xppt_y）
    s = s.replace(/(?:style\.visibility|ppt_[xy])+/gi, '').replace(/[ \t]{2,}/g, ' ').trim();
    out.push({ idx: sl.idx, text: s ? s.slice(0, 6000) : '（本页为图片 / 图形内容，无文字）' });
  }
  return out.length ? out : null;
}
function xlsxData(zip) {
  const ssXml = zip.read('xl/sharedStrings.xml');
  const shared = [];
  if (ssXml) {
    const s = ssXml.toString('utf8');
    const re = /<si[^>]*>([\s\S]*?)<\/si>/g; let m;
    while ((m = re.exec(s))) shared.push(cleanLines(decodeXml(m[1].replace(/<[^>]+>/g, ''))));
  }
  const sheetName = zip.names.find(n => /^xl\/worksheets\/sheet1\.xml$/.test(n)) || zip.names.find(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!sheetName) return null;
  const sheet = zip.read(sheetName); if (!sheet) return null;
  const xml = sheet.toString('utf8');
  const rows = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g; let rm;
  while ((rm = rowRe.exec(xml)) && rows.length < 150) {
    const cells = [];
    const cellRe = /<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let cm;
    while ((cm = cellRe.exec(rm[1])) && cells.length < 30) {
      const attrs = cm[1] || '', inner = cm[2] || '';
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1];
      let v = '';
      if (t === 's') {
        const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
        if (vm) v = shared[+vm[1]] || '';
      } else if (t === 'inlineStr') {
        v = decodeXml(inner.replace(/<[^>]+>/g, ''));
      } else {
        const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
        if (vm) v = decodeXml(vm[1]);
      }
      cells.push(cleanLines(v));
    }
    rows.push(cells);
  }
  return rows.length && rows.some(r => r.some(c => c)) ? rows : null;
}
function tableText(zip, ext) {
  if (ext === 'csv' || ext === 'txt') {
    const raw = zip; // 此处传入 Buffer
    const txt = cleanLines(decodeText(raw));
    if (ext === 'txt') return { text: txt.slice(0, 30000) };
    const rows = txt.split('\n').slice(0, 150).map(l => l.split(',').map(c => c.replace(/^"|"$/g, '').trim()));
    return { rows };
  }
  return null;
}

// ---------- 预览页模板 ----------
function viewPage(e, bodyHtml, note) {
  const dl = 'files/' + e.id + '.' + e.ext;
  return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(e.title) + ' · 猫猫资料库公开版</title><link rel="icon" href="../favicon.ico">' +
    '<style>' +
    'body{margin:0;background:#f4f2ec;color:#1e1c19;font-family:"Segoe UI","Microsoft YaHei UI","Microsoft YaHei","PingFang SC",system-ui,sans-serif;line-height:1.75}' +
    '.bar{position:sticky;top:0;background:rgba(255,255,255,.94);backdrop-filter:blur(10px);border-bottom:1px solid #e6e2d8;padding:12px 18px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}' +
    '.bar .logo{width:30px;height:30px;border-radius:9px;background:linear-gradient(145deg,#d3713f,#b84c22);display:inline-flex;align-items:center;justify-content:center;color:#fff}' +
    '.bar .logo svg{width:62%;height:62%}' +
    '.bar .t{font-weight:700;letter-spacing:1px;font-size:14px}.bar .sp{flex:1}' +
    '.btn{display:inline-flex;align-items:center;height:34px;padding:0 14px;border-radius:9px;font-size:13px;text-decoration:none;border:1px solid #e6e2d8;background:#fff;color:#3d3830}' +
    '.btn.primary{background:#1e1c19;color:#fff;border-color:#1e1c19}.btn.primary:hover{background:#c2572b}' +
    '.wrap{max-width:860px;margin:22px auto 60px;padding:0 16px}' +
    '.card{background:#fff;border:1px solid #e6e2d8;border-radius:16px;padding:26px 28px;box-shadow:0 2px 10px rgba(35,28,18,.04)}' +
    'h1{font-size:21px;line-height:1.45;margin:0 0 8px;letter-spacing:.3px}' +
    '.meta{font-size:12.5px;color:#7a7468;margin-bottom:18px}' +
    '.meta span{margin-right:12px}' +
    '.tip{font-size:12px;color:#a39c8e;border-top:1px dashed #e6e2d8;margin-top:22px;padding-top:12px}' +
    '.doc p{margin:0 0 10px;white-space:pre-wrap;word-break:break-word;font-size:14.5px}' +
    '.doc h3{font-size:14px;color:#c2572b;letter-spacing:1px;margin:22px 0 8px;padding-bottom:6px;border-bottom:1px solid #f0ede5}.doc h3:first-child{margin-top:0}' +
    'table{border-collapse:collapse;width:100%;font-size:12.5px}td,th{border:1px solid #e6e2d8;padding:6px 8px;vertical-align:top;word-break:break-word}tr:first-child td{background:#f7f5ef;font-weight:600}' +
    '.pdf{width:100%;height:78vh;border:1px solid #e6e2d8;border-radius:12px;background:#fff}' +
    'img.pic{max-width:100%;border-radius:12px;display:block;margin:0 auto}' +
    '.fallback{color:#7a7468;font-size:14px;background:#f7f5ef;border:1px dashed #e6e2d8;border-radius:12px;padding:18px}' +
    '.doc.rich{font-size:14.5px;line-height:1.8;color:#1e1c19}.doc.rich h1{font-size:22px;margin:18px 0 10px;line-height:1.4}.doc.rich h2{font-size:18px;margin:16px 0 8px}.doc.rich h3{font-size:15.5px;color:#1e1c19;border:0;margin:14px 0 6px;padding:0}.doc.rich h4,.doc.rich h5,.doc.rich h6{font-size:14.5px;margin:12px 0 6px}' +
    '.doc.rich p{margin:0 0 10px;white-space:pre-wrap;word-break:break-word}.doc.rich ul,.doc.rich ol{margin:0 0 10px;padding-left:24px}.doc.rich li{margin:3px 0}' +
    '.doc.rich img{max-width:100%;height:auto;border-radius:8px;display:block;margin:10px auto}' +
    '.doc.rich table{margin:10px 0;font-size:13px}.doc.rich td,.doc.rich th{border:1px solid #ddd8cc;padding:6px 9px;vertical-align:top}' +
    '.doc.rich blockquote{margin:8px 0;padding:6px 12px;border-left:3px solid #e6e2d8;color:#5d574c}' +
    '.xls-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}.xls-tab{border:1px solid #e6e2d8;background:#fff;color:#3d3830;border-radius:8px;padding:6px 12px;font-size:12.5px;cursor:pointer}.xls-tab.on{background:#1e1c19;color:#fff;border-color:#1e1c19}' +
    '.xls-panel{display:none}.xls-panel.on{display:block}.xls-scroll{overflow:auto;max-height:74vh;border:1px solid #e6e2d8;border-radius:10px;background:#fff}' +
    'table.xls{border-collapse:collapse;font-size:12.5px;min-width:100%}table.xls td{border:1px solid #e6e2d8;padding:5px 8px;vertical-align:top;white-space:pre-wrap;word-break:break-word}table.xls tr:first-child td{background:#f7f5ef;font-weight:600}' +
    '.xls-note{font-size:12px;color:#a39c8e;margin-top:8px}' +
    '@media (max-width:600px){.card{padding:16px 12px}}' +
    '@media (max-width:600px){.card{padding:18px 16px}h1{font-size:18px}}' +
    '</style><style>' + GATE_CSS + '</style></head><body>' + GATE_HTML +
    '<div class="bar"><span class="logo"><svg viewBox="0 0 64 64" fill="currentColor"><ellipse cx="32" cy="44" rx="14" ry="11"/><ellipse cx="14" cy="30" rx="6.5" ry="8.5" transform="rotate(-22 14 30)"/><ellipse cx="25" cy="17" rx="6" ry="8"/><ellipse cx="39" cy="17" rx="6" ry="8" transform="rotate(8 39 17)"/><ellipse cx="50" cy="30" rx="6.5" ry="8.5" transform="rotate(22 50 30)"/></svg></span>' +
    '<span class="t">猫猫资料库 · 公开版</span><span class="sp"></span>' +
    '<a class="btn" href="../index.html">← 返回目录</a>' +
    '<a class="btn primary" href="' + dl + '" download>下载原文件</a></div>' +
    '<div class="wrap"><div class="card"><h1>' + esc(e.title) + '</h1>' +
    '<div class="meta"><span>' + esc(e.type) + ' · ' + esc(e.ext.toUpperCase()) + '</span><span>' + esc(hsize(e.size)) + '</span><span>' + esc(hdate(e.mtime)) + '</span></div>' +
    bodyHtml +
    '<div class="tip">' + (note ? esc(note) + ' ' : '') + '在线预览由本机直接渲染原文件生成，排版可能与 WPS / Office 略有差异；需要完全一致的效果请下载原文件打开。</div>' +
    '</div></div><script>\n' + GATE_JS + '\n</script></body></html>\n';
}

async function buildPreview(e, srcPath) {
  const ext = e.ext.toLowerCase();
  try {
    if (ext === 'pdf') return { view: 'pdf', html: null };
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) return { view: 'image', html: null };
    if (ext === 'docx' || ext === 'pptx' || ext === 'xlsx' || ext === 'xls') {
      const buf = fs.readFileSync(srcPath);
      // 1) 优先：本机富预览（mammoth / SheetJS / 自研幻灯片渲染）
      let rich = null;
      try {
        if (ext === 'docx') rich = await OFFICE.renderDocx(buf, e.id);
        else if (ext === 'pptx') rich = OFFICE.renderPptx(buf, e.id, readZip);
        else rich = OFFICE.renderXlsx(buf);
      } catch (err) { rich = null; }
      if (rich && rich.body) {
        // 富预览 HTML 过大（>6MB）时退化为纯文字，避免页面过重
        if (Buffer.byteLength(rich.body) > 6 * 1024 * 1024) {
          rich = null;
        } else {
          return { view: 'page', html: viewPage(e, rich.body, rich.note || ''), assets: rich.assets || [] };
        }
      }
      // 2) 降级：纯文字抽取
      if (ext === 'xls') return { view: 'none', html: null };
      const zip = readZip(buf);
      if (!zip) return { view: 'none', html: null };
      if (ext === 'docx') {
        const t = docxText(zip);
        if (!t) return { view: 'none', html: null };
        const body = '<div class="doc">' + t.split(/\n{2,}/).map(par => '<p>' + esc(par) + '</p>').join('') + '</div>';
        return { view: 'page', html: viewPage(e, body) };
      }
      if (ext === 'pptx') {
        const slides = pptxSlides(zip);
        if (!slides) return { view: 'none', html: null };
        const body = '<div class="doc">' + slides.map(sl => '<h3>第 ' + sl.idx + ' 页</h3><p>' + esc(sl.text) + '</p>').join('') + '</div>';
        return { view: 'page', html: viewPage(e, body) };
      }
      const rows = xlsxData(zip);
      if (!rows) return { view: 'none', html: null };
      const body = '<div class="doc"><table>' + rows.map((r, i) => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table></div>';
      return { view: 'page', html: viewPage(e, body) };
    }
    if (ext === 'csv' || ext === 'txt') {
      const raw = fs.readFileSync(srcPath);
      if (ext === 'txt') {
        const t = tableText(raw, 'txt');
        return { view: 'page', html: viewPage(e, '<div class="doc">' + t.text.split(/\n{2,}/).map(p => '<p>' + esc(p) + '</p>').join('') + '</div>') };
      }
      const d = tableText(raw, 'csv');
      const body = '<div class="doc"><table>' + d.rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table></div>';
      return { view: 'page', html: viewPage(e, body) };
    }
    return { view: 'none', html: null };
  } catch (err) {
    return { view: 'none', html: null };
  }
}

// ---------- 主流程 ----------
async function main() {
  const lib = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  fs.rmSync(FILES_DIR, { recursive: true, force: true });
  fs.rmSync(VIEW_DIR, { recursive: true, force: true });
  fs.rmSync(VIEW_MEDIA_DIR, { recursive: true, force: true });
  fs.mkdirSync(FILES_DIR, { recursive: true });
  fs.mkdirSync(VIEW_DIR, { recursive: true });
  fs.mkdirSync(VIEW_MEDIA_DIR, { recursive: true });

  const kept = [];
  const dropped = { other: 0, sensitive: 0 };
  const hostedList = [];

  for (const e of lib.entries) {
    const cats = (e.cats || []).filter(c => PUBLIC_CATS.indexOf(c) > -1);
    if (!cats.length) { dropped.other++; continue; }
    const title = e.title || '';
    if (SENSITIVE.test(title) || NAMES.test(title) || JUNK_TITLE.test(title)) { dropped.sensitive++; continue; }

    const item = {
      id: e.id, title, ext: e.ext, type: e.type, size: e.size, mtime: e.mtime,
      tags: (e.tags || []).slice(0, 3), cats,
      kind: e.kind || 'file',
      fileCount: e.kind === 'folder' ? e.fileCount : undefined,
      hosted: false, view: 'none'
    };

    // 是否可在线托管（文档类、单文件 ≤ 20MB、原文件存在）
    const canHost = item.kind === 'file' && HOST_TYPES.has(item.type) && item.size <= MAX_HOST_BYTES && fs.existsSync(e.path);
    if (canHost) {
      let buf;
      try { buf = fs.readFileSync(e.path); } catch (err) { buf = null; }
      if (buf && buf.length > 0) {
        const fileName = item.id + '.' + item.ext;
        fs.writeFileSync(path.join(FILES_DIR, fileName), buf);
        const pv = await buildPreview(item, e.path);
        let viewUrl = null;
        if (pv.html) {
          const vName = item.id + '.html';
          fs.writeFileSync(path.join(VIEW_DIR, vName), pv.html, 'utf8');
          viewUrl = 'view/' + vName;
          if (pv.assets && pv.assets.length) {
            const aDir = path.join(VIEW_MEDIA_DIR, item.id);
            fs.mkdirSync(aDir, { recursive: true });
            for (const a of pv.assets) fs.writeFileSync(path.join(aDir, a.name), a.buf);
          }
        }
        item.hosted = true;
        item.file = 'files/' + fileName;
        item.view = pv.view;
        if (viewUrl) item.preview = viewUrl;
        hostedList.push({ id: item.id, ext: item.ext, view: item.view, size: buf.length });
      }
    }
    kept.push(item);
  }
  kept.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));

  const catCount = { all: kept.length, survey: 0, media: 0, xcb: 0 };
  for (const e of kept) for (const c of e.cats) catCount[c]++;
  const typeCount = {};
  for (const e of kept) typeCount[e.type] = (typeCount[e.type] || 0) + 1;
  const hostedBytes = hostedList.reduce((s, x) => s + x.size, 0);

  const data = {
    generatedAt: new Date().toISOString(),
    note: '公开版：剔除个人简历、成绩测评、班级名单、同学信息等隐私文档后，提供资料目录与在线查看/下载。',
    stats: {
      scanned: lib.stats.scannedFiles,
      indexed: lib.entries.length,
      publicCount: kept.length,
      omittedSensitive: dropped.sensitive,
      omittedOther: dropped.other,
      hostedCount: hostedList.length,
      hostedMB: +(hostedBytes / 1048576).toFixed(1)
    },
    catCount, typeCount, entries: kept
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'catalog.js'), 'window.LIB_DATA = ' + JSON.stringify(data) + ';\n', 'utf8');

  console.log('entries=' + lib.entries.length + ' public=' + kept.length + ' (survey ' + catCount.survey + ', media ' + catCount.media + ', xcb ' + catCount.xcb + ')');
  console.log('hosted=' + hostedList.length + ' files, ' + (hostedBytes / 1048576).toFixed(1) + 'MB; views: page=' + hostedList.filter(x => x.view === 'page').length + ' pdf=' + hostedList.filter(x => x.view === 'pdf').length + ' image=' + hostedList.filter(x => x.view === 'image').length + ' downloadOnly=' + hostedList.filter(x => x.view === 'none').length);
  console.log('not hosted (large/dataset): ' + kept.filter(x => !x.hosted).length);
  console.log('preview pages: ' + fs.readdirSync(VIEW_DIR).length + ', files: ' + fs.readdirSync(FILES_DIR).length);
}

main().catch(err => { console.error(err); process.exit(1); });
