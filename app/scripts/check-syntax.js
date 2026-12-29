const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const files = [
  'server.js',
  'services/walker.js',
  'services/scanService.js',
  'services/projectIndexService.js',
  'services/workspaceService.js',
  'services/walker.js',
  'services/symbolService.js',
  'services/devtoolsService.js',
  'services/chatService.js',
  'services/systemService.js',
  'routes/apiRoutes.js',
  'routes/systemRoutes.js',
  'routes/workspaceRoutes.js',
  'routes/devtoolsRoutes.js',
  'routes/chatRoutes.js',
  'public/chat.js',
  'public/agent-config.js',
  'public/agent-runtime.js',
];

let failed = 0;
for (const rel of files) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) { console.log('SKIP (missing): ' + rel); continue; }
  const r = spawnSync(process.execPath, ['--check', full], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
if (failed) {
  console.error(`Syntax check failed: ${failed} file(s)`);
  process.exit(1);
}
console.log(`Syntax check OK (${files.length} files)`);
