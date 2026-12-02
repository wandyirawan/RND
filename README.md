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
│   ├── auth.ts           # password argon2id, session cookie, requireRole
│   ├── seed.ts           # CLI `bun run seed <email> <password> <role>`
│   ├── routes/           # modul per halaman (dashboard, auth, items, ...)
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

# 3. Install & jalan (atau pakai make: `make help` buat daftar perintah)
make install
make dev               # http://localhost:4025

# 4. Bikin user (nggak ada register page — user via seed CLI)
make seed ARGS="admin@rnd.dev <password> admin"

# 5. Import data dari spreadsheet
make import ARGS="fixtures/rekap-asli.xlsx"
```

`bun test` buat test suite (116 test: schema init, healthz, layout, error handler, auth login/logout/role gate/seed, dashboard, CRUD item, vendor & jadwal, import, viewer mode & share link).

## Auth & role

Role model: **admin ≥ editor ≥ viewer**. Viewer = public read (nggak wajib login); halaman tulis (#4/#5) dipasang gate `requireRole("editor")` / `requireRole("admin")`.

- **Password** — argon2id bawaan Bun (`Bun.password.hash/verify`), tanpa dependency.
- **Session** — cookie `rnd_session` (httpOnly, SameSite=Lax, path=/) berisi token acak 32 byte hex. Token disimpan **plain** di tabel `sessions` (keputusan sadar: tool internal, file DB di belakang app; kalau mau hardened, HMAC pakai `SESSION_SECRET`). Masa berlaku 30 hari, **sliding refresh** — sesi yang sudah berjalan > 24 jam diperpanjang otomatis tiap dipakai. Sesi expired dihapus saat dipakai & saat login.
- **Halaman login** — `/auth/login` (alias `/login`): card centered daisyUI, error inline "Email atau password salah". Dari halaman app, link **Login** (topbar & banner viewer) buka **popup modal HTMX** (`GET /auth/login/modal`, fragment `<dialog>` di-swap ke `#modal-root`, close via tombol/backdrop; `href` tetap ada sebagai fallback no-JS). Sukses submit modal → `HX-Redirect: /` (navigasi penuh, user sudah login); gagal → 401, error inline di modal. Logout: `POST /auth/logout`.
- **Seed CLI**:

```bash
bun run seed <email> <password> <role>   # role: viewer | editor | admin
```

Email duplikat / role nggak dikenal / password < 8 karakter → ditolak dengan pesan (exit 1).

## Mode Viewer & share link publik

**Root URL app = link share-nya.** Nggak ada token, nggak ada route share khusus — bagi apa pun URL deployment-nya (mis. `https://rnd.localhost`), penerima langsung bisa lihat semua halaman read-only (Mode Viewer).

- **Anonymous / role viewer** → semua halaman GET menampilkan banner kuning di atas konten: *"👁 Anda sedang mengakses dashboard dalam Mode Viewer (Baca Saja). Data hanya dapat diubah oleh tim yang berwenang."* + tombol **Login sebagai Editor / Admin** (`/auth/login`). Semua tombol mutasi disembunyikan (± Item Baru, Edit, Hapus, toggle done).
- **Editor / admin login** → banner hilang, tombol CRUD muncul, dan topbar menampilkan chip user (email + role) + tombol **Logout**.
- **Tombol "🔗 Salin link share"** (topbar, hanya untuk user login) menyalin `location.origin` — cara cepat bagi link read-only ke rekan tim.
- Footer sidebar: *"Mode Viewer terbuka untuk umum; perubahan data terkunci hingga user resmi login."*

> **Tech-debt disengaja** — auth lokal (users & sessions di SQLite ini, token disimpan plain) adalah keputusan sadar untuk tool internal standalone; lihat catatan di `src/auth.ts`. Jalur upgrade kalau app ini butuh IAM ekosistem Rumman: tabel `users` → app terdaftar di **sanca**, `sessions` → JWT/JWKS via sanca. Jangan diimplement sekarang.

## Deploy via jambu

RND ikut kontrak service Rumman — lihat `jambu/README` → bagian **Rumman Service Connections** (repo sibling `jambu`) untuk env var infra (NATS/Postgres/S3 — RND belum pakai; yang relevan cuma jaringan + Caddy).

**Pola compose jambu** (template — compose jambu di-update di ticket terpisah, jangan diedit dari repo ini):

```yaml
# di compose jambu (jika/when ticket deploy jalan):
services:
  rnd:
    build: ../RND            # atau image dari opsi Docker di bawah
    container_name: rnd
    environment:
      PORT: "4025"
      DB_PATH: /app/data/rnd.db
      SESSION_SECRET: ${RND_SESSION_SECRET}   # openssl rand -hex 32, di .env jambu
    volumes:
      - rnd_data:/app/data   # SQLite rnd.db — satu file, ikut volume
    networks: [rumman-dev]
```

- **Port** — `4025` (default `PORT` repo ini), konsisten dengan pola Rumman: salak 4002, pome 4021, granate 4004.
- **Route Caddy** — tambahkan `rnd.localhost` → `rnd:4025` di route map `configs/caddy/Caddyfile` jambu (upstream = nama service + port internal, sesuai konvensi "Menambah route baru" di jambu/README). Sampai route-nya ditulis, `https://rnd.localhost` menjawab 502 — normal, sama seperti service Rumman lain yang belum join network `rumman-dev`.

**Opsi Docker image** (kalau build dari repo, tanpa compose jambu) — satu Dockerfile:

```dockerfile
FROM oven/bun:slim
WORKDIR /app
COPY package.json bun.lock ./
COPY src ./src
COPY public ./public
RUN bun install --production --frozen-lockfile
ENV DB_PATH=/app/data/rnd.db
CMD ["bun", "run", "src/index.ts"]
```

Bootstrap DB otomatis: schema idempotent (`CREATE TABLE IF NOT EXISTS`) dijalankan tiap boot dari `src/db.ts` — `COPY` source sudah termasuk `schema.sql`, jadi volume kosong pun langsung siap pakai. Mount volume `/app/data` biar `rnd.db` persisten.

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
| Auth & role (admin/editor/viewer) | ✅ | #2 |
| Import xlsx/csv (canonical + toleran) & template | ✅ | #3 |
| CRUD item procurement (HTMX partial) | ✅ | #4 |
| Rekap vendor & jadwal jatuh tempo | ✅ | #5 |
| Share link viewer publik + deploy note | ✅ | #6 |

## Konfigurasi (.env)

| Var | Default | Keterangan |
|---|---|---|
| `PORT` | `4025` | port HTTP |
| `DB_PATH` | `./rnd.db` | path file SQLite |
| `SESSION_SECRET` | — | wajib diganti, `openssl rand -hex 32` |

## Lisensi

Apache-2.0 — lihat [LICENSE](LICENSE).
