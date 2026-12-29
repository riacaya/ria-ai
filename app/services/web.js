function safeJsonText(value, max = 2000) {
  try { return JSON.stringify(value).slice(0, max); } catch { return ''; }
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function filterWebResults(results, query) {
  const q = String(query || '').toLowerCase();
  const items = Array.isArray(results) ? results.slice() : [];
  const wantsSukoharjoJateng = /sukoharjo/.test(q) && !/wonosobo|pringsewu/.test(q);
  const filtered = items.filter(r => {
    const hay = `${r.title || ''} ${r.url || ''} ${r.snippet || ''}`.toLowerCase();
    if (wantsSukoharjoJateng) {
      if (/wonosobo|pringsewu/.test(hay) && !/sukoharjokab\.bps\.go\.id|kabupaten\s*sukoharjo/.test(hay)) return false;
    }
    if (/\/search\?|\/category\//.test((r.url||'').toLowerCase()) && !/bps\.go\.id/.test((r.url||'').toLowerCase())) return false;
    return true;
  });
  const scored = filtered.map(r => {
    const hay = `${r.title || ''} ${r.url || ''} ${r.snippet || ''}`.toLowerCase();
    let score = 0;
    if (/bps\.go\.id/.test(hay)) score += 6;
    if (/sukoharjokab\.bps\.go\.id/.test(hay)) score += 8;
    if (/dalam-angka|statistik-daerah|penduduk|demografi|jumlah-penduduk/.test(hay)) score += 4;
    if (/dukcapil|disdukcapil|go\.id/.test(hay)) score += 2;
    if (/\d{4}/.test(hay)) score += 1;
    for (const kw of (q.match(/[a-zA-Z0-9\u00C0-\u024F]{4,}/g) || [])) {
      if (!['yang','dari','dalam','untuk','dengan','pada','adalah','jumlah','buat','cari','data','kabupaten','kota','tahun','analisis'].includes(kw) && hay.includes(kw)) score += 1;
    }
    if (wantsSukoharjoJateng && /wonosobo|pringsewu/.test(hay)) score -= 10;
    return { ...r, _score: score };
  }).sort((a,b)=>b._score-a._score);
  return scored.map(({_score, ...r}) => r);
}

async function searchWeb(query, limit = 5) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q);
  const resp = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml',
    },
  });
  const html = await resp.text();
  const results = [];
  const re = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>)?/gi;
  let m;
  while ((m = re.exec(html)) !== null && results.length < limit) {
    let href = m[1] || '';
    // DuckDuckGo redirect link: //duckduckgo.com/l/?uddg=...
    const uddg = href.match(/[?&]uddg=([^&]+)/);
    if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = 'https:' + href;
    if (!/^https?:\/\//i.test(href)) continue;
    const title = stripHtml(m[2] || '').slice(0, 180);
    const snippet = stripHtml(m[3] || m[4] || '').slice(0, 300);
    results.push({ title, url: href, snippet });
  }
  return results;
}

function absolutizeUrl(maybe, base) {
  try { return new URL(maybe, base).toString(); } catch { return ''; }
}

function extractImageUrls(html, baseUrl, limit = 10) {
  const out = [];
  const seen = new Set();
  const add = (u) => {
    const abs = absolutizeUrl(String(u || '').trim().replace(/&amp;/g,'&'), baseUrl);
    if (!abs || !/^https?:\/\//i.test(abs)) return;
    if (!/\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i.test(abs)) return;
    if (/logo|icon|sprite|pixel|tracking|avatar|favicon/i.test(abs)) return;
    const key = abs.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(abs);
  };
  const re = /<img[^>]+(?:src|data-src|data-original)=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(String(html||''))) !== null && out.length < limit) add(m[1]);
  // og:image
  const og = String(html||'').match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || String(html||'').match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (og && og[1]) add(og[1]);
  return out.slice(0, limit);
}

async function fetchPageData(url, maxChars = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: controller.signal,
      redirect: 'follow',
    });
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('image/')) {
      return { text: '', images: [url], contentType, finalUrl: resp.url || url };
    }
    if (!contentType.includes('text/html') && !contentType.includes('text/plain') && !contentType.includes('application/json')) {
      return { text: '', images: [], contentType, finalUrl: resp.url || url };
    }
    const raw = await resp.text();
    const isHtml = contentType.includes('text/html');
    const text = stripHtml(raw).slice(0, maxChars);
    const images = isHtml ? extractImageUrls(raw, resp.url || url, 8) : [];
    return { text, images, contentType, finalUrl: resp.url || url };
  } catch {
    return { text: '', images: [], contentType: '', finalUrl: url };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPageText(url, maxChars = 12000) {
  const data = await fetchPageData(url, maxChars);
  return data.text || '';
}

function extractRelevantPoints(text, query, maxPoints = 14) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const q = String(query || '').toLowerCase();
  const keywords = Array.from(new Set((q.match(/[a-zA-Z0-9\u00C0-\u024F]{4,}/g) || []).filter(w => !['yang','dari','dalam','untuk','dengan','pada','adalah','jumlah','buat','cari','data','kabupaten','kota','tahun','analisis'].includes(w))));
  const chunks = raw
    .split(/(?<=[.!?])\s+|(?:\s{2,})|\n+/)
    .map(s => s.trim())
    .filter(s => s.length >= 25 && s.length <= 500);
  const scored = chunks.map(chunk => {
    const lc = chunk.toLowerCase();
    let score = 0;
    for (const kw of keywords) if (lc.includes(kw)) score += 2;
    if (/\d/.test(chunk)) score += 2;
    if (/(penduduk|jiwa|laki-laki|perempuan|kepadatan|kecamatan|persen|%|ipm|umur|harapan|miskin|kelahiran|kematian|migrasi|sex ratio|rasio|ketergantungan|tfr|bonus demografi)/i.test(chunk)) score += 3;
    if (/(tabel|menurut|tahun 20\d{2}|semester|bps|dukcapil)/i.test(chunk)) score += 2;
    if (/(beranda|login|kontak|kebijakan privasi|hak cipta|all rights reserved)/i.test(lc)) score -= 5;
    return { chunk, score };
  }).filter(x => x.score > 0);
  scored.sort((a,b) => b.score - a.score);
  const out = [];
  const seen = new Set();
  for (const item of scored) {
    const key = item.chunk.toLowerCase().slice(0, 90);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item.chunk);
    if (out.length >= maxPoints) break;
  }
  if (out.length === 0) {
    for (const c of chunks) {
      if (/\d/.test(c) && !/(beranda|login|kontak)/i.test(c)) { out.push(c); if (out.length >= Math.min(6, maxPoints)) break; }
    }
  }
  return out;
}

function refineWebQuery(query) {
  const q = String(query || '').trim();
  const lower = q.toLowerCase();
  let searchQuery = q;
  const notes = [];

  const wantsOfficial = /(sumber resmi|situs resmi|official|pemerintah|go\.id|bps|kemendagri|demografi|penduduk|statistik|jumlah)/i.test(lower);
  const wantsScholar = /(jurnal ilmiah|jurnal|paper|scholar|sinta|garuda|penelitian ilmiah|akademik)/i.test(lower);
  const wantsIndonesia = /(dalam negeri|indonesia|domestik|lokal|\.id)/i.test(lower);
  const wantsNews = /(berita|news|terbaru|update)/i.test(lower);

  // Tambah konteks wilayah umum jika hanya nama kabupaten/kota disebut
  if (/kabupaten\s+sukoharjo|sukoharjo/i.test(lower) && !/jawa\s*tengah|jateng|wonosobo|pringsewu/i.test(lower)) {
    searchQuery += ' Jawa Tengah';
    notes.push('Konteks wilayah: Sukoharjo, Jawa Tengah (bukan Sukoharjo di daerah lain).');
  }

  if (wantsOfficial) {
    if (!/site:/.test(searchQuery)) searchQuery += ' site:go.id';
    notes.push('Prioritaskan sumber resmi (pemerintah/go.id/BPS/instansi resmi).');
  }
  if (wantsScholar) {
    searchQuery += ' (jurnal ilmiah OR site:garuda.kemdikbud.go.id OR site:sinta.kemdikbud.go.id OR site:scholar.google.com)';
    notes.push('Prioritaskan jurnal ilmiah/sumber akademik.');
  }
  if (wantsIndonesia && !wantsOfficial) {
    searchQuery += ' site:.id';
    notes.push('Prioritaskan sumber dalam negeri (.id/Indonesia).');
  }
  if (wantsNews) {
    notes.push('Prioritaskan sumber berita terbaru dan cantumkan tanggal bila ada.');
  }

  return { query: q, searchQuery, notes };
}

async function buildWebContext(query, onProgress) {
  const emit = (data) => { try { if (typeof onProgress === 'function') onProgress(data); } catch {} };
  const refined = refineWebQuery(query);
  emit({ type: 'search', message: 'Mencari di web (PC lokal)...', query: refined.searchQuery });
  const rawResults = await searchWeb(refined.searchQuery, 6);
  const results = filterWebResults(rawResults, refined.query).slice(0, 4);
  emit({ type: 'results', message: `Ditemukan ${results.length} hasil relevan. Membuka sumber...`, results: results.map(r => ({ title: r.title, url: r.url, snippet: r.snippet })) });
  const enriched = [];
  const fetchCount = Math.min(results.length, 3); // hemat token/waktu: buka top 3
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (i < fetchCount) {
      emit({ type: 'fetch', message: `Membuka sumber ${i + 1}/${fetchCount}: ${r.title || r.url}`, url: r.url, title: r.title });
      const page = await fetchPageData(r.url, 7000);
      const text = page.text || '';
      const points = extractRelevantPoints(text, refined.query, 6);
      const images = Array.isArray(page.images) ? page.images.slice(0, 2) : [];
      enriched.push({ ...r, text, points, images, finalUrl: page.finalUrl || r.url });
    } else {
      enriched.push({ ...r, text: '', points: [], images: [], finalUrl: r.url });
    }
  }
  emit({ type: 'done', message: 'Sumber web siap. AI sedang menganalisis...' });

  let context = `Konteks web untuk: "${refined.query}"\n`;
  if (refined.searchQuery !== refined.query) context += `Query: "${refined.searchQuery}"\n`;
  if (refined.notes.length) context += `Catatan: ${refined.notes.slice(0,2).join(' | ')}\n`;
  context += '\n';
  const maxContextChars = 9000;
  for (let i = 0; i < enriched.length; i++) {
    const r = enriched[i];
    let block = `[${i + 1}] ${r.title}\nURL: ${r.url}\n`;
    if (r.snippet) block += `Snippet: ${String(r.snippet).slice(0, 220)}\n`;
    if (Array.isArray(r.images) && r.images.length) {
      block += `Gambar:\n`;
      r.images.slice(0, 2).forEach((img) => { block += `- ${img}\n`; });
    }
    if (Array.isArray(r.points) && r.points.length) {
      block += `Poin:\n`;
      r.points.slice(0, 6).forEach((p) => { block += `- ${String(p).slice(0, 260)}\n`; });
    } else if (r.text) {
      block += `Cuplikan: ${String(r.text).slice(0, 900)}\n`;
    }
    block += '\n';
    if ((context + block).length > maxContextChars) {
      context += `[Sumber lain dipotong untuk hemat token]\n`;
      break;
    }
    context += block;
  }
  context += 'Instruksi: Jawab akurat dari konteks di atas. Prioritaskan sumber resmi. Jika data tidak ada, katakan tidak ditemukan. Sertakan "Sumber" (URL) di akhir.';
  return { context, results: enriched.map(({ title, url, snippet, points, images, finalUrl }) => ({ title, url, snippet, points: (points || []).slice(0,6), images: (images || []).slice(0,2), finalUrl: finalUrl || url })) };
}


module.exports = {
  stripHtml,
  filterWebResults,
  searchWeb,
  fetchPageText,
  fetchPageData,
  extractImageUrls,
  extractRelevantPoints,
  refineWebQuery,
  buildWebContext,
};
