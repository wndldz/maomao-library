'use strict';
/*
 * 把手机端首页构建成单文件（内联 style.css + catalog.js + app.js），减少子资源请求。
 * 前提：PublicMobile/index.template.html、style.css、app.js、catalog.js 已就位。
 * 输出：PublicMobile/index.html
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'PublicMobile');
const TPL = path.join(DIR, 'index.template.html');
const OUT = path.join(DIR, 'index.html');

function read(name) {
  const p = path.join(DIR, name);
  if (!fs.existsSync(p)) { console.error('缺少文件：' + p); process.exit(1); }
  return fs.readFileSync(p, 'utf8');
}

let html = read('index.template.html');
const css = read('style.css');
const cat = read('catalog.js');
const app = read('app.js');
const gate = fs.readFileSync(path.join(__dirname, 'gate.client.js'), 'utf8');

html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>');
html = html.replace('<script src="gate.js"></script>', '<script>\n' + gate + '\n</script>');
html = html.replace('<script src="catalog.js"></script>\n<script src="app.js"></script>', '<script>\n' + cat + '\n</script>\n<script>\n' + app + '\n</script>');
if (/href="style\.css"|src="(app|catalog|gate)\.js"/.test(html)) { console.error('内联失败：模板里的外链标签没匹配上'); process.exit(1); }

fs.writeFileSync(OUT, html, 'utf8');
console.log('已生成单文件：' + OUT + '（' + Buffer.byteLength(html) + ' 字节）');
