const utils = require('../public/chat-utils');

describe('chat-utils', () => {
  test('escapeHtml escapes special chars', () => {
    expect(utils.escapeHtml('<div class="x">A&B\'s</div>')).toBe('&lt;div class=&quot;x&quot;&gt;A&amp;B&#39;s&lt;/div&gt;');
  });

  test('formatBytes formats sizes', () => {
    expect(utils.formatBytes(0)).toBe('0 B');
    expect(utils.formatBytes(1024)).toBe('1.0 KB');
    expect(utils.formatBytes(1536)).toBe('1.5 KB');
  });

  test('truncateText appends marker', () => {
    expect(utils.truncateText('hello world', 5)).toBe('hello\n...[dipotong]');
    expect(utils.truncateText('hi', 5)).toBe('hi');
  });

  test('basename handles windows and posix paths', () => {
    expect(utils.basename('D:\\ai\\public\\chat.js')).toBe('chat.js');
    expect(utils.basename('/tmp/a/b.txt')).toBe('b.txt');
  });

  test('parseJsonSafe returns fallback on invalid json', () => {
    expect(utils.parseJsonSafe('{bad}', { ok: false })).toEqual({ ok: false });
    expect(utils.parseJsonSafe('{"a":1}', null)).toEqual({ a: 1 });
  });
});
