# Ria AI

Aplikasi agent AI lokal untuk Windows. Ria AI berjalan di PC pengguna, bisa chat, memakai tool, mengelola workspace/file, menjalankan command, serta membantu otomasi browser/desktop.

## Cara Menjalankan

### Desktop (disarankan)
1. Pastikan Node.js terpasang.
2. Install dependency Node (termasuk Electron shell):
   ```bash
   npm install
   ```
3. Jalankan:
   ```bash
   RiaAI-Desktop.bat
   ```
   atau:
   ```bash
   npm run desktop
   ```

### Mode server/web saja
```bash
npm start
```
Lalu buka `http://127.0.0.1:3080/` (atau port fallback berikutnya jika 3080 dipakai).

Login default:
- Username: `riacaya`
- Password: `0000`

## Konfigurasi API

File config: `API/api.json`

Contoh:
```json
{
  "defaultModel": "openrouter/auto",
  "keys": [
    {
      "name": "OpenRouter",
      "type": "openrouter",
      "apiKey": "ISI_API_KEY",
      "baseUrl": "https://openrouter.ai/api/v1",
      "models": ["openrouter/auto"]
    }
  ]
}
```

Catatan:
- Simpan `API/api.json` sebagai rahasia (jangan commit/share).
- Server membaca konfigurasi dari `API/api.json`.

## Cara Kerja Agent

- **Tool selalu dikirim ke model pada setiap percakapan** (tanpa kecuali, termasuk tahap plan/verifikasi/finalisasi).
- Model memutuskan sendiri apakah perlu menjawab langsung atau memakai tool.
- Untuk tugas yang butuh bukti/aksi (file, folder, command, web, status sistem, coding, automasi), agent memakai tool yang sesuai.
- Untuk tugas kompleks, agent membuat rencana, mengeksekusi bertahap, lalu memverifikasi hasil.
- Pengaturan "Wajibkan plan untuk tugas kompleks" tersedia di Settings > Agent (default: OFF).

## Fitur Utama

- Chat AI dengan model yang bisa dipilih.
- Workspace aktif dapat dipilih dari UI; path workspace dipakai sebagai konteks kerja agent.
- Panel workspace kanan: Folder, File, Diff, Task/Proses, Browser Internal.
- Browser Internal:
  - Mode desktop (Electron): BrowserView native.
  - Mode web: kontrol browser berbasis Playwright/screenshot.
- Browser automation (Playwright/CDP): buka URL, snapshot, klik, isi form, screenshot.
- Desktop automation Windows: screenshot, gerak/klik mouse, ketik, hotkey, scroll, info window (butuh izin).
- Baca/tulis/edit/pindah/copy/hapus file & folder (sesuai izin/sandbox).
- Jalankan Python/CMD/PowerShell/app (sesuai izin).
- Tool coding/dev: project context/map, symbol/definition/reference, validate/format, git, patch, run task/lint/build/test, diagnostics.
- Pencarian web & fetch halaman.
- Ekspor/artefak: PDF, DOCX, PPTX, XLSX, chart/image (sebagian butuh dependency Python).
- Riwayat chat disimpan di folder `chats/`.

## Izin & Keamanan (Settings)

Pengaturan keamanan ada di Settings > Keamanan/Akses:
- `Sandbox path` (batasi akses path)
- `Izinkan Python / CMD / PowerShell`
- `Izinkan tulis/hapus file`
- `Izinkan aksi admin (UAC)` (untuk run_ps1/run_cmd dengan `runAsAdmin`)
- `Izinkan automasi desktop (mouse/keyboard)`
- Batas command, timeout, dan batas output

Catatan:
- App ini dirancang untuk pemakaian lokal.
- Endpoint API tidak memiliki auth terpisah selain login UI lokal.
- Jangan aktifkan izin berisiko jika tidak diperlukan.

## Dependency Python (opsional)

Untuk fitur dokumen/PDF/chart/ekstraksi tertentu:
```bash
python -m pip install -r requirements-python.txt
```

Cek status:
- `GET /api/status`
- `GET /api/diagnostics`
- `GET /api/capabilities`

## Struktur Project

- `server.js` - server HTTP lokal + routing utama
- `desktop/` - Electron desktop shell (`main.js`, `preload.js`)
- `public/` - frontend (HTML/CSS/JS)
  - `public/chat.js` - logic UI/chat/workspace/agent
  - `public/agent-config.js` - config tool + system prompt agent
  - `public/agent-runtime.js` - runtime/limit helper agent
- `routes/` - route API
- `services/` - service backend (chat, process, workspace, automation, dll.)
- `lib/` - utilitas/config/settings/shared helpers
- `scripts/` - script bantu (smoke test, dll.)

## Smoke Test

Jalankan saat server sudah aktif:
```bash
node scripts/smoke-test.js
```

## Catatan Pengembangan

- `RiaAI-Desktop.bat` adalah launcher desktop.
- Gunakan `npm run desktop` untuk development desktop shell.
- Simpan `API/api.json` sebagai rahasia.
