const { sendJson, readBody } = require('../services/http');
const { readState, setPlan, addCheckpoint } = require('../services/taskStateService');

function createTaskRoutes(deps) {
  const { CHATS_DIR } = deps;
  return async function handleTaskRoutes(req, res, pathname) {
    if (!pathname.startsWith('/api/task/')) return false;
    if (req.method === 'POST' && pathname === '/api/task/plan/set') {
      try { const payload = JSON.parse((await readBody(req, 256*1024))||'{}'); sendJson(res,200,setPlan(CHATS_DIR, payload.chatId, payload.plan)); }
      catch(err){ sendJson(res, err.statusCode||400,{error:err.message}); } return true;
    }
    if (req.method === 'GET' && pathname === '/api/task/plan/get') {
      try { const u=new URL(req.url,'http://localhost'); sendJson(res,200,readState(CHATS_DIR, u.searchParams.get('chatId')||'')); }
      catch(err){ sendJson(res, err.statusCode||400,{error:err.message}); } return true;
    }
    if (req.method === 'POST' && pathname === '/api/task/checkpoint') {
      try { const payload = JSON.parse((await readBody(req, 256*1024))||'{}'); sendJson(res,200,addCheckpoint(CHATS_DIR, payload.chatId, payload.checkpoint)); }
      catch(err){ sendJson(res, err.statusCode||400,{error:err.message}); } return true;
    }
    if (req.method === 'GET' && pathname === '/api/task/resume') {
      try { const u=new URL(req.url,'http://localhost'); sendJson(res,200,readState(CHATS_DIR, u.searchParams.get('chatId')||'')); }
      catch(err){ sendJson(res, err.statusCode||400,{error:err.message}); } return true;
    }
    sendJson(res,404,{error:'Task endpoint tidak ditemukan.'}); return true;
  };
}
module.exports = { createTaskRoutes };
