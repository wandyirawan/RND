import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { openDb } from "./db.ts";
import { app } from "./index.ts";
import { SESSION_COOKIE } from "./auth.ts";
import { seedUser } from "./seed.ts";
import { csvField } from "./routes/export.ts";
import { groupSchedule } from "./views/schedule.ts";

/**
 * Halaman #5: Rekap Vendor & Bayar (/vendors), Jadwal & Jatuh Tempo
 * (/schedule), Export CSV (/export.csv), badge menu vendor + footer
 * sinkronisasi. DB tmp + fixture multi vendor / mixed done / mixed due —
 * agregasi & klasifikasi kolom di-assert keras dari fixture.
 */

const dir = mkdtempSync(join(tmpdir(), "rnd-p5-"));
const dbPath = join(dir, "p5.db");

// ---------- fixture ----------

const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const yesterday = iso(Date.now() - DAY);
const in3days = iso(Date.now() + 3 * DAY);

function insertItem(db: Database, row: Record<string, unknown>): void {
  db.query(
    `INSERT INTO procurement_items (date, item, kategori, deskripsi, vendor, qty, satuan,
       harga, total, payment, done, due_date, remarks)
     VALUES (@date, @item, @kategori, @deskripsi, @vendor, @qty, @satuan,
       @harga, @total, @payment, @done, @due_date, @remarks)`,
  ).run({
    date: "",
    item: "?",
    kategori: null,
    deskripsi: null,
    vendor: "",
    qty: 1,
    satuan: null,
    harga: 0,
    total: 0,
    payment: null,
    done: 0,
    due_date: null,
    remarks: null,
    ...row,
  });
}

beforeAll(async () => {
  const db = openDb(dbPath);
  globalThis.__rndDb = db;
  await seedUser(db, "admin@rnd.dev", "password-admin", "admin");
  await seedUser(db, "viewer@rnd.dev", "password-viewer", "viewer");

  // Vendor Alpha — total 1.500.000 (1 done + 1 belum/terlambat)
  insertItem(db, {
    item: "Alpha selesai",
    kategori: "ATK",
    vendor: "Alpha",
    total: 1000000,
    done: 1,
    date: "2026-11-01",
  });
  insertItem(db, {
    item: "Alpha belum",
    kategori: "ATK",
    vendor: "Alpha",
    total: 500000,
    due_date: yesterday, // terlambat → kolom merah
    date: "2026-11-02",
  });
  // Vendor Beta — total 900.000, semua belum (hari ini + H-3)
  insertItem(db, {
    item: "Beta hari ini",
    kategori: "Jaringan",
    vendor: "Beta",
    total: 700000,
    due_date: iso(Date.now()), // jatuh tempo hari ini → kolom merah
    date: "2026-11-03",
  });
  insertItem(db, {
    item: "Beta H-3",
    kategori: "Jaringan",
    vendor: "Beta",
    total: 200000,
    due_date: in3days, // mendatang → kolom kuning
    date: "2026-11-04",
  });
  // Vendor Gamma — semua selesai, total 350.000
  insertItem(db, {
    item: "Gamma selesai baru",
    kategori: "Konsumsi",
    vendor: "Gamma",
    total: 300000,
    done: 1,
    date: "2026-11-05",
  });
  insertItem(db, {
    item: "Gamma selesai lama",
    kategori: "Konsumsi",
    vendor: "Gamma",
    total: 50000,
    done: 1,
    date: "2026-11-06",
  });
  // Selesai lama (updated_at jauh di luar window 30 hari) → tidak tampil.
  db.query("UPDATE procurement_items SET updated_at = '2026-01-01T00:00:00Z' WHERE item = ?").run(
    "Gamma selesai lama",
  );
  insertItem(db, {
    item: "Gamma selesai mingguan",
    kategori: "Konsumsi",
    vendor: "Gamma",
    total: 20000,
    done: 1,
    date: "2026-11-20",
  });
  db.query("UPDATE procurement_items SET updated_at = ? WHERE item = ?").run(
    iso(Date.now() - 5 * DAY), // dalam window 30 hari, di luar window 1 hari
    "Gamma selesai mingguan",
  );
  // Tanpa vendor, tanpa due → kuning "(tanpa vendor)".
  insertItem(db, {
    item: "Tanpa vendor",
    kategori: "Lain-lain",
    vendor: "",
    total: 100000,
    date: "2026-11-07",
  });
  // Escaping CSV: koma, quote, newline di item/vendor/deskripsi.
  insertItem(db, {
    item: "Esc, ape",
    kategori: "ATK",
    deskripsi: "baris satu\nbaris dua",
    vendor: 'V, "Q"',
    total: 1000,
    date: "2026-11-08",
  });
  // XSS sanity: user-data harus di-esc di semua halaman baru.
  insertItem(db, {
    item: "<script>alert(1)</script>",
    kategori: "Jaringan",
    vendor: "<b>evil</b>",
    total: 999,
    date: "2026-11-09",
  });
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

// ---------- unit: csvField & groupSchedule ----------

describe("csvField (RFC 4180)", () => {
  test("nilai polos tanpa quote", () => {
    expect(csvField("ATK")).toBe("ATK");
    expect(csvField(1200000)).toBe("1200000");
    expect(csvField(null)).toBe("");
  });
  test("koma/quote/newline → quoted, quote digandakan", () => {
    expect(csvField("a,b")).toBe('"a,b"');
    expect(csvField('say "ok"')).toBe('"say ""ok"""');
    expect(csvField("baris1\nbaris2")).toBe('"baris1\nbaris2"');
  });
});

describe("groupSchedule (klasifikasi 3 kolom)", () => {
  const mk = (over: Partial<Record<string, unknown>>) =>
    ({
      id: 1, date: "", item: "x", kategori: null, deskripsi: null, vendor: "",
      qty: 1, satuan: null, harga: 0, total: 0, payment: null, done: 0,
      due_date: null, remarks: null, ...over,
    }) as never;

  test("terlambat & hari ini → merah", () => {
    const g = groupSchedule([
      mk({ due_date: yesterday }),
      mk({ due_date: iso(Date.now()) }),
    ]);
    expect(g.red).toHaveLength(2);
    expect(g.yellow).toHaveLength(0);
    expect(g.green).toHaveLength(0);
  });
  test("H-n & tanpa due → kuning", () => {
    const g = groupSchedule([mk({ due_date: in3days }), mk({ due_date: null })]);
    expect(g.yellow).toHaveLength(2);
    expect(g.red).toHaveLength(0);
    expect(g.green).toHaveLength(0);
  });
  test("done → hijau (apa pun due date-nya)", () => {
    const g = groupSchedule([
      mk({ done: 1, due_date: yesterday }),
      mk({ done: 1 }),
    ]);
    expect(g.green).toHaveLength(2);
    expect(g.red).toHaveLength(0);
    expect(g.yellow).toHaveLength(0);
  });
});

// ---------- /vendors ----------

describe("GET /vendors (rekap)", () => {
  test("public read — anonymous 200", async () => {
    expect((await app.request("/vendors")).status).toBe(200);
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect((await app.request("/vendors", { headers: cookie(viewer) })).status).toBe(200);
  });

  test("agregasi per vendor, urut total nilai desc", async () => {
    const html = await (await app.request("/vendors")).text();
    // Alpha 1.5jt > Beta 900rb > Gamma 350rb > (tanpa vendor) 100rb > sisanya kecil.
    const iAlpha = html.indexOf("Alpha");
    const iBeta = html.indexOf("Beta");
    const iGamma = html.indexOf("Gamma");
    const iTanpa = html.indexOf("(tanpa vendor)");
    expect(iAlpha).toBeGreaterThan(-1);
    expect(iAlpha).toBeLessThan(iBeta);
    expect(iBeta).toBeLessThan(iGamma);
    expect(iGamma).toBeLessThan(iTanpa);

    expect(html).toContain("Rp 1.500.000"); // Alpha: 1.000.000 + 500.000
    expect(html).toContain("Rp 900.000"); // Beta
    expect(html).toContain("Rp 370.000"); // Gamma: 300.000 + 50.000 + 20.000
  });

  test("jumlah item & belum selesai per vendor", async () => {
    const html = await (await app.request("/vendors")).text();
    // Gamma: 2 item, belum 0 → badge ghost "0".
    expect(html).toMatch(/Gamma[\s\S]*?badge-ghost badge-sm">0</);
    // Alpha: belum 1 → badge warning.
    expect(html).toMatch(/Alpha[\s\S]*?badge-warning badge-sm">1</);
  });

  test("filter-link per vendor ke /items?q= (URL-encoded)", async () => {
    const html = await (await app.request("/vendors")).text();
    expect(html).toContain('href="/items?q=Alpha"');
    expect(html).toContain('href="/items?q=V%2C%20%22Q%22"'); // koma/quote di-encode
  });

  test("badge menu = jumlah vendor aktif (punya item belum selesai, tanpa vendor kosong)", async () => {
    const html = await (await app.request("/vendors")).text();
    // Aktif: Alpha + Beta + 'V, "Q"' + <b>evil</b> = 4 (Gamma semua done, kosong dikecualikan).
    expect(html).toContain('href="/vendors"');
    expect(html).toMatch(/Rekap Vendor &amp; Bayar\s*<span class="badge badge-sm badge-ghost">4<\/span>/);
  });

  test("user-data di-esc di halaman vendor", async () => {
    const html = await (await app.request("/vendors")).text();
    expect(html).not.toContain("<b>evil</b>");
    expect(html).toContain("&lt;b&gt;evil&lt;/b&gt;");
  });
});

// ---------- /schedule ----------

describe("GET /schedule (timeline 3 kolom)", () => {
  test("public read — anonymous 200", async () => {
    expect((await app.request("/schedule")).status).toBe(200);
  });

  test("kolom: 2 merah (terlambat + hari ini), 4 kuning (H-3 + tanpa due), 3 hijau (done dalam window)", async () => {
    const html = await (await app.request("/schedule")).text();
    expect(html).toContain("Hari Ini &amp; Terlambat");
    expect(html).toContain("Mendatang &amp; Tanpa Due Date");
    expect(html).toContain("Selesai (Done = Yes)");
    // count badge per kolom.
    expect(html).toMatch(/Hari Ini &amp; Terlambat<\/h2>\s*<span class="badge badge-sm badge-ghost">2</);
    expect(html).toMatch(/Mendatang &amp; Tanpa Due Date<\/h2>\s*<span class="badge badge-sm badge-ghost">4</);
    expect(html).toMatch(/Selesai \(Done = Yes\)<\/h2>\s*<span class="badge badge-sm badge-ghost">3</);
  });

  test("isi kartu sesuai klasifikasi + gaya done", async () => {
    const html = await (await app.request("/schedule")).text();
    // Merah: "Alpha belum" (terlambat) sebelum "Beta hari ini".
    const iAlpha = html.indexOf("Alpha belum");
    const iBeta = html.indexOf("Beta hari ini");
    expect(iAlpha).toBeGreaterThan(-1);
    expect(iAlpha).toBeLessThan(iBeta);
    expect(html).toContain("Terlambat 1 hari");
    // Kuning: badge H-3.
    expect(html).toContain("H-3");
    // Hijau: strikethrough + greyed.
    expect(html).toContain("r-sched-done");
    expect(html).toContain("Gamma selesai baru");
    // Selesai lama (di luar window 30 hari) tidak tampil.
    expect(html).not.toContain("Gamma selesai lama");
  });

  test("harga Rp di kanan bawah kartu + kategori badge", async () => {
    const html = await (await app.request("/schedule")).text();
    expect(html).toContain("Rp 700.000");
    expect(html).toContain("badge-outline"); // kategori badge
    expect(html).toContain("r-sched-foot");
  });

  test("user-data di-esc di halaman jadwal", async () => {
    const html = await (await app.request("/schedule")).text();
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  test("editor+ melihat tombol + Item Baru di halaman jadwal", async () => {
    const anon = await (await app.request("/schedule")).text();
    expect(anon).not.toContain("+ Item Baru");
    const admin = await login("admin@rnd.dev", "password-admin");
    const html = await (await app.request("/schedule", { headers: cookie(admin) })).text();
    expect(html).toContain("+ Item Baru");
  });

  test("window selesai bisa di-config via RND_DONE_WINDOW_DAYS", async () => {
    const prev = process.env.RND_DONE_WINDOW_DAYS;
    process.env.RND_DONE_WINDOW_DAYS = "1"; // window 1 hari → selesai 5 hari lalu keluar
    try {
      const html = await (await app.request("/schedule")).text();
      expect(html).toContain("1 hari terakhir");
      expect(html).not.toContain("Gamma selesai mingguan");
      // Yang updated hari ini tetap masuk.
      expect(html).toContain("Gamma selesai baru");
    } finally {
      if (prev === undefined) delete process.env.RND_DONE_WINDOW_DAYS;
      else process.env.RND_DONE_WINDOW_DAYS = prev;
    }
  });
});

// ---------- /export.csv ----------

const stripBom = (s: string) => (s.startsWith("\uFEFF") ? s.slice(1) : s);

describe("GET /export.csv", () => {
  test("public read — anonymous & viewer 200, header canonical persis", async () => {
    const res = await app.request("/export.csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect((await app.request("/export.csv", { headers: cookie(viewer) })).status).toBe(200);

    const head = stripBom(await res.text()).split("\r\n")[0];
    expect(head).toBe(
      "date,item,kategori,deskripsi,vendor,qty,satuan,harga,total,payment,done,due_date,remarks",
    );
  });

  test("content-disposition attachment rnd-procurement-YYYYMMDD.csv", async () => {
    const res = await app.request("/export.csv");
    const cd = res.headers.get("content-disposition") ?? "";
    expect(cd).toContain("attachment");
    expect(cd).toMatch(/rnd-procurement-\d{8}\.csv/);
  });

  test("semua baris ada, nilai mentah (ISO tanggal, integer, done Yes/No)", async () => {
    const text = stripBom(await (await app.request("/export.csv")).text());
    const lines = text.trimEnd().split("\r\n");
    expect(lines).toHaveLength(1 + 10); // header + 10 fixture
    expect(text).toContain("2026-11-01,Alpha selesai,ATK,,Alpha,1,,0,1000000,,Yes,,");
    expect(text).toContain("Esc, ape"); // item ada (ter-quote di baris sendiri)
  });

  test("escaping: koma/quote/newline di-quoted sesuai RFC 4180", async () => {
    const text = stripBom(await (await app.request("/export.csv")).text());
    const lines = text.trimEnd().split("\r\n").slice(1);
    const esc = lines.find((l) => l.includes("Esc"));
    expect(esc).toBeDefined();
    // item "Esc, ape" quoted; vendor 'V, "Q"' quoted dengan quote digandakan;
    // deskripsi newline quoted (baris lanjutan bukan record baru).
    expect(esc).toContain('"Esc, ape"');
    expect(esc).toContain('"V, ""Q"""');
    expect(text).toContain('"baris satu\nbaris dua"');
  });

  test("ikut filter status (due → hanya yang terlambat)", async () => {
    const text = stripBom(await (await app.request("/export.csv?status=due")).text());
    const lines = text.trimEnd().split("\r\n").slice(1);
    expect(lines).toHaveLength(1); // hanya "Alpha belum"
    expect(lines[0]).toContain("Alpha belum");
    expect(lines[0]).toContain("No"); // done tetap No
    expect(lines[0]).toContain(yesterday); // tanggal mentah ISO
    expect(text).not.toContain("Alpha selesai");
  });

  test("ikut filter q (Beta → hanya baris Beta)", async () => {
    const text = stripBom(await (await app.request("/export.csv?q=Beta")).text());
    const lines = text.trimEnd().split("\r\n").slice(1);
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(l).toContain("Beta");
    expect(text).not.toContain("Alpha");
  });

  test("LIKE wildcard aman: q=% tidak bocor semua baris", async () => {
    const res = await app.request("/export.csv?q=100%25");
    const text = stripBom(await res.text());
    const lines = text.trimEnd().split("\r\n").slice(1);
    expect(lines).toHaveLength(0);
  });
});

// ---------- sidebar footer ----------

describe("layout: footer sinkronisasi", () => {
  test("note kecil 'Sinkronisasi Data' + status Stag & Aktif + link docs", async () => {
    const html = await (await app.request("/")).text();
    expect(html).toContain("Sinkronisasi Data");
    expect(html).toContain("Stag &amp; Aktif");
    expect(html).toContain("docs/IMPORT.md");
  });
});
