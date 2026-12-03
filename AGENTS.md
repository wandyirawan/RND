# AGENTS.md — RND (Procurement & To-Do OS tim R&D)

Repo dashboard procurement tim R&D. Bun + Hono + HTMX + daisyUI + SQLite.
Sibling: `pome` (referensi gaya), `jambu` (infra).

## Konvensi

- **Server-rendered HTMX partials** — HTML dari server, update via HTMX swap. **No SPA**, no React, no bundler.
- **No ORM ceremony** — raw SQL via `bun:sqlite` (`db.query(...).run/all/get`). Prepared statement, bukan string concat.
- **Schema** — satu sumber di `src/schema.sql`, idempotent (`CREATE TABLE IF NOT EXISTS`), dijalankan tiap boot dari `src/db.ts`. Uang = `INTEGER` rupiah (tanpa desimal). Tanggal = TEXT ISO.
- **Aset vendored** — `public/htmx.min.js` & `public/css/daisyui.css` di-commit; jangan pakai CDN link. Cara upgrade ada di README.
- **CSS** — pakai kelas daisyUI (komponen/tema); glue layout di `public/css/app.css` dengan prefix `r-`. Tailwind utility (`flex`, `hidden`) **tidak tersedia**.
- **Escaping** — semua interpolasi user-data ke HTML lewat `esc()` (`src/views/esc.ts`).
- **Modal item (`#item-modal`)** — dibuka/ditutup lewat listener `htmx:afterSwap` global di `src/views/layout.ts` (isi swap ada form → `showModal()`, kosong → `close()`). JANGAN pakai `hx-on::after-swap` di tombol: event bubble dari target swap, bukan dari tombol, jadi nggak akan nyala.
- **Env** — baca dari `process.env` (Bun auto-load `.env`): `PORT` (4025), `DB_PATH` (`./rnd.db`), `SESSION_SECRET`. Jangan commit `.env` / `rnd.db` (sudah di .gitignore).
- **App export** — `export const app` (named, bukan default!) supaya Bun nggak auto-serve entri; server dijalankan di blok `import.meta.main`.
- **Test** — `bun test`, pakai `app.request()` (tanpa live server). DB test pakai path tmp, jangan sentuh `rnd.db`.

## Auth & seed

- **Password** — argon2id via `Bun.password.hash/verify` (`src/auth.ts`). Jangan pernah simpan plaintext.
- **Session** — token acak 32 byte hex di cookie `rnd_session` (httpOnly). Disimpan plain di tabel `sessions` (keputusan sadar, dokumentasi di `src/auth.ts`). TTL 30 hari + sliding refresh (sesi > 24 jam diperpanjang tiap dipakai).
- **User dibuat via seed**, bukan register: `bun run seed <email> <password> <role>`. Nggak ada register page — jangan tambahkan.
- **Role** — hierarki `admin ≥ editor ≥ viewer`. Cek role pakai `hasRole()` / middleware `requireRole("editor"|"admin")` dari `src/auth.ts` — JANGAN bandingkan string role manual. Ambil role dari user (`getSession(c)`), jangan hardcode di UI.
- **Tech-debt disengaja** — auth lokal SQLite (users & sessions di file DB ini, token plain) = keputusan sadar buat tool internal standalone. Jalur upgrade kalau butuh IAM ekosistem Rumman: `users` → app terdaftar di **sanca**, `sessions` → JWT/JWKS via sanca. Dokumentasi & jangan diimplement sekarang.

## Mode Viewer & share link (#6)

- **Root URL = link share publik** — nggak ada token/route share; semua halaman GET public read.
- **Banner Mode Viewer** dirender di `src/views/layout.ts` (`viewerBanner`) — muncul hanya kalau `canEdit === false` (anonymous / role viewer), bersama tombol "Login sebagai Editor / Admin" → `/auth/login`. Layout menerima `user` (email) + `role` + `canEdit` dari route; jangan hardcode.
- **Tombol mutasi** selalu di-gate server-side (`requireRole`) DAN disembunyikan di view (`canEdit`/`isAdmin` params) — dua-duanya, bukan salah satu.
- **Salin link share** — tombol topbar (`#btn-share`) + handler inline di layout (`location.origin`), cuma untuk user login. Nggak ada route `/share`.
- **Deploy** — kontrak jambu (port 4025, volume `rnd.db`, route Caddy `rnd.localhost`) didokumentasi di README "Deploy via jambu"; compose jambu sendiri JANGAN diedit dari repo ini (ticket terpisah).
- **Login/logout** — route di `src/routes/auth.ts`: `GET/POST /auth/login`, `GET /auth/login/modal` (fragment `<dialog>` HTMX, buka sebagai popup modal centered via `#modal-root` di layout; link banner/topbar pakai `hx-get` dengan `href` sebagai fallback no-JS), `POST /auth/logout` (alias `GET /login`). POST `/auth/login` deteksi `hx-request`: sukses → 200 + `HX-Redirect: /`, gagal → 401 fragment error (modal tetap terbuka); non-HTMX tetap 303 / re-render halaman. Handler auth panggil `getDb()` langsung, jangan andelin middleware warm-up.

## Role model

User role: `admin | editor | viewer` (CHECK constraint di schema). Viewer = public read, nggak wajib login. Halaman tulis (#4/#5) pakai `requireRole("editor")` / `requireRole("admin")`.

## Status

- #1 scaffold ✅ — #2 auth ✅ — #3 import ✅ — #4 CRUD item ✅ — #5 vendor & jadwal ✅ — #6 share link viewer publik ✅. Lihat README tabel status.
