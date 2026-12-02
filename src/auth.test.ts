import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { openDb } from "./db.ts";
import { app } from "./index.ts";
import {
  SESSION_COOKIE,
  SESSION_TTL_DAYS,
  getSession,
  hasRole,
  requireRole,
} from "./auth.ts";
import { seedUser } from "./seed.ts";

// DB test di path tmp — jangan sentuh rnd.db.
// Override singleton getDb() SEBELUM request pertama lewat beforeAll.
const dir = mkdtempSync(join(tmpdir(), "rnd-auth-"));
const dbPath = join(dir, "auth.db");

beforeAll(async () => {
  const db = openDb(dbPath);
  globalThis.__rndDb = db;
  await seedUser(db, "admin@rnd.dev", "password-admin", "admin");
  await seedUser(db, "editor@rnd.dev", "password-editor", "editor");
  await seedUser(db, "viewer@rnd.dev", "password-viewer", "viewer");
});

// ---------- helpers ----------

const login = async (email: string, password: string) =>
  app.request("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email, password }),
  });

/** App mini buat probe middleware/helper tanpa menyentuh route publik. */
const probe = new Hono();
probe.get("/whoami", (c) => c.json(getSession(c)));
probe.get("/gated", requireRole("editor"), (c) => c.text("ok"));

const whoami = (cookie: string) =>
  probe.request("/whoami", { headers: { cookie: `${SESSION_COOKIE}=${cookie}` } });

const gated = (cookie?: string) =>
  probe.request("/gated", {
    headers: cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {},
  });

function cookieValue(res: Response): string {
  const set = res.headers.get("set-cookie") ?? "";
  const m = set.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if (!m) throw new Error(`cookie ${SESSION_COOKIE} nggak ada di Set-Cookie: ${set}`);
  return m[1];
}

// ---------- seed CLI ----------

describe("seed CLI (seedUser)", () => {
  test("valid — admin baru terbuat, hash argon2id", async () => {
    const db = globalThis.__rndDb as Database;
    const res = await seedUser(db, "baru@rnd.dev", "password-rahasia", "admin");
    expect(res.ok).toBe(true);
    const row = db
      .query<{ password_hash: string }, [string]>(
        "SELECT password_hash FROM users WHERE email = ?",
      )
      .get("baru@rnd.dev");
    expect(row?.password_hash.startsWith("$argon2id$")).toBe(true);
  });

  test("duplikat email ditolak (idempotent-refusal)", async () => {
    const db = globalThis.__rndDb as Database;
    const res = await seedUser(db, "admin@rnd.dev", "password-lain", "viewer");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("sudah terdaftar");
    const rows = db
      .query<{ n: number }, [string]>("SELECT COUNT(*) n FROM users WHERE email = ?")
      .get("admin@rnd.dev");
    expect(rows?.n).toBe(1);
  });

  test("role di luar daftar ditolak", async () => {
    const res = await seedUser(globalThis.__rndDb as Database, "x@rnd.dev", "password-aman", "boss");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("nggak dikenal");
  });

  test("password terlalu pendek ditolak", async () => {
    const res = await seedUser(globalThis.__rndDb as Database, "y@rnd.dev", "pendek", "editor");
    expect(res.ok).toBe(false);
  });
});

// ---------- login page ----------

describe("GET /auth/login", () => {
  test("200 — form + tombol Login, tanpa register", async () => {
    const res = await app.request("/auth/login");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('action="/auth/login"');
    expect(html).toContain(">Login</button>");
    expect(html).toContain('name="password"');
    expect(html).not.toContain('action="/register"');
    expect(html).not.toContain('href="/register"');
  });

  test("GET /login alias redirect ke /auth/login", async () => {
    const res = await app.request("/login", { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/auth/login");
  });
});

// ---------- login ----------

describe("POST /auth/login", () => {
  test("sukses → 303 ke /, cookie httpOnly + Max-Age 30 hari", async () => {
    const res = await login("admin@rnd.dev", "password-admin");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    const set = res.headers.get("set-cookie") ?? "";
    expect(set).toContain(`${SESSION_COOKIE}=`);
    expect(set.toLowerCase()).toContain("httponly");
    expect(set).toContain(`Max-Age=${SESSION_TTL_DAYS * 24 * 60 * 60}`);
  });

  test("password salah → 401 + alert 'Email atau password salah'", async () => {
    const res = await login("admin@rnd.dev", "password-salah");
    expect(res.status).toBe(401);
    const html = await res.text();
    expect(html).toContain("Email atau password salah");
  });

  test("email nggak terdaftar → pesan sama (nggak bocor)", async () => {
    const res = await login("hantu@rnd.dev", "password-apa-pun");
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("Email atau password salah");
  });

  test("sesi dari login valid lewat getSession", async () => {
    const res = await login("editor@rnd.dev", "password-editor");
    const probeRes = await whoami(cookieValue(res));
    expect(await probeRes.json()).toEqual({ email: "editor@rnd.dev", role: "editor" });
  });

  test("expired → getSession null dan row dihapus", async () => {
    const res = await login("admin@rnd.dev", "password-admin");
    const token = cookieValue(res);
    (globalThis.__rndDb as Database)
      .query("UPDATE sessions SET expires_at = ? WHERE token = ?")
      .run("2020-01-01T00:00:00Z", token);
    const probeRes = await whoami(token);
    expect(await probeRes.json()).toBeNull();
    const row = (globalThis.__rndDb as Database)
      .query("SELECT token FROM sessions WHERE token = ?")
      .get(token);
    expect(row).toBeNull();
  });

  test("sliding refresh — sesi > 24 jam diperpanjang ke now + 30 hari", async () => {
    const res = await login("viewer@rnd.dev", "password-viewer");
    const token = cookieValue(res);
    const db = globalThis.__rndDb as Database;
    db.query("UPDATE sessions SET created_at = ? WHERE token = ?").run(
      new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      token,
    );
    db.query("UPDATE sessions SET expires_at = ? WHERE token = ?").run(
      new Date(Date.now() + 1 * 24 * 60 * 60 * 1000).toISOString(),
      token,
    );
    const probeRes = await whoami(token);
    expect(await probeRes.json()).toEqual({ email: "viewer@rnd.dev", role: "viewer" });

    const row = db
      .query<{ expires_at: string }, [string]>("SELECT expires_at FROM sessions WHERE token = ?")
      .get(token);
    const newExpiry = Date.parse(row!.expires_at);
    expect(newExpiry).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
  });
});

// ---------- login modal (HTMX) ----------

describe("login modal HTMX", () => {
  const hxLogin = async (email: string, password: string) =>
    app.request("/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "hx-request": "true",
      },
      body: new URLSearchParams({ email, password }),
    });

  test("GET /auth/login/modal → fragment <dialog> modal + form + slot error, tanpa doctype", async () => {
    const res = await app.request("/auth/login/modal");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<dialog");
    expect(html).toContain('class="modal"');
    expect(html).toContain('action="/auth/login"');
    expect(html).toContain('id="login-error"');
    // Fragment murni — bukan halaman penuh.
    expect(html).not.toContain("<!doctype");
    expect(html).not.toContain("<html");
  });

  test("POST HX sukses → 200 + HX-Redirect: / + cookie sesi (dialog hilang saat navigasi)", async () => {
    const res = await hxLogin("admin@rnd.dev", "password-admin");
    expect(res.status).toBe(200);
    expect(res.headers.get("hx-redirect")).toBe("/");
    expect(res.headers.get("set-cookie") ?? "").toContain(`${SESSION_COOKIE}=`);
  });

  test("POST HX gagal → 401 + fragment error inline (modal tetap terbuka)", async () => {
    const res = await hxLogin("admin@rnd.dev", "password-salah");
    expect(res.status).toBe(401);
    const html = await res.text();
    expect(html).toContain("Email atau password salah");
    expect(html).toContain("alert-error");
    // Fragment error saja — bukan form/halaman penuh yang menutup modal.
    expect(html).not.toContain("<!doctype");
    expect(html).not.toContain("<form");
  });

  test("POST HX sukses → sesi valid lewat getSession", async () => {
    const res = await hxLogin("editor@rnd.dev", "password-editor");
    const probeRes = await whoami(cookieValue(res));
    expect(await probeRes.json()).toEqual({ email: "editor@rnd.dev", role: "editor" });
  });

  test("sudah login → GET modal redirect ke /", async () => {
    const res = await login("editor@rnd.dev", "password-editor");
    const modal = await app.request("/auth/login/modal", {
      headers: { cookie: `${SESSION_COOKIE}=${cookieValue(res)}` },
      redirect: "manual",
    });
    expect(modal.status).toBe(302);
    expect(modal.headers.get("location")).toBe("/");
  });

  test("trigger modal: banner & topbar anonymous hx-get /auth/login/modal, #modal-root ada di layout", async () => {
    const html = await (await app.request("/")).text();
    expect(html).toContain('hx-get="/auth/login/modal"');
    expect(html).toContain('hx-target="#modal-root"');
    expect(html).toContain('id="modal-root"');
    // Fallback no-JS tetap menunjuk halaman login penuh.
    expect(html).toContain('href="/auth/login"');
    expect(html).toContain('href="/login"');
  });
});

// ---------- logout ----------

describe("POST /auth/logout", () => {
  test("hapus sesi + clear cookie", async () => {
    const res = await login("editor@rnd.dev", "password-editor");
    const token = cookieValue(res);

    const out = await app.request("/auth/logout", {
      method: "POST",
      headers: { cookie: `${SESSION_COOKIE}=${token}` },
      redirect: "manual",
    });
    expect(out.status).toBe(303);
    expect(out.headers.get("location")).toBe("/");
    expect(out.headers.get("set-cookie") ?? "").toContain(`${SESSION_COOKIE}=;`);

    const probeRes = await whoami(token);
    expect(await probeRes.json()).toBeNull();
    const row = (globalThis.__rndDb as Database)
      .query("SELECT token FROM sessions WHERE token = ?")
      .get(token);
    expect(row).toBeNull();
  });
});

// ---------- role gate ----------

describe("requireRole (editor gate)", () => {
  test("anonymous → 403", async () => {
    const res = await gated();
    expect(res.status).toBe(403);
  });

  test("viewer → 403 (viewer = public read, bukan editor)", async () => {
    const res = await login("viewer@rnd.dev", "password-viewer");
    const gatedRes = await gated(cookieValue(res));
    expect(gatedRes.status).toBe(403);
  });

  test("editor → 200", async () => {
    const res = await login("editor@rnd.dev", "password-editor");
    const gatedRes = await gated(cookieValue(res));
    expect(gatedRes.status).toBe(200);
    expect(await gatedRes.text()).toBe("ok");
  });

  test("admin lolos gate editor (hierarki)", async () => {
    const res = await login("admin@rnd.dev", "password-admin");
    const gatedRes = await gated(cookieValue(res));
    expect(gatedRes.status).toBe(200);
  });

  test("403 route HTML → halaman error, bukan JSON", async () => {
    const res = await gated();
    expect(await res.text()).toContain("<!doctype html>");
  });
});

describe("hasRole", () => {
  test("hierarki admin ≥ editor ≥ viewer", () => {
    expect(hasRole("admin", "admin")).toBe(true);
    expect(hasRole("admin", "editor")).toBe(true);
    expect(hasRole("editor", "editor")).toBe(true);
    expect(hasRole("editor", "admin")).toBe(false);
    expect(hasRole("viewer", "editor")).toBe(false);
    expect(hasRole("viewer", "admin")).toBe(false);
    expect(hasRole("viewer", "viewer")).toBe(true);
  });
});
