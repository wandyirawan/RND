import { getDb } from "./db.ts";
import { hashPassword, type Role } from "./auth.ts";

/**
 * Reset password user yang SUDAH ada — jalur rotasi yang seed.ts nggak kasih
 * (seed nolak email duplikat). User baru tetap lewat `bun run seed`.
 *
 *   RND_NEW_PASSWORD=... bun run src/reset-pass.ts <email>
 *   bun run src/reset-pass.ts <email> --gen   # generate password acak 24 char
 *
 * Password datang dari env `RND_NEW_PASSWORD` (bukan argv, biar nggak
 * kelihatan di `ps` / shell history) atau `--gen`. Hash argon2id lewat
 * `hashPassword()` — plaintext nggak pernah disimpan (sesuai AGENTS.md).
 * Reset juga menghapus semua sesi user itu (token lama mati semua).
 */

export type ResetResult =
  | { ok: true; email: string; role: Role; updated: boolean }
  | { ok: false; error: string };

/** Password acak 24 char — tanpa simbol & huruf membingungkan (0/O, 1/l/I). */
export function randomPassword(length = 24): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export async function resetPassword(
  db: ReturnType<typeof getDb>,
  emailRaw: string,
  password: string,
): Promise<ResetResult> {
  const email = emailRaw.trim().toLowerCase();

  if (!email || !email.includes("@") || email.startsWith("@") || email.endsWith("@")) {
    return { ok: false, error: `Email nggak valid: "${emailRaw}"` };
  }
  if (password.length < 8) {
    return { ok: false, error: "Password minimal 8 karakter." };
  }

  const existing = db
    .query<{ role: string }, [string]>("SELECT role FROM users WHERE email = ?")
    .get(email);
  if (!existing) {
    return { ok: false, error: `User "${email}" belum terdaftar — pakai \`bun run seed <email> <password> <role>\`.` };
  }

  const hash = await hashPassword(password);
  db.query("UPDATE users SET password_hash = ? WHERE email = ?").run(hash, email);
  db.query("DELETE FROM sessions WHERE user_email = ?").run(email);
  return { ok: true, email, role: existing.role as Role, updated: true };
}

if (import.meta.main) {
  const [emailRaw, flag] = process.argv.slice(2);
  if (!emailRaw) {
    console.error("Pemakaian: RND_NEW_PASSWORD=... bun run src/reset-pass.ts <email>  |  bun run src/reset-pass.ts <email> --gen");
    console.error("Alias: make reset-pass EMAIL=<email> [GEN=1]");
    process.exit(1);
  }
  const password = flag === "--gen" ? randomPassword() : (process.env.RND_NEW_PASSWORD ?? "");
  if (!password) {
    console.error("❌ Password kosong — set env RND_NEW_PASSWORD atau pakai --gen.");
    process.exit(1);
  }
  const result = await resetPassword(getDb(), emailRaw, password);
  if (!result.ok) {
    console.error(`❌ ${result.error}`);
    process.exit(1);
  }
  console.log(`✅ Password ${result.email} (role ${result.role}) direset, semua sesinya dibatalkan.`);
  if (flag === "--gen") console.log(`Password baru: ${password}`);
}
