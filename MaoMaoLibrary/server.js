'use strict';
/*
 * 猫猫资料库 · 本地服务
 * 仅监听 127.0.0.1，零第三方依赖（Node 内置模块）。
 * 功能：登录会话 + API 密钥鉴权 + 只读资料索引 + 调用系统默认程序打开/定位原文件。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = __dirname;
const PUB_DIR = path.join(ROOT, 'public');
const LIB_FILE = path.join(ROOT, 'data', 'library.json');
const PORT_FILE = path.join(ROOT, 'data', 'port.txt');
const AUTH_FILE = path.join(ROOT, 'auth.json');
const NO_OPEN = process.argv.includes('--no-open');
const APP_ID = 'maomao-library';
const PORT_FROM = 8931, PORT_TO = 8940;
const COOKIE = 'mm_sid';
const SESSION_TTL = 7 * 24 * 3600 * 1000;

if (!fs.existsSync(AUTH_FILE)) {
  console.error('[猫猫资料库] 缺少 auth.json，请先运行账号初始化脚本。');
  process.exit(1);
}
const auth = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));

// ---------- 资料索引（按文件修改时间热加载） ----------
let libCache = null, libMtime = 0;
function getLib() {
  try {
    const m = fs.statSync(LIB_FILE).mtimeMs;
    if (!libCache || m !== libMtime) {
      libCache = JSON.parse(fs.readFileSync(LIB_FILE, 'utf8'));
      libMtime = m;
      byId = new Map(libCache.entries.map(e => [e.id, e]));
    }
  } catch (e) { /* 保留旧缓存 */ }
  return libCache;
}
let byId = new Map();
getLib();

// ---------- 会话 / 鉴权 ----------
const sessions = new Map(); // token -> { exp, user }
const failLog = new Map();  // ip -> { count, until }

function newSession() {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { exp: Date.now() + SESSION_TTL, user: auth.displayName || auth.username });
  return token;
}
function getSession(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{48})'));
  if (!m) return null;
  const s = sessions.get(m[1]);
  if (!s) return null;
  if (s.exp < Date.now()) { sessions.delete(m[1]); return null; }
  return s;
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest(); }
function checkPassword(pw) {
  try {
    const h = crypto.scryptSync(String(pw), auth.salt, 32);
    const a = Buffer.from(auth.hash, 'hex');
    return a.length === h.length && crypto.timingSafeEqual(a, h);
  } catch (e) { return false; }
}
function checkApiKey(key) {
  if (!key || typeof key !== 'string') return false;
  try {
    const h = sha256(key);
    const a = Buffer.from(auth.keyHash, 'hex');
    return a.length === h.length && crypto.timingSafeEqual(a, h);
  } catch (e) { return false; }
}
function keyFromRequest(req, url) {
  const h = req.headers['x-api-key'];
  if (h) return h;
  const q = url.searchParams.get('key');
  return q || '';
}
function isAuthed(req, url) {
  return !!(getSession(req) || checkApiKey(keyFromRequest(req, url)));
}

// ---------- 工具函数 ----------
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}
function launch(exe, args) {
  try {
    const p = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true });
    p.on('error', () => {});
    p.unref();
    return true;
  } catch (e) { return false; }
}
const EXPLORER = path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe');
function openWithShell(target) {
  // explorer.exe 对文件走默认关联程序打开，对文件夹则打开资源管理器
  return launch(EXPLORER, [target]);
}
function revealInExplorer(target) {
  return launch(EXPLORER, ['/select,', target]);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// ---------- HTTP 服务 ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);
  const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');

  try {
    // 静态资源
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      return sendFile(res, path.join(PUB_DIR, 'index.html'));
    }
    if (req.method === 'GET' && /^\/(style\.css|app\.js|favicon\.svg|favicon\.ico)$/.test(pathname)) {
      return sendFile(res, path.join(PUB_DIR, pathname.slice(1)));
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      return json(res, 200, { ok: true, app: APP_ID, name: '猫猫资料库' });
    }

    if (req.method === 'POST' && pathname === '/api/login') {
      const f = failLog.get(ip) || { count: 0, until: 0 };
      if (f.count >= 8 && f.until > Date.now()) {
        return json(res, 429, { ok: false, error: '尝试次数过多，请 5 分钟后再试。' });
      }
      let body;
      try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: '请求格式不正确。' }); }
      const u = String(body.username || '').trim();
      const p = String(body.password || '');
      const userOk = u === auth.username;
      const passOk = checkPassword(p);
      if (!(userOk && passOk)) {
        f.count += 1; f.until = Date.now() + 5 * 60 * 1000; failLog.set(ip, f);
        return json(res, 401, { ok: false, error: '账号或密码不正确。如忘记密码，请查看本地「猫猫资料库-账号密钥.txt」。' });
      }
      failLog.delete(ip);
      const token = newSession();
      res.setHeader('Set-Cookie', COOKIE + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + Math.floor(SESSION_TTL / 1000));
      return json(res, 200, { ok: true, user: auth.displayName || auth.username });
    }

    if (req.method === 'POST' && pathname === '/api/logout') {
      const cookie = req.headers.cookie || '';
      const m = cookie.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{48})'));
      if (m) sessions.delete(m[1]);
      res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      return json(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/session') {
      const s = getSession(req);
      return json(res, 200, s ? { authed: true, user: s.user } : { authed: false });
    }

    if (req.method === 'GET' && pathname === '/api/library') {
      if (!isAuthed(req, url)) return json(res, 401, { ok: false, error: '未登录或密钥无效。' });
      const lib = getLib();
      if (!lib) return json(res, 500, { ok: false, error: '索引文件不可读。' });
      return json(res, 200, lib);
    }

    if (req.method === 'POST' && pathname === '/api/open') {
      if (!isAuthed(req, url)) return json(res, 401, { ok: false, error: '未登录或密钥无效。' });
      let body;
      try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: '请求格式不正确。' }); }
      const entry = byId.get(String(body.id || ''));
      const action = body.action === 'reveal' ? 'reveal' : 'open';
      if (!entry) return json(res, 404, { ok: false, error: '索引中没有该条目。' });
      const target = entry.path;
      if (!fs.existsSync(target)) {
        return json(res, 404, { ok: false, error: '原文件已不在该位置（可能被移动或删除）。', missing: true });
      }
      const done = action === 'reveal' ? revealInExplorer(target) : openWithShell(target);
      return json(res, 200, { ok: !!done, action });
    }

    return json(res, 404, { ok: false, error: 'Not Found' });
  } catch (e) {
    return json(res, 500, { ok: false, error: '服务内部错误：' + (e && e.message ? e.message : 'unknown') });
  }
});

function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Content-Length': buf.length });
    res.end(buf);
  });
}

// ---------- 启动：单实例检测 + 自动打开浏览器 ----------
function isRunning(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 500 }, r => {
      let d = ''; r.on('data', c => d += c); r.on('end', () => {
        try { resolve(JSON.parse(d).app === APP_ID); } catch (e) { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}
function tryListen(port) {
  return new Promise(resolve => {
    const onErr = (e) => { server.removeListener('listening', onOk); resolve(e && e.code === 'EADDRINUSE' ? 'busy' : 'err'); };
    const onOk = () => { server.removeListener('error', onErr); resolve('ok'); };
    server.once('error', onErr);
    server.once('listening', onOk);
    server.listen(port, '127.0.0.1');
  });
}
function openBrowser(url) {
  // 通过系统 ShellExecute（cmd start）打开默认浏览器；失败时退回 rundll32 / explorer
  try {
    const p = spawn(process.env.ComSpec || 'cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
    p.on('error', () => {
      launch(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]);
    });
    p.unref();
    return true;
  } catch (e) {
    return launch(EXPLORER, [url]);
  }
}
function writePort(port) {
  try { fs.writeFileSync(PORT_FILE, String(port), 'utf8'); } catch (e) { /* 非致命 */ }
}

(async () => {
  for (let p = PORT_FROM; p <= PORT_TO; p++) {
    if (await isRunning(p)) {
      const url = 'http://127.0.0.1:' + p + '/';
      console.log('[猫猫资料库] 已在运行：' + url);
      writePort(p);
      if (!NO_OPEN) openBrowser(url);
      return;
    }
  }
  let bound = 0;
  for (let p = PORT_FROM; p <= PORT_TO; p++) {
    const r = await tryListen(p);
    if (r === 'ok') { bound = p; break; }
  }
  if (!bound) { console.error('[猫猫资料库] 端口 8931-8940 均被占用，启动失败。'); process.exit(1); }
  const url = 'http://127.0.0.1:' + bound + '/';
  console.log('[猫猫资料库] 已启动：' + url);
  writePort(bound);
  if (!NO_OPEN) openBrowser(url);
})();
