import { Hono } from "hono";
import {
  createSession,
  deleteExpiredSessions,
  destroySession,
  getSession,
  setSessionCookie,
  verifyPassword,
} from "../auth.ts";
import { getDb } from "../db.ts";
import { loginError, loginModal, loginPage } from "../views/login.ts";

const LOGIN_ERROR = "Email atau password salah";

/** HX-Request: true → request dari HTMX (form di modal login). */
function isHx(c: { req: { header(name: string): string | undefined } }): boolean {
  return c.req.header("hx-request") === "true" || c.req.header("hx-request") === "1";
}

/**
 * GET  /auth/login        → halaman login (daisyUI, card centered)
 * GET  /auth/login/modal  → fragment <dialog> login buat modal HTMX
 *                           (di-swap ke #modal-root, centered popup)
 * POST /auth/login        → form post, set cookie httpOnly, redirect 303 ke /
 *                           HTMX: sukses → 200 + HX-Redirect: / (navigasi penuh,
 *                           dialog hilang natural); gagal → 401 fragment error,
 *                           modal tetap terbuka
 * POST /auth/logout       → hapus sesi + cookie, redirect 303 ke /
 *
 * Route halaman tetap publik untuk saat ini — requireRole baru dipasang di #4/#5.
 */
export const auth = new Hono();

auth.get("/login", (c) => {
  const user = getSession(c);
  if (user) {
    return c.redirect("/");
  }
  return c.html(loginPage({}));
});

auth.get("/login/modal", (c) => {
  const user = getSession(c);
  if (user) {
    return c.redirect("/");
  }
  return c.html(loginModal({}));
});

auth.post("/login", async (c) => {
  const form = await c.req.parseBody();
  const email = typeof form.email === "string" ? form.email.trim().toLowerCase() : "";
  const password = typeof form.password === "string" ? form.password : "";

  deleteExpiredSessions();

  const row = email
    ? getDb()
        .query<{ password_hash: string; role: string }, [string]>(
          "SELECT password_hash, role FROM users WHERE email = ?",
        )
        .get(email)
    : undefined;

  let ok = false;
  if (row) {
    ok = await verifyPassword(password, row.password_hash);
  }

  if (!ok) {
    // Pesan sama untuk email nggak ada & password salah — jangan bocorkan mana yang beda.
    if (isHx(c)) {
      // Modal tetap terbuka: cuma fragment error di-swap ke slot #login-error.
      return c.html(loginError(LOGIN_ERROR), 401);
    }
    return c.html(loginPage({ error: LOGIN_ERROR }), 401);
  }

  const token = createSession(email);
  setSessionCookie(c, token);
  if (isHx(c)) {
    // HX-Redirect → HTMX navigasi penuh ke / (banner langsung hilang,
    // user sudah login server-side).
    c.header("HX-Redirect", "/");
    return c.body(null, 200);
  }
  return c.redirect("/", 303);
});

auth.post("/logout", (c) => {
  destroySession(c);
  return c.redirect("/", 303);
});
