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
import { loginPage } from "../views/login.ts";

/**
 * GET  /auth/login  → halaman login (daisyUI, card centered)
 * POST /auth/login  → form post, set cookie httpOnly, redirect 303 ke /
 * POST /auth/logout → hapus sesi + cookie, redirect 303 ke /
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
    return c.html(loginPage({ error: "Email atau password salah" }), 401);
  }

  const token = createSession(email);
  setSessionCookie(c, token);
  return c.redirect("/", 303);
});

auth.post("/logout", (c) => {
  destroySession(c);
  return c.redirect("/", 303);
});
