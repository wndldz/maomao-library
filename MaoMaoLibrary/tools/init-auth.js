'use strict';
/*
 * 初始化本地登录账号：生成随机账号密码与 API 访问密钥。
 * 用法：node tools/init-auth.js [username] [password]
 *   - 不传参数：随机生成 14 位密码
 *   - 传参：使用指定账号 / 密码（例如学号 + 自定密码）
 * 输出：MaoMaoLibrary/auth.json（仅存加盐哈希）并在终端打印一次明文凭据。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const AUTH_FILE = path.join(__dirname, '..', 'auth.json');
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function randomPassword(n) {
  const bytes = crypto.randomBytes(n * 2);
  let s = '';
  for (let i = 0; s.length < n && i < bytes.length; i++) s += LETTERS[bytes[i] % LETTERS.length];
  return s;
}

const username = (process.argv[2] || 'maomao_admin').trim();
const password = process.argv[3] || randomPassword(14);
if (!username || !password) { console.error('username / password 不能为空'); process.exit(1); }

const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(password, salt, 32).toString('hex');
const apiKey = 'mmk_' + crypto.randomBytes(24).toString('hex');
const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');

const auth = {
  username,
  displayName: username,
  algo: 'scrypt',
  salt,
  hash,
  keyAlgo: 'sha256',
  keyHash,
  keyHint: apiKey.slice(0, 8) + '…' + apiKey.slice(-4),
  createdAt: new Date().toISOString()
};
fs.writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2), 'utf8');

console.log('auth.json 已写入：' + AUTH_FILE);
console.log('登录账号：' + username);
console.log('登录密码：' + password);
console.log('API 访问密钥：' + apiKey);
console.log('（以上明文只显示这一次，请妥善保存；auth.json 中只保存哈希）');
