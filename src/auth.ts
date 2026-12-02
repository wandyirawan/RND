import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { getDb } from "./db.ts";
import { errorPage } from "./views/layout.ts";

/**
 * Auth core: password (argon2id via Bun.password), session cookie, role gate.
 *
 * Desain session:
 * - Token = 32 byte random hex (crypto.getRandomValues), disimpan **plain** di
 *   tabel sessions. Untuk tool internal ini cukup — file SQLite-nya di belakang
 *   app, dan泄露 hash pun tetap bisa replay. Kalau mau hardened: hash token
 *   dengan SESSION_SECRET (HMAC) sebelum disimpan.
 * - expires_at = created + 30 hari (SESSION_TTL_DAYS).
 * - Sliding refresh: kalau sesi sudah berjalan > 24 jam, tiap kali dipakai
 *   expires_at-nya digeser ke now + 30 hari lagi.
 * - viewer = public read, nggak wajib login. requireRole("editor"/"admin")
 *   dipakai buat halaman tulis (#4/#5).
 */

export const ROLES = ["viewer", "editor", "admin"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 };

/** Hierarki role: admin ≥ editor ≥ viewer. */
export function hasRole(role: Role, required: Role): boolean {
  return RANK[role] >= RANK[required];
}

export const SESSION_COOKIE = "rnd_session";
export const SESSION_TTL_DAYS = 30;
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
/** Selang refresh: sesi yang masih baru (< 24 jam) nggak di-update tiap request. */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

export type SessionUser = { email: string; role: Role };

// ---------- password ----------

/** Hash argon2id bawaan Bun — tanpa dependency. */
export function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { algorithm: "argon2id" });
}

/** Verifikasi — algoritma ikut terbaca dari prefix hash. */
export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return Bun.password.verify(password, hash);
}

// ---------- session ----------

export function newSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** Buat sesi baru untuk email (asumsi password udah diverifikasi). Return token plain. */
export function createSession(email: string): string {
  const token = newSessionToken();
  getDb()
    .query("INSERT INTO sessions (token, user_email, expires_at) VALUES (?, ?, ?)")
    .run(token, email, iso(Date.now() + SESSION_TTL_MS));
  return token;
}

type SessionRow = {
  token: string;
  expires_at: string;
  created_at: string;
  email: string;
  role: Role;
};

/**
 * Baca user dari cookie session. Return null kalau nggak ada / kedaluwarsa
 * (row expired ikut dihapus). Sesi yang sudah jalan > 24 jam di-refresh
 * (sliding) ke now + 30 hari.
 */
export function getSession(c: Context): SessionUser | null {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;

  const db = getDb();
  const row = db
    .query<SessionRow, [string]>(
      `SELECT s.token, s.expires_at, s.created_at, u.email, u.role
       FROM sessions s JOIN users u ON u.email = s.user_email
       WHERE s.token = ?`,
    )
    .get(token);
  if (!row) return null;

  const now = Date.now();
  if (Date.parse(row.expires_at) <= now) {
    db.query("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }

  if (now - Date.parse(row.created_at) > REFRESH_AFTER_MS) {
    db.query("UPDATE sessions SET expires_at = ? WHERE token = ?").run(
      iso(now + SESSION_TTL_MS),
      token,
    );
  }

  return { email: row.email, role: row.role };
}

/** Hapus sesi dari cookie (logout) + bersihkan cookie-nya. */
export function destroySession(c: Context): void {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    getDb().query("DELETE FROM sessions WHERE token = ?").run(token);
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

/** Bersihkan semua sesi kedaluwarsa (dipanggil saat login). */
export function deleteExpiredSessions(): void {
  getDb().query("DELETE FROM sessions WHERE expires_at <= ?").run(iso(Date.now()));
}

// ---------- cookie helpers ----------

export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

// ---------- middleware ----------

function isApiPath(path: string): boolean {
  return path.startsWith("/api") || path === "/healthz";
}

/**
 * Gate per role (hierarki admin ≥ editor ≥ viewer). Pemakai:
 *   route.get("/items", requireRole("editor"), handler)
 * Anonymous & viewer (di bawah required) → 403. viewer = public read, jadi
 * halaman read nggak dipasang gate ini.
 */
export function requireRole(required: Role): MiddlewareHandler {
  return async (c, next) => {
    const user = getSession(c);
    if (user && hasRole(user.role, required)) {
      c.set("user", user);
      await next();
      return;
    }
    const detail = user
      ? `Akses ditolak — halaman ini butuh role ${required}.`
      : `Akses ditolak — login sebagai ${required} dulu.`;
    if (isApiPath(c.req.path)) {
      return c.json({ detail }, 403);
    }
    return c.html(errorPage(403, detail), 403);
  };
}
