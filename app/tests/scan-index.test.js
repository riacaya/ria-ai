const fs = require('fs');
const os = require('os');
const path = require('path');
const { walkWorkspace } = require('../services/walker');
const { buildProjectIndex, saveProjectIndex, loadProjectIndex, queryProjectIndex, buildRepoMap } = require('../services/projectIndexService');
const { searchFiles } = require('../services/workspaceService');

function mkTmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ria-scan-'));
}

describe('scan/index', () => {
  test('walkWorkspace respects ignore and returns files', async () => {
    const root = mkTmp();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'console.log(1);\n');
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'x');
    const r = await walkWorkspace({ rootPath: root, maxDepth: 5, maxFiles: 100, timeBudgetMs: 2000 });
    const rels = r.files.map(f => f.rel);
    expect(rels).toContain('src/a.js');
    expect(rels.join('|')).not.toContain('node_modules');
  });

  test('project index build/save/load/query incremental metadata', async () => {
    const root = mkTmp();
    const base = mkTmp();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'a');
    fs.writeFileSync(path.join(root, 'README.md'), '# hi');

    const built1 = await buildProjectIndex({ rootPath: root, baseDir: base, maxFiles: 100, maxDepth: 5, timeBudgetMs: 3000 });
    expect(built1.ok).toBe(true);
    expect(built1.count).toBeGreaterThanOrEqual(2);
    const saved = await saveProjectIndex(base, root, built1);
    expect(saved.ok).toBe(true);

    const loaded = await loadProjectIndex(base, root);
    expect(loaded).toBeTruthy();
    const q = queryProjectIndex(loaded, { query: 'a.js' });
    expect(q.items.some(it => String(it.rel).endsWith('a.js'))).toBe(true);

    const built2 = await buildProjectIndex({ rootPath: root, baseDir: base, maxFiles: 100, maxDepth: 5, timeBudgetMs: 3000, incremental: true });
    expect(built2.summary.reused).toBeGreaterThanOrEqual(1);
  });

  test('searchFiles supports paging cursor/offset', async () => {
    const root = mkTmp();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'alpha.js'), 'a');
    fs.writeFileSync(path.join(root, 'src', 'alpine.js'), 'b');
    fs.writeFileSync(path.join(root, 'src', 'beta.js'), 'c');

    const r1 = await searchFiles({ rootPath: root, query: 'alp', limit: 1, offset: 0, maxDepth: 5, maxFiles: 100, timeBudgetMs: 3000 });
    expect(r1.ok).toBe(true);
    expect(r1.results.length).toBe(1);
    expect(r1.totalMatched).toBeGreaterThanOrEqual(2);
    expect(r1.nextOffset || r1.nextCursor).toBeTruthy();

    const r2 = await searchFiles({ rootPath: root, query: 'alp', limit: 1, offset: r1.nextOffset, maxDepth: 5, maxFiles: 100, timeBudgetMs: 3000 });
    expect(r2.ok).toBe(true);
    expect(r2.results.length).toBe(1);
    expect(r2.results[0].path).not.toBe(r1.results[0].path);
  });

  test('repo map summarizes project', async () => {
    const root = mkTmp();
    const base = mkTmp();
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo","scripts":{"test":"jest"}}');
    fs.writeFileSync(path.join(root, 'src', 'index.js'), 'module.exports = 1;');
    const map = await buildRepoMap({ rootPath: root, baseDir: base, maxFiles: 100, maxDepth: 5, timeBudgetMs: 3000 });
    expect(map.ok).toBe(true);
    expect(map.summary.totalFiles).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(map.keyFiles)).toBe(true);
  });
});
