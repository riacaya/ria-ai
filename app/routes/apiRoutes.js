const { createAuthRoutes } = require('./authRoutes');
const { createChatRoutes } = require('./chatRoutes');
const { createWorkspaceRoutes } = require('./workspaceRoutes');
const { createSystemRoutes } = require('./systemRoutes');
const { createGitRoutes } = require('./gitRoutes');
const { createDevtoolsRoutes } = require('./devtoolsRoutes');
const { createTaskRoutes } = require('./taskRoutes');
const { createConfigRoutes } = require('./configRoutes');
const { createAutomationRoutes } = require('./automationRoutes');

function createApiRouter(deps) {
  const handleAuthRoutes = createAuthRoutes(deps);
  const handleChatRoutes = createChatRoutes(deps);
  const handleWorkspaceRoutes = createWorkspaceRoutes(deps);
  const handleSystemRoutes = createSystemRoutes(deps);
  const handleGitRoutes = createGitRoutes(deps);
  const handleDevtoolsRoutes = createDevtoolsRoutes(deps);
  const handleTaskRoutes = createTaskRoutes(deps);
  const handleConfigRoutes = createConfigRoutes(deps);
  const handleAutomationRoutes = createAutomationRoutes(deps);

  return async function handleApi(req, res, pathname, url) {
    let handled = await handleAuthRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleChatRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleSystemRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleConfigRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleGitRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleTaskRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleDevtoolsRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleAutomationRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    handled = await handleWorkspaceRoutes(req, res, pathname, url);
    if (handled !== false) return true;
    return false;
  };
}

module.exports = { createApiRouter };
