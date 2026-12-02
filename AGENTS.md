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
- **Env** — baca dari `process.env` (Bun auto-load `.env`): `PORT` (4025), `DB_PATH` (`./rnd.db`), `SESSION_SECRET`. Jangan commit `.env` / `rnd.db` (sudah di .gitignore).
- **App export** — `export const app` (named, bukan default!) supaya Bun nggak auto-serve entri; server dijalankan di blok `import.meta.main`.
- **Test** — `bun test`, pakai `app.request()` (tanpa live server). DB test pakai path tmp, jangan sentuh `rnd.db`.

## Role model

User role: `admin | editor | viewer` (CHECK constraint di schema). Implementasi auth menyusul di #2 — JANGAN hardcode role di UI, ambil dari user.

## Status

- #1 scaffold ✅ — #2 auth — #4 CRUD item — #5 vendor & jadwal. Lihat README tabel status.
