'use strict';
/*
 * 自托管文档预览渲染（不依赖任何外部在线服务）
 *   docx → mammoth 转 HTML（保留标题/列表/表格/图片）
 *   xlsx/xls → SheetJS 转 HTML 表格（多工作表）
 *   pptx → 自研幻灯片渲染（背景、文字框、图片、表格，按 EMU 坐标等比还原）
 * 依赖：mammoth、xlsx、@xmldom/xmldom（见同目录 package.json）
 * 返回：{ body, assets:[{name,buf}], note } 或 null（无法渲染）
 */

const path = require('path');

let mammoth = null, XLSX = null, DOMParser = null;
try { mammoth = require('mammoth'); } catch (e) {}
try { XLSX = require('xlsx'); } catch (e) {}
try { DOMParser = require('@xmldom/xmldom').DOMParser; } catch (e) {}

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ============================== DOCX ============================== */
async function renderDocx(buf, id) {
  if (!mammoth) return null;
  const assets = [];
  let n = 0;
  const opts = {
    convertImage: mammoth.images.imgElement(function (image) {
      return image.read().then(function (b) {
        let ext = (image.contentType || 'image/png').split('/')[1] || 'png';
        ext = ext === 'jpeg' ? 'jpg' : ext.replace(/[^a-z0-9]/gi, '') || 'png';
        n++;
        const name = 'img' + n + '.' + ext;
        assets.push({ name, buf: Buffer.from(b) });
        return { src: '../view_media/' + id + '/' + name };
      });
    })
  };
  const res = await mammoth.convertToHtml({ buffer: buf }, opts);
  let html = res.value || '';
  if (!html.trim()) return null;
  return { body: '<div class="doc rich">' + html + '</div>', assets };
}

/* ============================== XLSX / XLS ============================== */
function renderXlsx(buf) {
  if (!XLSX) return null;
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true, cellText: true });
  if (!wb.SheetNames || !wb.SheetNames.length) return null;
  const MAXR = 400, MAXC = 60;
  let tabs = '', panels = '', count = 0;
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const rows = Math.min(range.e.r + 1, MAXR), cols = Math.min(range.e.c + 1, MAXC);
    const sub = { '!ref': XLSX.utils.encode_range({ s: range.s, e: { r: Math.min(range.e.r, MAXR - 1), c: Math.min(range.e.c, MAXC - 1) } }) };
    if (ws['!merges']) sub['!merges'] = ws['!merges'].filter(m => m.s.r < MAXR && m.s.c < MAXC).map(m => ({ s: { r: m.s.r, c: m.s.c }, e: { r: Math.min(m.e.r, MAXR - 1), c: Math.min(m.e.c, MAXC - 1) } }));
    const tmp = {};
    for (const k in ws) { if (k[0] === '!') continue; const a = XLSX.utils.decode_cell(k); if (a.r < MAXR && a.c < MAXC) tmp[k] = ws[k]; }
    Object.assign(tmp, sub);
    let tbl = XLSX.utils.sheet_to_html(tmp, { editable: false, header: '', footer: '' });
    tbl = tbl.replace(/<table[^>]*>/, '<table class="xls">').replace(/<tbody>/g, '').replace(/<\/tbody>/g, '');
    const trunc = (range.e.r + 1 > MAXR || range.e.c + 1 > MAXC)
      ? '<div class="xls-note">仅显示前 ' + rows + ' 行 / ' + cols + ' 列（共 ' + (range.e.r + 1) + ' 行 / ' + (range.e.c + 1) + ' 列），完整内容请下载原文件。</div>' : '';
    count++;
    tabs += '<button type="button" class="xls-tab' + (count === 1 ? ' on' : '') + '" data-i="' + count + '">' + esc(name) + '</button>';
    panels += '<div class="xls-panel' + (count === 1 ? ' on' : '') + '" data-i="' + count + '"><div class="xls-scroll">' + tbl + '</div>' + trunc + '</div>';
  }
  if (!count) return null;
  const body = '<div class="xls-wrap">' +
    (count > 1 ? '<div class="xls-tabs">' + tabs + '</div>' : '') +
    panels +
    '<script>(function(){var ts=document.querySelectorAll(".xls-tab");for(var i=0;i<ts.length;i++){ts[i].addEventListener("click",function(){var k=this.getAttribute("data-i");var a=document.querySelectorAll(".xls-tab"),b=document.querySelectorAll(".xls-panel");for(var j=0;j<a.length;j++){a[j].classList.toggle("on",a[j].getAttribute("data-i")===k);b[j].classList.toggle("on",b[j].getAttribute("data-i")===k);}});}})();</script>' +
    '</div>';
  return { body, assets: [] };
}

/* ============================== PPTX ============================== */
const EMU_IN = 914400;

function kids(node) { const out = []; if (!node) return out; for (let c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) out.push(c); return out; }
function child(node, name) { for (const c of kids(node)) if (c.localName === name) return c; return null; }
function children(node, name) { return kids(node).filter(c => c.localName === name); }
function desc(node, name, out) { out = out || []; for (const c of kids(node)) { if (c.localName === name) out.push(c); desc(c, name, out); } return out; }
function firstDesc(node, name) { return desc(node, name, [])[0] || null; }
function alocal(node, local) {
  if (!node || !node.attributes) return null;
  for (let i = 0; i < node.attributes.length; i++) { const a = node.attributes[i]; if (a.localName === local || a.name === local) return a.value; }
  return null;
}

function parseXml(buf) {
  try {
    return new DOMParser({ onError: function () {} }).parseFromString(buf.toString('utf8'), 'text/xml');
  } catch (e) { return null; }
}

function relsMap(xml) {
  const map = {};
  if (!xml) return map;
  const doc = parseXml(xml); if (!doc) return map;
  for (const r of desc(doc, 'Relationship')) {
    const id = r.getAttribute('Id'), t = r.getAttribute('Target');
    if (id && t) map[id] = t;
  }
  return map;
}
function resolveTarget(baseDir, target) {
  if (!target) return null;
  let t = target.replace(/\\/g, '/');
  if (t[0] === '/') return t.slice(1);
  const parts = (baseDir ? baseDir.split('/') : []).concat(t.split('/'));
  const out = [];
  for (const p of parts) { if (!p || p === '.') continue; if (p === '..') out.pop(); else out.push(p); }
  return out.join('/');
}

/* ---- 颜色 ---- */
function hexToRgb(h) { return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function rgbToHex(r, g, b) {
  const f = x => ('0' + Math.max(0, Math.min(255, Math.round(x))).toString(16)).slice(-2);
  return f(r) + f(g) + f(b);
}
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0); else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToRgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', ltGray: 'D3D3D3', dkGray: 'A9A9A9', orange: 'FFA500' };

function themeColors(themeXml) {
  const out = {};
  if (!themeXml) return out;
  const doc = parseXml(themeXml); if (!doc) return out;
  const cs = firstDesc(doc, 'clrScheme'); if (!cs) return out;
  for (const c of kids(cs)) {
    const name = c.localName;
    const inner = kids(c)[0]; if (!inner) continue;
    let v = inner.getAttribute('val') || inner.getAttribute('lastClr');
    if (inner.localName === 'sysClr') v = inner.getAttribute('lastClr') || v;
    if (v && /^[0-9a-fA-F]{6}$/.test(v)) out[name] = v.toUpperCase();
  }
  return out;
}

function resolveClr(el, theme) {
  if (!el) return null;
  let hex = null;
  const tag = el.localName;
  if (tag === 'srgbClr') hex = el.getAttribute('val');
  else if (tag === 'schemeClr') {
    const v = el.getAttribute('val') || '';
    const alias = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', phClr: 'accent1' };
    hex = theme[alias[v] || v] || theme[v] || '000000';
  } else if (tag === 'sysClr') hex = el.getAttribute('lastClr') || '000000';
  else if (tag === 'prstClr') hex = PRESET[el.getAttribute('val')] || '000000';
  if (!hex || !/^[0-9a-fA-F]{6}$/.test(hex)) return null;
  hex = hex.toUpperCase();
  let [r, g, b] = hexToRgb(hex);
  let alpha = 1;
  for (const m of kids(el)) {
    const val = parseInt(m.getAttribute('val') || '0', 10) / 100000;
    if (m.localName === 'alpha') alpha = Math.max(0, Math.min(1, val));
    else if (m.localName === 'lumMod' || m.localName === 'lumOff') {
      const [h, s, l] = rgbToHsl(r, g, b);
      const nl = m.localName === 'lumMod' ? l * val : l + val;
      [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, nl)));
    } else if (m.localName === 'tint') {
      r = r + (255 - r) * (1 - val); g = g + (255 - g) * (1 - val); b = b + (255 - b) * (1 - val);
    } else if (m.localName === 'shade') {
      r = r * val; g = g * val; b = b * val;
    }
  }
  return { hex: '#' + rgbToHex(r, g, b), alpha };
}
function cssColor(c) {
  if (!c) return null;
  if (c.alpha == null || c.alpha >= 0.999) return c.hex;
  const [r, g, b] = hexToRgb(c.hex.slice(1));
  return 'rgba(' + r + ',' + g + ',' + b + ',' + c.alpha.toFixed(3) + ')';
}

function fillFromProps(node, theme) {
  if (!node) return null;
  for (const c of kids(node)) {
    if (c.localName === 'solidFill') {
      const ce = kids(c).find(x => /Clr$/.test(x.localName));
      const col = ce ? resolveClr(ce, theme) : null;
      if (col) return { css: cssColor(col), color: cssColor(col) };
    } else if (c.localName === 'gradFill') {
      const stops = [];
      const gsLst = child(c, 'gsLst');
      if (gsLst) for (const gs of children(gsLst, 'gs')) {
        const ce = kids(gs).find(x => /Clr$/.test(x.localName));
        const col = ce ? resolveClr(ce, theme) : null;
        if (!col) continue;
        const pos = (+gs.getAttribute('pos') || 0) / 1000;
        stops.push({ pos, css: cssColor(col) });
      }
      if (stops.length) {
        stops.sort((a, b) => a.pos - b.pos);
        const stopCss = stops.map(s => s.css + ' ' + s.pos.toFixed(1) + '%').join(',');
        const lin = child(c, 'lin');
        if (lin) {
          const ang = (+lin.getAttribute('ang') || 0) / 60000;
          const cssAng = (ang + 90) % 360;
          return { css: 'linear-gradient(' + cssAng.toFixed(1) + 'deg,' + stopCss + ')' };
        }
        return { css: 'radial-gradient(circle at 50% 50%,' + stopCss + ')' };
      }
      const first = desc(c, 'gs')[0];
      if (first) { const ce = kids(first).find(x => /Clr$/.test(x.localName)); const col = ce ? resolveClr(ce, theme) : null; if (col) return { css: cssColor(col), color: cssColor(col) }; }
    } else if (c.localName === 'blipFill') {
      const blip = firstDesc(c, 'blip');
      const rid = blip ? (alocal(blip, 'embed') || alocal(blip, 'link')) : null;
      if (rid) return { image: rid };
    } else if (c.localName === 'noFill') {
      return null;
    }
  }
  return null;
}

function renderPptx(buf, id, readZip) {
  if (!DOMParser) return null;
  const zip = readZip(buf);
  if (!zip) return null;
  const presXml = zip.read('ppt/presentation.xml'); if (!presXml) return null;
  const pres = parseXml(presXml); if (!pres) return null;
  const szEl = firstDesc(pres, 'sldSz');
  const cx = szEl ? +szEl.getAttribute('cx') || 12192000 : 12192000;
  const cy = szEl ? +szEl.getAttribute('cy') || 6858000 : 6858000;
  const presRels = relsMap(zip.read('ppt/_rels/presentation.xml.rels'));
  const order = desc(pres, 'sldId').map(e => alocal(e, 'id') || e.getAttribute('r:id')).filter(Boolean);
  // sldId 的 r:id 属性
  const orderRid = desc(pres, 'sldId').map(e => {
    let v = null;
    if (e.attributes) for (let i = 0; i < e.attributes.length; i++) { const a = e.attributes[i]; if (a.localName === 'id' && a.prefix) v = a.value; }
    return v;
  });
  const slidePaths = [];
  const list = desc(pres, 'sldIdLst')[0];
  if (list) for (const s of children(list, 'sldId')) { const rid = alocal(s, 'id'); if (rid && presRels[rid]) slidePaths.push(resolveTarget('ppt', presRels[rid])); }
  if (!slidePaths.length) {
    // 退化：按文件名排序
    zip.names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => (+a.match(/(\d+)\.xml/)[1]) - (+b.match(/(\d+)\.xml/)[1])).forEach(n => slidePaths.push(n));
  }
  if (!slidePaths.length) return null;

  const themeXml = zip.read('ppt/theme/theme1.xml');
  const theme = themeColors(themeXml);

  // 解析母版占位符位置，用于没有显式 xfrm 的占位符
  const masterPh = {};
  const layouts = {}; // path -> {bg, ph:{}}
  function loadLayout(p) {
    if (layouts[p] !== undefined) return layouts[p];
    const xml = zip.read(p); if (!xml) { layouts[p] = null; return null; }
    const doc = parseXml(xml); if (!doc) { layouts[p] = null; return null; }
    const info = { bg: null, ph: {} };
    const cSld = firstDesc(doc, 'cSld');
    const bg = cSld ? child(cSld, 'bg') : null;
    if (bg) info.bg = parseBg(bg, theme);
    const tree = cSld ? child(cSld, 'spTree') : null;
    if (tree) {
      for (const sp of children(tree, 'sp')) {
        const ph = firstDesc(sp, 'ph'); if (!ph) continue;
        const xf = child(child(sp, 'spPr') || {}, 'xfrm') || child(sp, 'xfrm');
        const geom = xf ? readXfrm(xf) : null;
        if (!geom) continue;
        const key = ph.getAttribute('idx') != null ? 'i' + ph.getAttribute('idx') : 't' + (ph.getAttribute('type') || 'body');
        info.ph[key] = geom;
        if (ph.getAttribute('type')) info.ph['t' + ph.getAttribute('type')] = geom;
      }
    }
    layouts[p] = info; return info;
  }
  function parseBg(bgEl, th) {
    const bgPr = child(bgEl, 'bgPr');
    if (bgPr) { const f = fillFromProps(bgPr, th); if (f) return f; }
    const bgRef = child(bgEl, 'bgRef');
    if (bgRef) {
      const ce = kids(bgRef).find(x => /Clr$/.test(x.localName));
      const col = ce ? resolveClr(ce, th) : null;
      if (col) return { css: cssColor(col), color: cssColor(col) };
    }
    return null;
  }
  function readXfrm(xf) {
    const off = child(xf, 'off'), ext = child(xf, 'ext');
    if (!off || !ext) return null;
    const g = { x: +off.getAttribute('x') || 0, y: +off.getAttribute('y') || 0, w: +ext.getAttribute('cx') || 0, h: +ext.getAttribute('cy') || 0, rot: (+xf.getAttribute('rot') || 0) / 60000 };
    const chOff = child(xf, 'chOff'), chExt = child(xf, 'chExt');
    if (chOff && chExt) { g.chX = +chOff.getAttribute('x') || 0; g.chY = +chOff.getAttribute('y') || 0; g.chW = +chExt.getAttribute('cx') || 0; g.chH = +chExt.getAttribute('cy') || 0; }
    return g;
  }

  const assets = [];
  const mediaOut = {}; // media path -> filename
  let mediaSeq = 0;
  function saveMedia(mp) {
    if (mediaOut[mp]) return mediaOut[mp];
    const b = zip.read(mp); if (!b) return null;
    let ext = (mp.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (ext === 'jpeg') ext = 'jpg'; if (ext === 'svg') ext = 'png';
    if (!/^(png|jpg|gif|bmp|webp|emf|wmf|tif|tiff)$/.test(ext)) return null;
    if (ext === 'emf' || ext === 'wmf' || ext === 'tif' || ext === 'tiff') return null; // 浏览器不支持的矢量/传真格式
    mediaSeq++;
    const name = 'm' + mediaSeq + '.' + ext;
    assets.push({ name, buf: b });
    mediaOut[mp] = name;
    return name;
  }

  // 字号换算：sz(1/100 pt) → cqw（cqw = 幻灯片宽度的 1%）
  const cqw = sz => (sz * 12700 / cx).toFixed(3);
  const emu2pct = v => (v / cx * 100).toFixed(3);
  const emu2pctH = v => (v / cy * 100).toFixed(3);

  function px(v) { return (v / cx * 100).toFixed(3) + '%'; }
  function py(v) { return (v / cy * 100).toFixed(3) + '%'; }

  function runStyle(rPr, base) {
    const st = { sz: base.sz, b: base.b, i: base.i, u: base.u, color: base.color, strike: base.strike };
    if (!rPr) return st;
    const sz = rPr.getAttribute('sz'); if (sz) st.sz = +sz;
    const b = rPr.getAttribute('b'); if (b != null) st.b = (b === '1' || b === 'true');
    const i = rPr.getAttribute('i'); if (i != null) st.i = (i === '1' || i === 'true');
    const u = rPr.getAttribute('u'); if (u != null) st.u = (u && u !== 'none');
    const strike = rPr.getAttribute('strike'); if (strike != null) st.strike = (strike && strike !== 'noStrike');
    const fill = fillFromProps(rPr, theme);
    if (fill) {
      if (fill.color) st.color = fill.color;
      else if (fill.css) { const mm = /#[0-9a-fA-F]{6}|rgba?\([^)]+\)/.exec(fill.css); if (mm) st.color = mm[0]; }
    }
    return st;
  }

  function renderTextBody(txBody, geom, ctx, out) {
    const bodyPr = child(txBody, 'bodyPr');
    const anchor = bodyPr ? (bodyPr.getAttribute('anchor') || 't') : 't';
    const lIns = bodyPr && bodyPr.getAttribute('lIns') != null ? +bodyPr.getAttribute('lIns') : 91440;
    const tIns = bodyPr && bodyPr.getAttribute('tIns') != null ? +bodyPr.getAttribute('tIns') : 45720;
    const rIns = bodyPr && bodyPr.getAttribute('rIns') != null ? +bodyPr.getAttribute('rIns') : 91440;
    const bIns = bodyPr && bodyPr.getAttribute('bIns') != null ? +bodyPr.getAttribute('bIns') : 45720;
    const vert = bodyPr ? (bodyPr.getAttribute('vert') || 'horz') : 'horz';
    let fontScale = 1;
    const na = bodyPr ? firstDesc(bodyPr, 'normAutofit') : null;
    if (na && na.getAttribute('fontScale')) fontScale = (+na.getAttribute('fontScale') || 100000) / 100000;

    const paras = children(txBody, 'p');
    let inner = '';
    for (const p of paras) {
      const pPr = child(p, 'pPr');
      let algn = pPr ? (pPr.getAttribute('algn') || 'l') : 'l';
      const marL = pPr && pPr.getAttribute('marL') ? +pPr.getAttribute('marL') : 0;
      const indent = pPr && pPr.getAttribute('indent') ? +pPr.getAttribute('indent') : 0;
      let bullet = null;
      if (pPr) {
        const buNone = child(pPr, 'buNone');
        const buChar = child(pPr, 'buChar');
        const buAuto = child(pPr, 'buAutoNum');
        if (buChar && !buNone) bullet = buChar.getAttribute('char') || '•';
        else if (buAuto && !buNone) bullet = '•';
      }
      let lh = null;
      const lnSpc = pPr ? child(pPr, 'lnSpc') : null;
      if (lnSpc) {
        const pct = child(lnSpc, 'spcPct');
        if (pct) lh = (+pct.getAttribute('val') || 100000) / 100000;
      }
      let spaceAfter = 0;
      const spcAft = pPr ? child(pPr, 'spcAft') : null;
      if (spcAft) { const pts = child(spcAft, 'spcPts'); if (pts) spaceAfter = (+pts.getAttribute('val') || 0) / 100; }
      const baseDef = pPr ? runStyle(child(pPr, 'defRPr'), { sz: 1800, b: false, i: false, u: false, color: '#1e1c19', strike: false }) : { sz: 1800, b: false, i: false, u: false, color: '#1e1c19', strike: false };
      let runsHtml = '';
      let anyText = false;
      let maxSz = 0;
      for (const node of kids(p)) {
        if (node.localName === 'r' || node.localName === 'fld') {
          const rPr = child(node, 'rPr');
          const st = runStyle(rPr, baseDef);
          const tEl = child(node, 't');
          const txt = tEl ? tEl.textContent : '';
          if (!txt) continue;
          anyText = true;
          if (st.sz > maxSz) maxSz = st.sz;
          let css = 'font-size:' + cqw(st.sz * fontScale) + 'cqw;';
          if (st.b) css += 'font-weight:700;';
          if (st.i) css += 'font-style:italic;';
          if (st.u) css += 'text-decoration:underline;';
          if (st.strike) css += 'text-decoration:line-through;';
          if (st.color) css += 'color:' + st.color + ';';
          runsHtml += '<span style="' + css + '">' + esc(txt).replace(/\n/g, '<br>') + '</span>';
        } else if (node.localName === 'br') {
          runsHtml += '<br>';
        }
      }
      const alignCss = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[algn] || 'left';
      if (!maxSz) maxSz = baseDef.sz;
      const pCss = 'font-size:' + cqw(maxSz * fontScale) + 'cqw;text-align:' + alignCss + ';' +
        'line-height:' + (lh ? (lh * 1.22).toFixed(2) : '1.35') + ';' +
        (spaceAfter ? 'margin-bottom:' + cqw(spaceAfter * 100) + 'cqw;' : 'margin-bottom:0.06em;') +
        (marL || indent ? 'margin-left:' + cqw((marL + indent) / 12700) + 'cqw;text-indent:' + cqw(indent / 12700) + 'cqw;' : '') +
        'min-height:0.1em;';
      let prefix = '';
      if (bullet) prefix = '<span style="font-size:' + cqw(baseDef.sz * fontScale) + 'cqw;">' + esc(bullet) + ' </span>';
      inner += '<div class="p" style="' + pCss + '">' + prefix + (anyText ? runsHtml : '&nbsp;') + '</div>';
    }
    if (!inner) return;
    const justify = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
    const boxStyle = 'left:' + px(geom.x) + ';top:' + py(geom.y) + ';width:' + px(geom.w) + ';height:' + py(geom.h) + ';' +
      'display:flex;flex-direction:column;justify-content:' + justify + ';' +
      'padding:' + emu2pctH(tIns) + '% ' + emu2pct(rIns) + '% ' + emu2pctH(bIns) + '% ' + emu2pct(lIns) + '%;' +
      (geom.rot ? 'transform:rotate(' + geom.rot + 'deg);' : '') +
      (vert === 'vert' || vert === 'vert270' ? 'writing-mode:vertical-rl;' : '') +
      'overflow:visible;';
    out.push('<div class="tb" style="' + boxStyle + '">' + inner + '</div>');
  }

  function renderTable(tblEl, geom, out) {
    if (!tblEl) return;
    const grid = children(tblEl, 'tblGrid').map(g => children(g, 'gridCol').map(c => +c.getAttribute('w') || 0));
    const widths = (grid[0] || []);
    const totalW = widths.reduce((a, b) => a + b, 0) || geom.w;
    let html = '<table class="pt">';
    for (const tr of children(tblEl, 'tr')) {
      html += '<tr>';
      let ci = 0;
      for (const tc of children(tr, 'tc')) {
        const gs = +tc.getAttribute('gridSpan') || 1, rs = +tc.getAttribute('rowSpan') || 1;
        const wsum = widths.slice(ci, ci + gs).reduce((a, b) => a + b, 0);
        const wPct = (wsum / totalW * 100).toFixed(2);
        const tcPr = child(tc, 'tcPr');
        const fill = fillFromProps(tcPr, theme);
        const txBody = child(tc, 'txBody');
        let txt = '';
        if (txBody) {
          for (const p of children(txBody, 'p')) {
            const rPr = child(p, 'pPr') ? runStyle(child(child(p, 'pPr'), 'defRPr'), { sz: 1400, b: false, i: false, u: false, color: '#1e1c19', strike: false }) : { sz: 1400, b: false, i: false, u: false, color: '#1e1c19', strike: false };
            let ptxt = '';
            for (const node of kids(p)) {
              if (node.localName === 'r' || node.localName === 'fld') {
                const st = runStyle(child(node, 'rPr'), rPr);
                const tEl = child(node, 't');
                const txt2 = tEl ? tEl.textContent : '';
                if (!txt2) continue;
                let css = 'font-size:' + cqw(st.sz) + 'cqw;';
                if (st.b) css += 'font-weight:700;'; if (st.i) css += 'font-style:italic;'; if (st.color) css += 'color:' + st.color + ';';
                ptxt += '<span style="' + css + '">' + esc(txt2) + '</span>';
              } else if (node.localName === 'br') ptxt += '<br>';
            }
            txt += '<div class="p">' + (ptxt || '&nbsp;') + '</div>';
          }
        }
        const cellStyle = 'width:' + wPct + '%;' + (fill && fill.css ? 'background:' + fill.css + ';' : '');
        html += '<td' + (gs > 1 ? ' colspan="' + gs + '"' : '') + (rs > 1 ? ' rowspan="' + rs + '"' : '') + (cellStyle ? ' style="' + cellStyle + '"' : '') + '>' + txt + '</td>';
        ci += gs;
      }
      html += '</tr>';
    }
    html += '</table>';
    out.push('<div class="pt-wrap" style="left:' + px(geom.x) + ';top:' + py(geom.y) + ';width:' + px(geom.w) + ';height:' + py(geom.h) + ';">' + html + '</div>');
  }

  function renderSpTree(tree, ctx, rels, out) {
    for (const node of kids(tree)) {
      const ln = node.localName;
      if (ln === 'grpSp') {
        const gx = child(child(node, 'grpSpPr') || {}, 'xfrm');
        const g = gx ? readXfrm(gx) : null;
        let nctx = ctx;
        if (g && g.chW && g.chH && g.w && g.h) {
          const rw = g.w / g.chW, rh = g.h / g.chH;
          nctx = { ox: ctx.ox + ctx.sx * (g.x - g.chX * rw), oy: ctx.oy + ctx.sy * (g.y - g.chY * rh), sx: ctx.sx * rw, sy: ctx.sy * rh };
        }
        renderSpTree(node, nctx, rels, out);
        continue;
      }
      if (ln !== 'sp' && ln !== 'pic' && ln !== 'graphicFrame' && ln !== 'cxnSp') continue;

      // 几何
      let xf = null;
      if (ln === 'graphicFrame') xf = child(node, 'xfrm');
      else xf = child(child(node, 'spPr') || {}, 'xfrm');
      let geom = xf ? readXfrm(xf) : null;
      if (!geom) {
        const ph = firstDesc(node, 'ph');
        if (ph) {
          const keyIdx = ph.getAttribute('idx') != null ? 'i' + ph.getAttribute('idx') : null;
          const keyType = ph.getAttribute('type') ? 't' + ph.getAttribute('type') : null;
          const lay = ctx.layout || {};
          geom = (keyIdx && lay[keyIdx]) || (keyType && lay[keyType]) || (lay.tTitle && (keyIdx || keyType) ? lay.tTitle : null);
          if (!geom) {
            const keys = Object.keys(lay);
            if (keys.length) geom = lay[keys[0]];
          }
        }
      }
      if (!geom || !geom.w || !geom.h) continue;
      // 应用上下文变换
      const gx = ctx.ox + ctx.sx * geom.x, gy = ctx.oy + ctx.sy * geom.y, gw = ctx.sx * geom.w, gh = ctx.sy * geom.h;
      const g = { x: gx, y: gy, w: gw, h: gh, rot: geom.rot };

      if (ln === 'pic') {
        const blipFill = child(node, 'blipFill');
        const blip = blipFill ? firstDesc(blipFill, 'blip') : null;
        const rid = blip ? (alocal(blip, 'embed') || alocal(blip, 'link')) : null;
        const target = rid ? rels[rid] : null;
        if (target) {
          const mp = resolveTarget('ppt/slides', target);
          const name = saveMedia(mp);
          if (name) {
            out.push('<img class="pic" alt="" src="../view_media/' + id + '/' + name + '" style="left:' + px(g.x) + ';top:' + py(g.y) + ';width:' + px(g.w) + ';height:' + py(g.h) + ';' + (g.rot ? 'transform:rotate(' + g.rot + 'deg);' : '') + '">');
          }
        }
        continue;
      }

      if (ln === 'graphicFrame') {
        const tbl = firstDesc(node, 'tbl');
        if (tbl) renderTable(tbl, g, out);
        continue;
      }

      // 普通形状：填充 + 文本
      const spPr = child(node, 'spPr');
      const fill = fillFromProps(spPr, theme);
      const txBody = child(node, 'txBody');
      if (fill && fill.css) {
        out.push('<div class="shp" style="left:' + px(g.x) + ';top:' + py(g.y) + ';width:' + px(g.w) + ';height:' + py(g.h) + ';background:' + fill.css + ';' + (g.rot ? 'transform:rotate(' + g.rot + 'deg);' : '') + '"></div>');
      }
      if (txBody) renderTextBody(txBody, g, ctx, out);
    }
  }

  let slidesHtml = '';
  let ok = 0;
  for (let si = 0; si < slidePaths.length; si++) {
    const sp = slidePaths[si];
    const xml = zip.read(sp); if (!xml) continue;
    const doc = parseXml(xml); if (!doc) continue;
    const relPath = sp.replace(/([^/]+)$/, '_rels/$1.rels');
    const rels = relsMap(zip.read(relPath));
    // 布局
    let layoutInfo = null;
    for (const rid in rels) { if (/slideLayout/i.test(rels[rid])) { const lp = resolveTarget(path.posix.dirname(sp), rels[rid]); layoutInfo = loadLayout(lp); break; } }
    // 背景：slide → layout → 白
    const cSld = firstDesc(doc, 'cSld');
    const bgEl = cSld ? child(cSld, 'bg') : null;
    let bg = bgEl ? parseBg(bgEl, theme) : null;
    if (!bg && layoutInfo && layoutInfo.bg) bg = layoutInfo.bg;
    let bgCss = '#ffffff';
    let bgImg = '';
    if (bg && bg.css) bgCss = bg.css;
    if (bg && bg.image) {
      const target = rels[bg.image];
      if (target) {
        const mp = resolveTarget(path.posix.dirname(sp), target);
        const nm = saveMedia(mp);
        if (nm) bgImg = '<img class="bg" alt="" src="../view_media/' + id + '/' + nm + '">';
      }
    }
    const tree = cSld ? child(cSld, 'spTree') : null;
    const out = [];
    if (tree) {
      const ctx = { ox: 0, oy: 0, sx: 1, sy: 1, layout: layoutInfo ? layoutInfo.ph : {} };
      renderSpTree(tree, ctx, rels, out);
    }
    ok++;
    slidesHtml += '<div class="slide-wrap"><div class="slide" style="aspect-ratio:' + cx + ' / ' + cy + ';background:' + bgCss + '">' + bgImg + out.join('') + '</div><div class="slide-no">第 ' + (si + 1) + ' / ' + slidePaths.length + ' 页</div></div>';
  }
  if (!ok) return null;

  const css = '<style>' +
    '.ppt-deck{display:flex;flex-direction:column;gap:20px}' +
    '.slide-wrap{display:flex;flex-direction:column;align-items:center;gap:6px}' +
    '.slide{position:relative;width:100%;max-width:100%;overflow:hidden;container-type:inline-size;box-shadow:0 4px 18px rgba(30,25,18,.14);border-radius:6px;font-family:"Microsoft YaHei","PingFang SC","Segoe UI",system-ui,sans-serif;color:#1e1c19}' +
    '.slide>*{position:absolute;box-sizing:border-box;margin:0}' +
    '.slide img.bg{left:0;top:0;width:100%;height:100%;object-fit:fill}' +
    '.slide .tb{overflow:visible}' +
    '.slide .tb .p{margin:0;flex-shrink:0;white-space:pre-wrap;word-break:break-word}' +
    '.slide img.pic{object-fit:fill}' +
    '.slide .pt-wrap{overflow:hidden}' +
    '.slide table.pt{width:100%;height:100%;border-collapse:collapse;table-layout:fixed}' +
    '.slide table.pt td{border:1px solid rgba(0,0,0,.25);padding:.35cqw .5cqw;vertical-align:top;overflow:hidden}' +
    '.slide table.pt .p{margin:0;line-height:1.25;white-space:pre-wrap;word-break:break-word}' +
    '.slide-no{font-size:12px;color:#8a8478}' +
    '@media (max-width:600px){.ppt-deck{gap:14px}}' +
    '</style>';
  return { body: css + '<div class="ppt-deck">' + slidesHtml + '</div>', assets, note: '幻灯片按原版坐标还原（背景、文字、图片、表格）；复杂动画与艺术字效果从简。' };
}

module.exports = { renderDocx, renderXlsx, renderPptx };
