function sanitizeReportContent(input) {
  let s = String(input || '').replace(/\r\n/g, '\n');
  // remove fenced blocks that are tool-call logs
  s = s.replace(/```(?:json|text)?\n([\s\S]*?)```/g, (m, body) => {
    const b = String(body || '').trim();
    if (/^"?tool"?\s*:/.test(b) && /"?args"?\s*:/.test(b)) return '';
    if (/^{\s*"ok"\s*:/.test(b) && b.length > 300) return '';
    if (/^Agent tool/i.test(b)) return '';
    return m;
  });
  const lines = s.split('\n');
  const out = [];
  let skipJson = false;
  let braceDepth = 0;
  for (let i=0;i<lines.length;i++) {
    const line = lines[i];
    const t = line.trim();
    // drop obvious UI/tool transcript markers
    if (/^(Agent tool.*|Hasil tool:.*|CopyDownload|wnload)$/i.test(t)) continue;
    if (/^(json|text)$/i.test(t) && i+1 < lines.length && /^\s*[\[{]/.test(lines[i+1]||'')) continue;
    // detect start of tool-call/result json blob
    if (!skipJson && /^\s*\{/.test(t) && (/"tool"\s*:/.test(t) || /"args"\s*:/.test(t) || (/"ok"\s*:/.test(t) && /"results"\s*:/.test(t)) || (/"ok"\s*:/.test(t) && /"text"\s*:/.test(t)))) {
      skipJson = true; braceDepth = 0;
    }
    if (skipJson) {
      for (const ch of t) { if (ch === '{') braceDepth++; else if (ch === '}') braceDepth--; }
      if (braceDepth <= 0) { skipJson = false; }
      continue;
    }
    // drop very long raw JSON-like lines
    if (/^\s*\{"ok"\s*:/.test(t) && t.length > 200) continue;
    out.push(line);
  }
  s = out.join('\n');
  // collapse excessive blank lines
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  return s;
}
module.exports = { sanitizeReportContent };
