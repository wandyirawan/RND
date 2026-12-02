# RND → R&D Procurement & To-Do OS

> *RND (baca: ar-en-de). Bukan cuma "R&D" — ini **Procurement & To-Do OS** buat tim R&D, biar riset yang ketahanan pangan nggak cuma jadi catatan di chat yang ilang.*

**Keluarga Rumman** = pome (Dashboard) + salak (IAM) + granate (pegawesi) + jambu (infra) + **RND** (procurement R&D).

Dashboard & tooling procurement tim R&D: daftar item yang mau dibeli, rekap vendor & pembayaran, dan jadwal jatuh tempo. Dibangun dengan **Bun + Hono + HTMX + daisyUI + SQLite** — pola aplikasi Rumman: server-rendered, nol build step, satu file DB.

**Suka React/Next?** Fork aja. Tapi jangan kaget kalau dibanding pome, repo ini dua kali lebih kecil dependency-nya. 😄

## Filosofi

- **Server-rendered** — HTML digenerate di server, interaktivitas via HTMX partial. Nggak ada SPA, nggak ada bundler.
- **Nol build step** — CSS & JS di-vendor langsung ke `public/`. Clone → `bun install` → jalan.
- **SQLite satu file** — `bun:sqlite` native, tanpa ORM, schema idempotent di-boot.
- **Uang = integer** — rupiah disimpan tanpa desimal (`harga INTEGER`). Selamanya.

## Stack

| Layer | Choice |
|---|---|
| Runtime | [Bun](https://bun.sh) 1.4+ |
| Framework | [Hono](https://hono.dev) (TS, type-safe) |
| Frontend | [HTMX](https://htmx.org) 2.0.7 (vendored) |
| CSS | [daisyUI](https://daisyui.com) 5.13.x (vendored, pre-built CSS) |
| DB | [bun:sqlite](https://bun.com/docs/api/sqlite) — file `rnd.db` |

## Struktur

```
RND/
├── src/
│   ├── index.ts          # Hono app + error handler (/healthz, API vs HTML)
│   ├── db.ts             # bun:sqlite init + schema bootstrap
│   ├── schema.sql        # DDL idempotent (CREATE TABLE IF NOT EXISTS)
│   ├── routes/           # modul per halaman (dashboard, items, vendors, ...)
│   └── views/            # layout.ts (shell HTML) + esc.ts (escape helper)
├── public/
│   ├── htmx.min.js       # vendored dari unpkg (htmx.org@2.0.7)
│   └── css/
│       ├── daisyui.css   # vendored dari jsdelivr (daisyui@5 pre-built)
│       └── app.css       # glue layout kita sendiri
├── .env.example
└── LICENSE               # Apache-2.0
```

## Quick Start

```bash
# 1. Clone & masuk
git clone https://github.com/wandyirawan/RND.git && cd RND

# 2. Env
cp .env.example .env   # lalu isi SESSION_SECRET dengan openssl rand -hex 32

# 3. Install & jalan
bun install
bun run dev            # http://localhost:4025
```

`bun test` buat test suite (10 test: schema init, healthz, layout, error handler).

## Aset vendored (tanpa CDN di runtime)

| File | Sumber | Cara produksi |
|---|---|---|
| `public/htmx.min.js` | `https://unpkg.com/htmx.org@2.0.7/dist/htmx.min.js` | download langsung, commit apa adanya |
| `public/css/daisyui.css` | `https://cdn.jsdelivr.net/npm/daisyui@5/daisyui.css` | pre-built CSS resmi daisyUI 5 (komponen + semua tema), commit apa adanya |

Catatan: CSS daisyUI 5 pre-built itu **komponen + tema** saja (tanpa utility Tailwind seperti `flex`/`hidden`) — glue layout ditulis sendiri di `public/css/app.css`. Ini disengaja biar nggak perlu build Tailwind.

Upgrade aset = download versi baru, replace file, commit.

## Status

| Fitur | Status | Issue |
|---|---|---|
| Scaffold (Bun+Hono+HTMX+daisyUI+SQLite) | ✅ | #1 |
| Auth & role (admin/editor/viewer) | 🔜 | #2 |
| CRUD item procurement (HTMX partial) | 🔜 | #4 |
| Rekap vendor & jadwal jatuh tempo | 🔜 | #5 |

## Konfigurasi (.env)

| Var | Default | Keterangan |
|---|---|---|
| `PORT` | `4025` | port HTTP |
| `DB_PATH` | `./rnd.db` | path file SQLite |
| `SESSION_SECRET` | — | wajib diganti, `openssl rand -hex 32` |

## Lisensi

Apache-2.0 — lihat [LICENSE](LICENSE).
