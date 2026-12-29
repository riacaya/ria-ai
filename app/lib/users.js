const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function ensureUsersFile(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(filePath)) {
    const initial = { version: 1, users: [] };
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), 'utf8');
  }
  return filePath;
}

function readUsers(filePath) {
  ensureUsersFile(filePath);
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const data = JSON.parse(raw || '{}');
    if (!data || typeof data !== 'object') return { version: 1, users: [] };
    if (!Array.isArray(data.users)) data.users = [];
    if (!data.version) data.version = 1;
    return data;
  } catch {
    return { version: 1, users: [] };
  }
}

function writeUsers(filePath, data) {
  ensureUsersFile(filePath);
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function normalizeUsername(username) {
  return String(username || '').trim();
}

function usernameKey(username) {
  return normalizeUsername(username).toLowerCase();
}

function isValidUsername(username) {
  const u = normalizeUsername(username);
  return u.length >= 3 && u.length <= 32 && /^[a-zA-Z0-9._-]+$/.test(u);
}

function isValidPassword(password) {
  const p = String(password || '');
  return p.length >= 4 && p.length <= 128;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

function safeEqualHex(a, b) {
  const aa = Buffer.from(String(a || ''), 'hex');
  const bb = Buffer.from(String(b || ''), 'hex');
  if (aa.length !== bb.length || aa.length === 0) return false;
  return crypto.timingSafeEqual(aa, bb);
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    createdAt: user.createdAt,
  };
}

function findUser(data, username) {
  const key = usernameKey(username);
  return data.users.find((u) => usernameKey(u.username) === key) || null;
}

function createUser(filePath, username, password) {
  const uname = normalizeUsername(username);
  if (!isValidUsername(uname)) {
    const err = new Error('Nama pengguna harus 3-32 karakter (huruf/angka/._-).');
    err.statusCode = 400;
    throw err;
  }
  if (!isValidPassword(password)) {
    const err = new Error('Kata sandi harus 4-128 karakter.');
    err.statusCode = 400;
    throw err;
  }

  const data = readUsers(filePath);
  if (findUser(data, uname)) {
    const err = new Error('Nama pengguna sudah terdaftar.');
    err.statusCode = 409;
    throw err;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const user = {
    id: 'u_' + crypto.randomBytes(8).toString('hex'),
    username: uname,
    salt,
    passwordHash: hashPassword(password, salt),
    algo: 'scrypt',
    createdAt: new Date().toISOString(),
  };
  data.users.push(user);
  writeUsers(filePath, data);
  return publicUser(user);
}

function verifyUser(filePath, username, password) {
  const uname = normalizeUsername(username);
  const pwd = String(password || '');
  if (!uname || !pwd) {
    const err = new Error('Nama pengguna dan kata sandi wajib diisi.');
    err.statusCode = 400;
    throw err;
  }
  const data = readUsers(filePath);
  const user = findUser(data, uname);
  // Always run hash work to reduce timing differences when user is missing.
  const salt = user ? user.salt : crypto.randomBytes(16).toString('hex');
  const computed = hashPassword(pwd, salt);
  if (!user || !safeEqualHex(computed, user.passwordHash)) {
    const err = new Error('Nama pengguna atau kata sandi salah.');
    err.statusCode = 401;
    throw err;
  }
  return publicUser(user);
}

function hasAnyUser(filePath) {
  const data = readUsers(filePath);
  return Array.isArray(data.users) && data.users.length > 0;
}

module.exports = {
  ensureUsersFile,
  readUsers,
  createUser,
  verifyUser,
  hasAnyUser,
};
