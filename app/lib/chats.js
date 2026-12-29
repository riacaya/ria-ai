const fs = require('fs');
const path = require('path');

function ensureChatsDir(chatsDir) {
  if (!fs.existsSync(chatsDir)) fs.mkdirSync(chatsDir, { recursive: true });
}

function safeChatId(id) {
  const s = String(id || '').trim();
  return /^[a-zA-Z0-9_-]{1,80}$/.test(s) ? s : '';
}

function chatFilePath(chatsDir, id) {
  const safe = safeChatId(id);
  if (!safe) return '';
  return path.join(chatsDir, safe + '.json');
}

function makeChatId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function chatTitleFromMessages(messages) {
  const firstUser = (Array.isArray(messages) ? messages : []).find((m) => m && m.role === 'user');
  const raw = firstUser && typeof firstUser.content === 'string' ? firstUser.content : '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Chat baru';
  return cleaned.length > 60 ? cleaned.slice(0, 60) + '…' : cleaned;
}

function readChat(chatsDir, id) {
  const file = chatFilePath(chatsDir, id);
  if (!file || !fs.existsSync(file)) return null;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

function writeChat(chatsDir, chat) {
  ensureChatsDir(chatsDir);
  const now = new Date().toISOString();
  const id = safeChatId(chat && chat.id) || makeChatId();
  const messages = Array.isArray(chat && chat.messages) ? chat.messages : [];
  const title = (chat && typeof chat.title === 'string' && chat.title.trim())
    ? chat.title.trim().slice(0, 80)
    : chatTitleFromMessages(messages);
  const data = {
    id,
    title,
    createdAt: (chat && chat.createdAt) || now,
    updatedAt: now,
    messages,
  };
  const file = chatFilePath(chatsDir, id);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return data;
}

function listChats(chatsDir) {
  ensureChatsDir(chatsDir);
  const files = fs.readdirSync(chatsDir).filter((f) => f.endsWith('.json'));
  const items = [];
  for (const f of files) {
    const id = f.replace(/\.json$/i, '');
    try {
      const raw = fs.readFileSync(path.join(chatsDir, f), 'utf8');
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') continue;
      items.push({
        id: safeChatId(data.id) || id,
        title: typeof data.title === 'string' ? data.title : 'Chat',
        createdAt: data.createdAt || null,
        updatedAt: data.updatedAt || null,
        messageCount: Array.isArray(data.messages) ? data.messages.length : 0,
      });
    } catch {
      // skip broken file
    }
  }
  items.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  return items;
}

module.exports = {
  ensureChatsDir,
  safeChatId,
  chatFilePath,
  makeChatId,
  chatTitleFromMessages,
  readChat,
  writeChat,
  listChats,
};
