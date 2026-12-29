const fs = require('fs');
const path = require('path');

const APP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(APP_DIR, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

function ensureDir(p) { try { fs.mkdirSync(p, { recursive: true }); } catch {} return p; }

function pickDir(preferred, legacy) {
  try { if (fs.existsSync(preferred)) return preferred; } catch {}
  try { if (legacy && fs.existsSync(legacy)) return legacy; } catch {}
  return preferred;
}

function pickFile(preferred, legacy) {
  try { if (fs.existsSync(preferred)) return preferred; } catch {}
  try { if (legacy && fs.existsSync(legacy)) return legacy; } catch {}
  return preferred;
}

const PATHS = {
  APP_DIR,
  ROOT_DIR,
  DATA_DIR,
  PUBLIC_DIR: path.join(APP_DIR, 'public'),
  API_DIR: path.join(ROOT_DIR, 'API'),
  CHATS_DIR: pickDir(path.join(DATA_DIR, 'chats'), path.join(ROOT_DIR, 'chats')),
  LOGS_DIR: pickDir(path.join(DATA_DIR, 'logs'), path.join(ROOT_DIR, 'logs')),
  WORKSPACE_DIR: pickDir(path.join(DATA_DIR, 'workspace'), path.join(ROOT_DIR, 'workspace')),
  USERS_FILE: pickFile(path.join(DATA_DIR, 'users.json'), path.join(ROOT_DIR, 'data', 'users.json')),
  INDEXES_DIR: path.join(DATA_DIR, 'indexes'),
  PORT_FILE: path.join(ROOT_DIR, 'RiaAI.port'),
};

function ensureRuntimeDirs() {
  ensureDir(PATHS.DATA_DIR);
  ensureDir(PATHS.CHATS_DIR);
  ensureDir(PATHS.LOGS_DIR);
  ensureDir(PATHS.WORKSPACE_DIR);
  ensureDir(PATHS.INDEXES_DIR);
}

module.exports = { PATHS, ensureDir, ensureRuntimeDirs, pickDir, pickFile };
