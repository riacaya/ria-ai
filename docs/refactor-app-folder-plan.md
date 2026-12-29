# Rencana Refactor Struktur Folder (Aman) — Pindah Kode ke `app/`

Tujuan: merapikan struktur tanpa memutus runtime Ria AI.
Prinsip: **pisahkan kode app dari data runtime**. Lakukan bertahap, jangan pindah sekaligus.

## Status saat ini (ringkas)
- Kode utama ada di root: `server.js`, `routes/`, `services/`, `lib/`, `public/`, `desktop/`, `scripts/`, `tests/`.
- Data/runtime sudah bercampur: `chats/`, `data/`, `logs/`, `workspace/`, `API/`, `RiaAI.port`.
- Entry/script: `package.json` (`main: server.js`, scripts), `RiaAI-Desktop.bat`, `RiaAI-Server.bat`, `desktop/main.js`.

## Target struktur (disarankan)

```text
D:\ai\
  app\
    server.js
    package.json
    package-lock.json
    jest.config.js
    .stylelintrc.json
    routes\
    services\
    lib\
    public\
    desktop\
    scripts\
    tests\
  data\
    chats\
    logs\
    indexes\
    workspace\
    settings.json
    users.json
  API\
  docs\
  RiaAI-Desktop.bat
  RiaAI-Server.bat
  README.md
```

Catatan: `data/` opsional tahap 2. Tahap 1 bisa hanya memindahkan kode ke `app/` dulu.

## Fase 0 — Persiapan (wajib)
- [ ] Tutup Ria AI server/desktop.
- [ ] Backup/copy folder `D:\ai` (karena bukan git repo).
- [ ] Catat file yang tidak boleh hilang: `API/`, `chats/`, `data/`, `logs/`, `workspace/`.
- [ ] Pastikan baseline lulus: `node scripts/check-syntax.js` dan `npx jest --runInBand`.

## Fase 1 — Pindahkan kode ke `app/` (tanpa ubah perilaku)
Buat folder `app/` lalu pindahkan hanya kode:

Pindah ke `app/`:
- `server.js`
- `routes/`
- `services/`
- `lib/`
- `public/`
- `desktop/`
- `scripts/`
- `tests/`
- `package.json`
- `package-lock.json`
- `jest.config.js`
- `.stylelintrc.json` (jika dipakai)
- `requirements-python.txt` (jika masih dipakai)

Tetap di root (sementara):
- `RiaAI-Desktop.bat`
- `RiaAI-Server.bat`
- `API/`
- `chats/`
- `data/`
- `logs/`
- `workspace/`
- `docs/`
- `RiaAI.port`, `RiaAI.ico` (aset/runtime)

## Fase 2 — Sesuaikan path/entry (daftar wajib dicek)

### 1) `app/package.json`
- [ ] `main` tetap `server.js` (karena package.json ikut pindah ke `app/`).
- [ ] Script tetap relatif (`node server.js`, `node scripts/check-syntax.js`, dll).
- [ ] Script `desktop`: pastikan menunjuk `electron desktop/main.js` dari dalam `app/`.

### 2) Batch launcher (root)
- [ ] `RiaAI-Server.bat`: jalankan dari `app/` (contoh `cd /d %~dp0app` lalu `node server.js`).
- [ ] `RiaAI-Desktop.bat`: jalankan `npm run desktop` dari `app/`.
- [ ] Pastikan working dir yang diharapkan jelas (working dir app vs lokasi data).

### 3) `app/server.js`
- [ ] Cek `BASE_DIR` / `__dirname` asumsi. Saat ini banyak path relatif ke root project.
- [ ] Pastikan path ke:
  - `public/` (static)
  - `routes/`, `services/`, `lib/` (require relatif aman jika ikut pindah)
  - `API/` config
  - `data/`/`chats/`/`logs/`/`workspace/`
- [ ] Jika data tetap di root, gunakan path eksplisit `path.resolve(__dirname, '..', 'data')` (atau konstanta terpusat).

### 4) `app/desktop/main.js`
- [ ] Cek require ke `../server` / preload path / icon path.
- [ ] Cek path `RiaAI.ico` / `RiaAI.port` (jika tetap di root, arahkan ke `..`).
- [ ] Cek cwd saat spawn server.

### 5) `app/lib/settings.js`, `app/lib/users.js`, `app/lib/chats.js`, `app/lib/logger.js`
- [ ] Pastikan lokasi file data tidak ikut pindah ke `app/` tanpa sengaja.
- [ ] Pusatkan `DATA_DIR` (disarankan): satu helper untuk root data.
- [ ] Pastikan folder `logs/`, `data/indexes/`, `chats/` dibuat otomatis.

### 6) `app/routes/*` dan `app/services/*`
- [ ] Cari path hardcoded ke `D:\ai` (hindari hardcode; gunakan config/BASE_DIR/DATA_DIR).
- [ ] Cek khusus:
  - `routes/staticRoutes.js` (public dir)
  - `routes/systemRoutes.js` / `projectIndexService` (BASE_DIR/data indexes)
  - `routes/chatRoutes.js` (chats dir)
  - `services/processService.js` / `systemService.js` (cwd/workspace asumsi)

### 7) `app/public/*`
- [ ] Biasanya aman karena path relatif web (`/api/...`, `agent-config.js`), tapi cek fetch/path hardcoded.
- [ ] Cek referensi asset/icon.

### 8) `tests/` dan `jest.config.js`
- [ ] Update path jika test mengasumsikan root lama.
- [ ] Jalankan dari `app/` (`cd app && npx jest --runInBand`).

## Fase 3 — Pisahkan data runtime ke `data/` (opsional, tahap berikutnya)
Setelah fase 1 stabil:
- [ ] Pindahkan `chats/` -> `data/chats/`
- [ ] Pindahkan `logs/` -> `data/logs/`
- [ ] Pindahkan `workspace/` -> `data/workspace/`
- [ ] Pindahkan `data/indexes/` tetap (sudah sesuai)
- [ ] Pertimbangkan `API/settings.json` / user config ke `data/` (hati-hati secret/config)

Lakukan dengan adapter path (cek lokasi baru dulu, fallback lokasi lama) agar data lama tetap terbaca.

## Pola path yang disarankan (untuk implementasi nanti)
Definisikan konstanta terpusat (mis. `lib/paths.js`):
- `APP_DIR = __dirname/..` (folder `app/`)
- `ROOT_DIR = path.resolve(APP_DIR, '..')`
- `DATA_DIR = path.resolve(ROOT_DIR, 'data')`
- `PUBLIC_DIR = path.resolve(APP_DIR, 'public')`
- `CHATS_DIR = path.join(DATA_DIR, 'chats')`
- `LOGS_DIR = path.join(DATA_DIR, 'logs')`
- `WORKSPACE_DIR` dari settings (default `data/workspace`)

## Checklist verifikasi setelah refactor
- [ ] `cd app && node scripts/check-syntax.js`
- [ ] `cd app && npx jest --runInBand`
- [ ] `cd app && node server.js` lalu buka app
- [ ] Login/register normal
- [ ] List folder / read file / save settings normal
- [ ] Chat kirim + history tersimpan
- [ ] `/api/health` OK
- [ ] `/api/project-index` dan `/api/repo-map` OK
- [ ] Desktop app bisa start (`RiaAI-Desktop.bat`)

## Risiko utama
- Path relatif pecah (paling sering: `public`, `API`, `data/chats/logs`, `RiaAI.port`).
- Launcher `.bat` masih menjalankan dari root lama.
- CWD berubah sehingga file runtime dibuat di folder salah.
- Test/script gagal karena asumsi working directory.

## Rekomendasi eksekusi
Lakukan **Fase 1 dulu saja** (kode ke `app/`), stabilkan, baru Fase 3 (data ke `data/`). Ini paling minim risiko untuk project yang belum pakai git.
