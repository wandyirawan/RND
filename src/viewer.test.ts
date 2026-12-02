import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { openDb } from "./db.ts";
import { app } from "./index.ts";
import { SESSION_COOKIE } from "./auth.ts";
import { seedUser } from "./seed.ts";

/**
 * Mode Viewer publik + UX login (#6).
 * Banner kuning tampil untuk anonymous/viewer di semua halaman GET,
 * hilang untuk editor/admin. Chip user (email + role) + Logout + tombol
 * salin link share untuk yang login. Root URL = link share publik —
 * nggak ada route/token baru (smoke: GET tetap 200 anonymous).
 */

const dir = mkdtempSync(join(tmpdir(), "rnd-viewer-"));
const dbPath = join(dir, "viewer.db");

beforeAll(async () => {
  const db = openDb(dbPath);
  globalThis.__rndDb = db;
  await seedUser(db, "admin@rnd.dev", "password-admin", "admin");
  await seedUser(db, "editor@rnd.dev", "password-editor", "editor");
  await seedUser(db, "viewer@rnd.dev", "password-viewer", "viewer");

  db.query(
    `INSERT INTO procurement_items (date, item, kategori, vendor, qty, harga, total, done)
     VALUES ('2026-11-10', 'Item Viewer Uji', 'ATK', 'Vendor Uji', 1, 50000, 50000, 0)`,
  ).run();
});

// ---------- helpers ----------

const login = async (email: string, password: string): Promise<string> => {
  const res = await app.request("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email, password }),
  });
  const set = res.headers.get("set-cookie") ?? "";
  const m = set.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if (!m) throw new Error(`cookie nggak ada: ${set}`);
  return m[1];
};

const cookie = (token: string) => ({ cookie: `${SESSION_COOKIE}=${token}` });
const get = (url: string, token?: string) =>
  app.request(url, { headers: token ? cookie(token) : {} });

const BANNER_TEXT = "Mode Viewer (Baca Saja)";
const BANNER_LINK = 'href="/auth/login"';

// ---------- banner per role ----------

describe("banner Mode Viewer per role", () => {
  const PAGES = ["/", "/items", "/vendors", "/schedule"];

  test("anonymous → banner tampil di semua halaman GET", async () => {
    for (const page of PAGES) {
      const html = await (await get(page)).text();
      expect(html).toContain(BANNER_TEXT);
      expect(html).toContain(BANNER_LINK);
      expect(html).toContain("Login sebagai Editor / Admin");
      expect(html).toContain("r-viewer-banner");
    }
  });

  test("viewer → banner tampil, tombol tulis tetap disembunyiin", async () => {
    const token = await login("viewer@rnd.dev", "password-viewer");
    for (const page of PAGES) {
      const html = await (await get(page, token)).text();
      expect(html).toContain(BANNER_TEXT);
      expect(html).toContain(BANNER_LINK);
    }
    const items = await (await get("/items", token)).text();
    expect(items).not.toContain("+ Item Baru");
    expect(items).not.toContain(">Edit</button>");
    expect(items).not.toContain(">Hapus</button>");
    expect(items).toContain("disabled"); // toggle done
  });

  test("editor → banner hilang di semua halaman GET", async () => {
    const token = await login("editor@rnd.dev", "password-editor");
    for (const page of PAGES) {
      const html = await (await get(page, token)).text();
      expect(html).not.toContain(BANNER_TEXT);
      expect(html).not.toContain("r-viewer-banner");
    }
  });

  test("admin → banner hilang, aksi hapus muncul", async () => {
    const token = await login("admin@rnd.dev", "password-admin");
    const html = await (await get("/items", token)).text();
    expect(html).not.toContain(BANNER_TEXT);
    expect(html).toContain(">Hapus</button>");
  });

  test("banner tidak bocor ke partial HTMX (list-region tanpa layout)", async () => {
    const res = await app.request("/items", { headers: { "hx-request": "true" } });
    const html = await res.text();
    expect(html).not.toContain(BANNER_TEXT);
    expect(html).not.toContain("<!doctype");
  });
});

// ---------- chip user, logout, salin link share ----------

describe("chip user + logout + salin link share (topbar)", () => {
  test("anonymous → Login button, tanpa chip/logout/share", async () => {
    const html = await (await get("/")).text();
    expect(html).toContain('href="/login"');
    expect(html).not.toContain("r-chip");
    expect(html).not.toContain(">Logout</button>");
    expect(html).not.toContain('id="btn-share"'); // tombol share tidak dirender
  });

  test("logged-in → chip email + role, tombol Logout & salin link share", async () => {
    const token = await login("editor@rnd.dev", "password-editor");
    const html = await (await get("/", token)).text();
    expect(html).toContain("r-chip");
    expect(html).toContain('badge-primary badge-sm">editor<');
    expect(html).toContain("editor@rnd.dev");
    expect(html).toContain('action="/auth/logout"');
    expect(html).toContain(">Logout</button>");
    expect(html).toContain('id="btn-share"');
    expect(html).toContain("Salin link share");
  });

  test("POST /auth/logout tetap jalan → 303 ke /, sesi invalid", async () => {
    const token = await login("viewer@rnd.dev", "password-viewer");
    const res = await app.request("/auth/logout", {
      method: "POST",
      headers: cookie(token),
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    // Sesi sudah dihapus → banner muncul lagi (anonymous).
    const html = await (await get("/")).text();
    expect(html).toContain(BANNER_TEXT);
  });
});

// ---------- share link = root URL (tanpa route baru) ----------

describe("share link publik = root URL", () => {
  test("anonymous GET / & /items tetap 200, data tampil (shareable)", async () => {
    const home = await get("/");
    expect(home.status).toBe(200);
    const homeHtml = await home.text();
    expect(homeHtml).toContain("Item Viewer Uji");

    const items = await get("/items");
    expect(items.status).toBe(200);
    expect(await items.text()).toContain("Vendor Uji");
  });

  test("copy-share = JS client-side di layout — nggak ada route /share baru", async () => {
    const res = await app.request("/share");
    expect(res.status).toBe(404);
    const html = await (await app.request("/")).text();
    expect(html).toContain("location.origin"); // handler copy inline
  });
});
