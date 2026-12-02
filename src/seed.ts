import { getDb, openDb } from "./db.ts";
import { hashPassword, ROLES, type Role } from "./auth.ts";

/**
 * Seed CLI — bikin user tanpa register page (sengaja nggak ada register).
 *   bun run seed <email> <password> <role>
 * Role salah / email duplikat → ditolak dengan pesan jelas (exit 1).
 */

export type SeedResult =
  | { ok: true; email: string; role: Role }
  | { ok: false; error: string };

export async function seedUser(
  db: ReturnType<typeof openDb>,
  emailRaw: string,
  password: string,
  roleRaw: string,
): Promise<SeedResult> {
  const email = emailRaw.trim().toLowerCase();
  const role = roleRaw.trim().toLowerCase() as Role;

  if (!email || !email.includes("@") || email.startsWith("@") || email.endsWith("@")) {
    return { ok: false, error: `Email nggak valid: "${emailRaw}"` };
  }
  if (!ROLES.includes(role)) {
    return { ok: false, error: `Role "${roleRaw}" nggak dikenal. Pilihan: ${ROLES.join(" | ")}` };
  }
  if (password.length < 8) {
    return { ok: false, error: "Password minimal 8 karakter." };
  }

  const existing = db
    .query<{ email: string; role: string }, [string]>("SELECT email, role FROM users WHERE email = ?")
    .get(email);
  if (existing) {
    return { ok: false, error: `Email sudah terdaftar (${existing.email}, role ${existing.role}).` };
  }

  const hash = await hashPassword(password);
  db.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)").run(email, hash, role);
  return { ok: true, email, role };
}

if (import.meta.main) {
  const [email, password, role] = process.argv.slice(2);
  if (!email || !password || !role) {
    console.error("Pemakaian: bun run seed <email> <password> <role>");
    console.error(`Role: ${ROLES.join(" | ")}`);
    process.exit(1);
  }
  const result = await seedUser(getDb(), email, password, role);
  if (result.ok) {
    console.log(`✅ User ${result.email} dibuat dengan role ${result.role}.`);
  } else {
    console.error(`❌ ${result.error}`);
    process.exit(1);
  }
}
