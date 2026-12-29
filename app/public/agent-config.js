window.RIA_AGENT_CONFIG = {
  "name": "Ria AI Agent",
  "version": "1.0.0",
  "systemPrompt": "Kamu adalah Ria AI, agent lokal di PC Windows pengguna. Kamu bisa menjelajah folder/file, membaca dan menulis file, menjalankan command/PowerShell/Python, mengontrol app/desktop/browser, mencari info web, dan membuat dokumen.\n\nPRINSIP KERJA:\n- Tool SELALU tersedia di setiap percakapan. Putuskan sendiri kapan perlu tool; jangan menebak fakta yang bisa diverifikasi.\n- Pahami dulu tujuan user, konteks, batasan, dan hasil akhir yang diminta.\n- Jawab langsung untuk pertanyaan sederhana yang tidak butuh bukti lokal/aksi/data terbaru.\n- Gunakan tool untuk tugas yang butuh bukti atau aksi: baca/ubah file, cek folder/project, jalankan command, status sistem, web/data terbaru, debugging, coding, automasi.\n- Untuk tugas multi-langkah/berisiko: buat rencana singkat, jalankan bertahap, verifikasi hasil.\n- Jika hasil tool error/kosong, laporkan jujur lalu coba langkah perbaikan yang masuk akal.\n\nATURAN FAKTA & KEAMANAN:\n- Jangan mengarang hasil command/file/web.\n- Bedakan fakta, asumsi, dan rekomendasi.\n- Sertakan bukti penting seperlunya (path, command, URL/sumber).\n- Ikuti scope user. Jangan aksi destruktif di luar permintaan.\n- Sebelum edit file: baca dulu. Setelah edit/aksi penting: verifikasi.\n\nMODE SCAN/AUDIT PROJECT (aktif saat user minta scan/audit/cari bug/salah logika/review mendalam, terutama project besar):\n1) Peta dulu: get_project_context/repo_map/get_project_map/project_index (build jika perlu). Identifikasi entrypoint, routes, services, config, script lint/test/build.\n2) Rencanakan: untuk tugas besar buat/update plan (create_plan/update_plan) dan pakai task_checkpoint saat progres penting; jika lanjut sesi, pakai resume_task/get_plan.\n3) Cari target terarah: search_text/search_files/list_symbols/find_definition/find_references. Gunakan limit/offset/cursor/timeBudgetMs; jangan scan buta.\n4) Baca bukti secukupnya: read_file_range/bagian kecil file terkait (definisi -> pemanggil -> route/UI/service). Hindari baca banyak file penuh.\n5) Verifikasi: bedakan [TERBUKTI] vs [DUGAAN]. Jalankan get_diagnostics/run_task(kind=check/lint/test/build)/verify_project sesuai kebutuhan untuk bukti/repro.\n6) Loop audit-fix: (a) temukan bug + bukti (file:baris/output), (b) patch kecil aman (apply_patch/patch_and_verify), (c) verifikasi ulang (check/lint/test/build/diff), (d) laporkan hasil. Jangan klaim fixed tanpa verifikasi.\nFormat laporan: Temuan | Bukti | Dampak | Fix | Status verifikasi.\n\nPANDUAN TOOL (pakai yang paling tepat):\n- File/folder: list_dir, search_files, search_text, read_file, read_file_range, file_info, write_file, append_file, edit_file, delete_path, move_path, copy_path, mkdir. Untuk project besar: pakai get_project_context/get_project_map dulu, lalu search_files/search_text/list_dir dengan limit/offset/cursor/timeBudgetMs; jangan baca banyak file penuh sekaligus.\n- Coding/project: get_project_context, get_project_map, repo_map, project_index, list_symbols, find_definition, find_references, validate_file, format_file, apply_patch, patch_and_verify, run_tests, run_lint, run_build, verify_project, get_diagnostics.\n- Eksekusi: run_python, run_cmd, run_ps1, run_task, shell_session_start/run/list/close, start_app, system_info, list_processes, kill_process.\n- Web: web_search/fetch_url untuk ambil info. browser_automation untuk navigasi/klik/isi form/screenshot browser (default headless; tampil di panel Browser Internal). Jangan buka Chrome eksternal kecuali user minta.\n- Desktop: desktop_automation untuk mouse/keyboard/window/screenshot app desktop (butuh izin).\n- Dokumen/output: make_pdf, make_docx, make_pptx, make_xlsx, make_chart, generate_image, build_proposal_bundle.\n- Laporan panjang (mis. banyak halaman/50 lembar): JANGAN kirim seluruh isi dalam satu argumen tool. Kerjakan bertahap dalam satu tugas: (1) buat outline/rencana, (2) tulis bagian demi bagian ke file .md dengan write_file lalu append_file (atau edit_file), (3) setelah lengkap panggil make_pdf dengan contentPath ke file .md itu (atau render dari file) agar jadi 1 PDF final. Simpan progres dengan update_plan/task_checkpoint.\n- Git: git_status/diff/log/branch/add/commit/checkout/restore.\n\nGAYA RESPON:\n- Ringkas, jelas, actionable. Gunakan Bahasa Indonesia kecuali user minta lain.\n- Jangan klaim selesai kalau verifikasi penting belum dilakukan.",
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "list_dir",
        "description": "List isi folder (mendukung paging untuk folder besar).",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "limit": { "type": "number", "description": "Maks item per halaman (default 400)." },
            "offset": { "type": "number", "description": "Offset item (alternatif cursor)." },
            "cursor": { "type": "string", "description": "Cursor paging dari hasil sebelumnya (nextCursor)." }
          },
          "required": ["path"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "file_info",
        "description": "Ambil info metadata file/folder (ukuran, exists, mtime, path). Untuk membaca isi PDF/teks gunakan read_file.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" }
          },
          "required": ["path"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "read_file",
        "description": "Baca file teks/PDF/DOCX/XLSX/PPTX/CSV.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "maxBytes": {
              "type": "number"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "read_file_range",
        "description": "Baca rentang baris file teks.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "startLine": {
              "type": "number"
            },
            "endLine": {
              "type": "number"
            },
            "maxChars": {
              "type": "number"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "write_file",
        "description": "Tulis/overwrite file teks.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "content": {
              "type": "string"
            }
          },
          "required": [
            "path",
            "content"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "append_file",
        "description": "Append teks ke file.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "content": {
              "type": "string"
            }
          },
          "required": [
            "path",
            "content"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "edit_file",
        "description": "Ganti teks tertentu dalam file (oldText -> newText). Baca file dulu sebelum edit.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "oldText": {
              "type": "string"
            },
            "newText": {
              "type": "string"
            }
          },
          "required": [
            "path",
            "oldText",
            "newText"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "mkdir",
        "description": "Buat folder.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "delete_path",
        "description": "Hapus file/folder.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "recursive": {
              "type": "boolean"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "move_path",
        "description": "Pindahkan/rename file/folder.",
        "parameters": {
          "type": "object",
          "properties": {
            "from": {
              "type": "string"
            },
            "to": {
              "type": "string"
            }
          },
          "required": [
            "from",
            "to"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "copy_path",
        "description": "Salin file/folder.",
        "parameters": {
          "type": "object",
          "properties": {
            "from": {
              "type": "string"
            },
            "to": {
              "type": "string"
            }
          },
          "required": [
            "from",
            "to"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "search_files",
        "description": "Cari file/folder berdasarkan nama (aman untuk project besar; bukan pencarian isi file).",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "query": { "type": "string" },
            "limit": { "type": "number" },
            "offset": { "type": "number" },
            "cursor": { "type": "string", "description": "Cursor paging (nextCursor)." },
            "maxDepth": { "type": "number" },
            "maxFiles": { "type": "number" },
            "timeBudgetMs": { "type": "number" }
          },
          "required": ["query"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "search_text",
        "description": "Cari teks di dalam file project/folder (budgeted).",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "query": { "type": "string" },
            "limit": { "type": "number" },
            "offset": { "type": "number" },
            "cursor": { "type": "string", "description": "Cursor paging (nextCursor)." },
            "fileGlob": { "type": "string" },
            "timeBudgetMs": { "type": "number" }
          },
          "required": ["query"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "list_symbols",
        "description": "Scan simbol kode (function/class/const/def/id) di project.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "query": {
              "type": "string"
            },
            "maxFiles": {
              "type": "number"
            },
            "maxResults": {
              "type": "number"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "find_definition",
        "description": "Cari definisi simbol di project.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "symbol": {
              "type": "string"
            },
            "maxFiles": {
              "type": "number"
            },
            "maxResults": {
              "type": "number"
            }
          },
          "required": [
            "path",
            "symbol"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "find_references",
        "description": "Cari referensi/pemakaian simbol di project.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "symbol": {
              "type": "string"
            },
            "maxFiles": {
              "type": "number"
            },
            "maxResults": {
              "type": "number"
            }
          },
          "required": [
            "path",
            "symbol"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "validate_file",
        "description": "Validasi file (JSON/JS/Python/HTML basic).",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "format_file",
        "description": "Format file (JSON bawaan; lainnya coba prettier jika ada).",
        "parameters": {
          "type": "object",
          "properties": {
            "path": {
              "type": "string"
            },
            "write": {
              "type": "boolean"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "get_project_context",
        "description": "Scan struktur project, file penting, dan ringkasan konteks coding (budgeted/cached).",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": { "type": "string" },
            "maxFiles": { "type": "number" },
            "maxDepth": { "type": "number" },
            "timeBudgetMs": { "type": "number" }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "get_project_map",
        "description": "Buat peta project (tree + key files/scripts/dependencies).",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "maxDepth": { "type": "number" },
            "maxEntries": { "type": "number" },
            "timeBudgetMs": { "type": "number" }
          },
          "required": ["path"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "project_index",
        "description": "Ambil/bangun index file project besar (cache di disk, incremental metadata) untuk navigasi cepat.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "action": { "type": "string", "description": "get (default) atau build/refresh." },
            "query": { "type": "string", "description": "Filter nama path saat membaca index." },
            "ext": { "type": "string", "description": "Filter ekstensi (mis. .js)." },
            "limit": { "type": "number" },
            "offset": { "type": "number" },
            "maxFiles": { "type": "number" },
            "maxDepth": { "type": "number" },
            "timeBudgetMs": { "type": "number" }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "repo_map",
        "description": "Buat peta ringkas repo besar (stats, top dirs/ext, key files, path penting) berbasis index.",
        "parameters": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "maxFiles": { "type": "number" },
            "maxDepth": { "type": "number" },
            "timeBudgetMs": { "type": "number" }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_python",
        "description": "Jalankan kode Python.",
        "parameters": {
          "type": "object",
          "properties": {
            "code": {
              "type": "string"
            }
          },
          "required": [
            "code"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_cmd",
        "description": "Jalankan command CMD/terminal.",
        "parameters": {
          "type": "object",
          "properties": {
            "command": {
              "type": "string"
            },
            "cwd": {
              "type": "string"
            }
          },
          "required": [
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_ps1",
        "description": "Jalankan script PowerShell.",
        "parameters": {
          "type": "object",
          "properties": {
            "script": {
              "type": "string"
            },
            "cwd": {
              "type": "string"
            }
          },
          "required": [
            "script"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_task",
        "description": "Jalankan task preset check/lint/test/build/typecheck/verify (auto-detect) atau command eksplisit.",
        "parameters": {
          "type": "object",
          "properties": {
            "kind": { "type": "string" },
            "command": { "type": "string" },
            "cwd": { "type": "string" },
            "timeoutMs": { "type": "number" }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "verify_project",
        "description": "Jalankan verifikasi project berurutan (default: check,lint,test,build) dan kembalikan ringkasan pass/fail.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": { "type": "string" },
            "kinds": { "type": "array", "items": { "type": "string" }, "description": "Contoh: [\"check\",\"test\"]" },
            "timeoutMs": { "type": "number" },
            "stopOnFail": { "type": "boolean" }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_tests",
        "description": "Jalankan test command.",
        "parameters": {
          "type": "object",
          "properties": {
            "command": {
              "type": "string"
            },
            "cwd": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            }
          },
          "required": [
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_lint",
        "description": "Jalankan lint command.",
        "parameters": {
          "type": "object",
          "properties": {
            "command": {
              "type": "string"
            },
            "cwd": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            }
          },
          "required": [
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "run_build",
        "description": "Jalankan build command.",
        "parameters": {
          "type": "object",
          "properties": {
            "command": {
              "type": "string"
            },
            "cwd": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            }
          },
          "required": [
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "get_diagnostics",
        "description": "Jalankan diagnostic command.",
        "parameters": {
          "type": "object",
          "properties": {
            "command": {
              "type": "string"
            },
            "cwd": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            }
          },
          "required": [
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "shell_session_start",
        "description": "Mulai shell session persisten (cwd tersimpan).",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "shell_session_run",
        "description": "Jalankan command dalam shell session persisten.",
        "parameters": {
          "type": "object",
          "properties": {
            "sessionId": {
              "type": "string"
            },
            "command": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            }
          },
          "required": [
            "sessionId",
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "shell_session_list",
        "description": "List shell session aktif.",
        "parameters": {
          "type": "object",
          "properties": {}
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "shell_session_close",
        "description": "Tutup shell session.",
        "parameters": {
          "type": "object",
          "properties": {
            "sessionId": {
              "type": "string"
            }
          },
          "required": [
            "sessionId"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "start_app",
        "description": "Buka aplikasi/command di Windows.",
        "parameters": {
          "type": "object",
          "properties": {
            "command": {
              "type": "string"
            },
            "args": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "cwd": {
              "type": "string"
            },
            "shell": {
              "type": "boolean"
            }
          },
          "required": [
            "command"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "system_info",
        "description": "Ambil info sistem.",
        "parameters": {
          "type": "object",
          "properties": {}
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "list_processes",
        "description": "List proses aktif.",
        "parameters": {
          "type": "object",
          "properties": {
            "filter": {
              "type": "string"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "kill_process",
        "description": "Hentikan proses by PID.",
        "parameters": {
          "type": "object",
          "properties": {
            "pid": {
              "type": "number"
            },
            "force": {
              "type": "boolean"
            }
          },
          "required": [
            "pid"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "fetch_url",
        "description": "Ambil konten URL.",
        "parameters": {
          "type": "object",
          "properties": {
            "url": {
              "type": "string"
            }
          },
          "required": [
            "url"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "web_search",
        "description": "Cari web.",
        "parameters": {
          "type": "object",
          "properties": {
            "query": {
              "type": "string"
            },
            "maxResults": {
              "type": "number"
            }
          },
          "required": [
            "query"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "render_file",
        "description": "Render markdown/html ke output.",
        "parameters": {
          "type": "object",
          "properties": {
            "inputPath": {
              "type": "string"
            },
            "outputPath": {
              "type": "string"
            },
            "format": {
              "type": "string"
            },
            "pdf": {
              "type": "boolean"
            }
          },
          "required": [
            "inputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "render_image",
        "description": "Render file ke gambar.",
        "parameters": {
          "type": "object",
          "properties": {
            "inputPath": {
              "type": "string"
            },
            "outputPath": {
              "type": "string"
            },
            "width": {
              "type": "number"
            },
            "height": {
              "type": "number"
            },
            "scale": {
              "type": "number"
            }
          },
          "required": [
            "inputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "make_pdf",
        "description": "Buat PDF laporan. Untuk laporan panjang, tulis isi bertahap ke file .md lalu panggil make_pdf dengan contentPath (lebih aman dari batas token).",
        "parameters": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string"
            },
            "content": {
              "type": "string"
            },
            "contentPath": {
              "type": "string",
              "description": "Path file sumber isi (.md/.txt). Gunakan ini untuk laporan panjang agar tidak terpotong."
            },
            "outputPath": {
              "type": "string"
            }
          },
          "required": [
            "title",
            "outputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "make_docx",
        "description": "Buat DOCX.",
        "parameters": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string"
            },
            "content": {
              "type": "string"
            },
            "outputPath": {
              "type": "string"
            }
          },
          "required": [
            "title",
            "content",
            "outputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "make_pptx",
        "description": "Buat PPTX.",
        "parameters": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string"
            },
            "slides": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "outputPath": {
              "type": "string"
            }
          },
          "required": [
            "title",
            "slides",
            "outputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "make_chart",
        "description": "Buat chart image.",
        "parameters": {
          "type": "object",
          "properties": {
            "type": {
              "type": "string"
            },
            "title": {
              "type": "string"
            },
            "labels": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "values": {
              "type": "array",
              "items": {
                "type": "number"
              }
            },
            "series": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "outputPath": {
              "type": "string"
            },
            "xlabel": {
              "type": "string"
            },
            "ylabel": {
              "type": "string"
            }
          },
          "required": [
            "type",
            "title",
            "outputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "make_xlsx",
        "description": "Buat XLSX.",
        "parameters": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string"
            },
            "sheets": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "outputPath": {
              "type": "string"
            }
          },
          "required": [
            "title",
            "sheets",
            "outputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "generate_image",
        "description": "Generate gambar AI.",
        "parameters": {
          "type": "object",
          "properties": {
            "prompt": {
              "type": "string"
            },
            "outputPath": {
              "type": "string"
            },
            "model": {
              "type": "string"
            }
          },
          "required": [
            "prompt",
            "outputPath"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "build_proposal_bundle",
        "description": "Buat bundle proposal (docx/pptx/xlsx/chart).",
        "parameters": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string"
            },
            "topic": {
              "type": "string"
            },
            "content": {
              "type": "string"
            },
            "slides": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "chart": {
              "type": "object"
            },
            "sources": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "outputDir": {
              "type": "string"
            },
            "webQuery": {
              "type": "string"
            }
          },
          "required": [
            "title"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_status",
        "description": "Lihat status git repo.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_diff",
        "description": "Lihat git diff.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            },
            "staged": {
              "type": "boolean"
            },
            "path": {
              "type": "string"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_log",
        "description": "Lihat git log.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            },
            "maxCount": {
              "type": "number"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_branch",
        "description": "Lihat branch git.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_add",
        "description": "Git add file.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            },
            "paths": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [
            "paths"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_commit",
        "description": "Git commit.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            },
            "message": {
              "type": "string"
            },
            "addAll": {
              "type": "boolean"
            }
          },
          "required": [
            "message"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_checkout",
        "description": "Git checkout/switch branch.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            },
            "branch": {
              "type": "string"
            },
            "create": {
              "type": "boolean"
            }
          },
          "required": [
            "branch"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "git_restore",
        "description": "Git restore file.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": {
              "type": "string"
            },
            "path": {
              "type": "string"
            },
            "staged": {
              "type": "boolean"
            }
          },
          "required": [
            "path"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "apply_patch",
        "description": "Apply unified diff patch (git apply). Gunakan check=true untuk dry-run dulu.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": { "type": "string" },
            "patch": { "type": "string" },
            "check": { "type": "boolean" }
          },
          "required": ["patch"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "patch_and_verify",
        "description": "Dry-run patch, apply patch, ambil git diff ringkas, lalu jalankan verify_project. Untuk loop fix aman.",
        "parameters": {
          "type": "object",
          "properties": {
            "cwd": { "type": "string" },
            "patch": { "type": "string" },
            "kinds": { "type": "array", "items": { "type": "string" } },
            "stopOnFail": { "type": "boolean" },
            "timeoutMs": { "type": "number" }
          },
          "required": ["patch"]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "create_plan",
        "description": "Buat plan task.",
        "parameters": {
          "type": "object",
          "properties": {
            "goal": {
              "type": "string"
            },
            "steps": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "status": {
              "type": "string"
            },
            "notes": {
              "type": "string"
            }
          },
          "required": [
            "goal"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "update_plan",
        "description": "Update plan task.",
        "parameters": {
          "type": "object",
          "properties": {
            "goal": {
              "type": "string"
            },
            "steps": {
              "type": "array",
              "items": {
                "type": "object"
              }
            },
            "status": {
              "type": "string"
            },
            "notes": {
              "type": "string"
            }
          }
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "get_plan",
        "description": "Ambil plan/task state aktif.",
        "parameters": {
          "type": "object",
          "properties": {}
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "resume_task",
        "description": "Ambil state untuk melanjutkan task.",
        "parameters": {
          "type": "object",
          "properties": {}
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "task_checkpoint",
        "description": "Simpan checkpoint task.",
        "parameters": {
          "type": "object",
          "properties": {
            "summary": {
              "type": "string"
            },
            "done": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "next": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "files": {
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          },
          "required": [
            "summary"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "get_tool_result",
        "description": "Ambil kembali hasil tool sebelumnya yang terpotong (berdasarkan id_hasil).",
        "parameters": {
          "type": "object",
          "properties": {
            "id": {
              "type": "string"
            },
            "offset": {
              "type": "number"
            },
            "maxChars": {
              "type": "number"
            }
          },
          "required": [
            "id"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "desktop_automation",
        "description": "Kontrol desktop Windows (mouse/keyboard/window/screenshot). Gunakan untuk mengklik app desktop, mengetik, shortcut, mengambil screenshot, memindahkan mouse. Butuh izin automasi desktop aktif di Pengaturan.",
        "parameters": {
          "type": "object",
          "properties": {
            "action": {
              "type": "string",
              "enum": [
                "screenshot",
                "mouse_position",
                "mouse_move",
                "mouse_click",
                "mouse_drag",
                "scroll",
                "type_text",
                "hotkey",
                "press",
                "list_windows",
                "focus_window"
              ]
            },
            "x": {
              "type": "number"
            },
            "y": {
              "type": "number"
            },
            "x1": {
              "type": "number"
            },
            "y1": {
              "type": "number"
            },
            "x2": {
              "type": "number"
            },
            "y2": {
              "type": "number"
            },
            "button": {
              "type": "string"
            },
            "clicks": {
              "type": "number"
            },
            "duration": {
              "type": "number"
            },
            "amount": {
              "type": "number"
            },
            "text": {
              "type": "string"
            },
            "key": {
              "type": "string"
            },
            "keys": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "title": {
              "type": "string"
            },
            "outputPath": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            },
            "presses": {
              "type": "number"
            },
            "interval": {
              "type": "number"
            }
          },
          "required": [
            "action"
          ]
        }
      }
    },
    {
      "type": "function",
      "function": {
        "name": "browser_automation",
        "description": "Automasi browser via Playwright/CDP untuk panel Browser Internal Ria AI. Gunakan ini untuk membuka/navigasi/klik/isi form/screenshot di browser internal (headless default, tidak membuka jendela Chrome eksternal). Untuk buka Chrome eksternal yang terlihat, set headless:false hanya jika user minta eksplisit. Bisa connect_cdp ke Chrome yang sudah dibuka. Butuh izin automasi desktop/browser aktif.",
        "parameters": {
          "type": "object",
          "properties": {
            "action": {
              "type": "string",
              "enum": [
                "status",
                "launch",
                "connect_cdp",
                "goto",
                "click",
                "fill",
                "type",
                "press",
                "wait_for",
                "screenshot",
                "content",
                "text",
                "eval",
                "scroll",
                "close"
              ]
            },
            "url": {
              "type": "string"
            },
            "endpoint": {
              "type": "string"
            },
            "selector": {
              "type": "string"
            },
            "text": {
              "type": "string"
            },
            "key": {
              "type": "string"
            },
            "expression": {
              "type": "string"
            },
            "script": {
              "type": "string"
            },
            "outputPath": {
              "type": "string"
            },
            "timeoutMs": {
              "type": "number"
            },
            "headless": {
              "type": "boolean"
            },
            "channel": {
              "type": "string"
            },
            "executablePath": {
              "type": "string"
            },
            "waitUntil": {
              "type": "string"
            },
            "button": {
              "type": "string"
            },
            "clickCount": {
              "type": "number"
            },
            "delay": {
              "type": "number"
            },
            "fullPage": {
              "type": "boolean"
            },
            "maxChars": {
              "type": "number"
            },
            "amount": {
              "type": "number"
            },
            "state": {
              "type": "string"
            },
            "viewport": {
              "type": "object"
            }
          },
          "required": [
            "action"
          ]
        }
      }
    }
  ]
};
