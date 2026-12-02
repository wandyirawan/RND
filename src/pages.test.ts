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
 * Halaman dashboard + CRUD item (#4).
 * DB tmp + user 3 role + fixture procurement_items — angka dashboard
 * dihitung dari fixture yang sama, jadi math-nya bisa di-assert keras.
 */

const dir = mkdtempSync(join(tmpdir(), "rnd-pages-"));
const dbPath = join(dir, "pages.db");

// ---------- fixture ----------

const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const today = iso(Date.now());
const yesterday = iso(Date.now() - DAY);
const in5days = iso(Date.now() + 5 * DAY);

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
  await seedUser(db, "editor@rnd.dev", "password-editor", "editor");
  await seedUser(db, "viewer@rnd.dev", "password-viewer", "viewer");

  // Urutan insert ngatur id — 5 terakhir tampil di "Item Terbaru" dashboard.
  insertItem(db, {
    item: "SSD 1TB NVMe",
    kategori: "Komponen",
    vendor: "Shopee",
    qty: 1,
    harga: 1200000,
    total: 1200000,
    done: 1,
    date: "2026-11-10",
  });
  insertItem(db, {
    item: "Mouse wireless",
    kategori: "ATK",
    vendor: "Shopee",
    qty: 3,
    satuan: "Pcs",
    harga: 150000,
    total: 450000,
    due_date: in5days,
    date: "2026-11-12",
  });
  insertItem(db, {
    item: "Kertas HVS A4",
    kategori: "ATK",
    vendor: "Toko Bangunan",
    qty: 10,
    satuan: "Rim",
    harga: 30000,
    total: 300000,
    date: "2026-11-13",
  });
  insertItem(db, {
    item: "Kopi biji 1kg",
    kategori: "Konsumsi",
    vendor: "Roastery",
    qty: 2,
    harga: 125000,
    total: 250000,
    done: 1,
    due_date: yesterday,
    date: "2026-11-14",
  });
  insertItem(db, {
    item: "<img src=x onerror=alert(1)>",
    kategori: "Jaringan",
    deskripsi: "Detail <b>tebal</b> & kabel",
    vendor: "PT. Kabel & Co",
    qty: 1,
    harga: 99000,
    total: 99000,
    remarks: "Multi\nline remarks",
    due_date: today,
    date: "2026-11-15",
  });
  // Terlambat: due kemarin, belum selesai → 1 item jatuh tempo.
  insertItem(db, {
    item: "Kabel LAN Cat6 100m",
    kategori: "Jaringan",
    vendor: "Tokopedia",
    qty: 2,
    satuan: "Box",
    harga: 350000,
    total: 700000,
    due_date: yesterday,
    date: "2026-11-16",
  });
  // Total nilai fixture = 1.200.000+450.000+300.000+250.000+99.000+700.000 = 2.999.000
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

const formPost = (url: string, body: Record<string, string>, token?: string) =>
  app.request(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(token ? cookie(token) : {}),
    },
    body: new URLSearchParams(body),
  });

const countItems = () =>
  (globalThis.__rndDb as Database).query<{ n: number }, []>(
    "SELECT COUNT(*) n FROM procurement_items",
  ).get()!.n;

const LOGIN_FORM = { item: "Item Uji", kategori: "ATK", vendor: "V", qty: "2", harga: "10000" };

// ---------- dashboard ----------

describe("GET / (dashboard)", () => {
  test("200 — kartu stat dengan angka dari fixture", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    // total 6, belum 4, selesai 2, terlambat 1, nilai 2.999.000
    expect(html).toContain("Total Item");
    expect(html).toContain('r-stat-value">6<');
    expect(html).toContain('r-stat-value">4<');
    expect(html).toContain('r-stat-value">2<');
    expect(html).toContain('r-stat-value">1<');
    expect(html).toContain("Rp 2.999.000");
    // kartu link ke daftar terfilter
    expect(html).toContain('href="/items?status=belum"');
    expect(html).toContain('href="/items?status=selesai"');
    expect(html).toContain('href="/items?status=due"');
  });

  test("badge sidebar + quick filter status dengan count", async () => {
    const html = await (await app.request("/")).text();
    expect(html).toContain('href="/items"');
    expect(html).toContain(">Belum Selesai</span>");
    expect(html).toContain(">Jatuh Tempo</span>");
    expect(html).toContain('href="/items?status=due"');
  });

  test("item terbaru: badge terlambat + done", async () => {
    const html = await (await app.request("/")).text();
    expect(html).toContain("Terlambat 1 hari"); // kabel LAN
    expect(html).toContain("H-5"); // mouse wireless
    expect(html).toContain("Hari ini"); // row XSS
    expect(html).toContain("Item Terbaru");
  });

  test("semua user-data di-esc (XSS tidak lolos)", async () => {
    const html = await (await app.request("/")).text();
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
    expect(html).not.toContain("PT. Kabel & Co"); // & mentah harus di-esc
    expect(html).toContain("PT. Kabel &amp; Co");
  });
});

// ---------- daftar item: read ----------

describe("GET /items (daftar)", () => {
  test("public read — anonymous 200, baris fixture tampil", async () => {
    const res = await app.request("/items");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("SSD 1TB NVMe");
    expect(html).toContain("Kabel LAN Cat6 100m");
    expect(html).toContain("Rp 1.200.000");
    expect(html).toContain("badge-outline"); // kategori badge
    expect(html).toContain("Multi\nline remarks"); // remarks tooltip (esc + newline asli)
  });

  test("viewer read-only: tanpa tombol tulis, toggle disabled", async () => {
    const token = await login("viewer@rnd.dev", "password-viewer");
    const html = await (await app.request("/items", { headers: cookie(token) })).text();
    expect(html).toContain("Mode read-only");
    expect(html).not.toContain("+ Item Baru");
    expect(html).not.toContain(">Edit</button>");
    expect(html).not.toContain(">Hapus</button>");
    expect(html).toContain("disabled"); // toggle done
  });

  test("editor melihat aksi tulis", async () => {
    const token = await login("editor@rnd.dev", "password-editor");
    const html = await (await app.request("/items", { headers: cookie(token) })).text();
    expect(html).toContain("+ Item Baru");
    expect(html).toContain(">Edit</button>");
    expect(html).not.toContain(">Hapus</button>"); // delete admin only
  });

  test("admin melihat aksi hapus", async () => {
    const token = await login("admin@rnd.dev", "password-admin");
    const html = await (await app.request("/items", { headers: cookie(token) })).text();
    expect(html).toContain(">Hapus</button>");
    expect(html).toContain("hx-confirm");
  });

  test("HX-Request → partial tanpa doctype", async () => {
    const res = await app.request("/items", { headers: { "hx-request": "true" } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('id="list-region"');
    expect(html).not.toContain("<!doctype");
    expect(html).toContain("Semua"); // tab
  });

  test("quick filter status: belum / selesai / due", async () => {
    const belum = await (await app.request("/items?status=belum")).text();
    expect(belum).not.toContain("SSD 1TB NVMe"); // selesai
    expect(belum).toContain("Kabel LAN Cat6 100m");

    const selesai = await (await app.request("/items?status=selesai")).text();
    expect(selesai).toContain("SSD 1TB NVMe");
    expect(selesai).toContain("Kopi biji 1kg");
    expect(selesai).not.toContain("Kertas HVS A4");

    const due = await (await app.request("/items?status=due")).text();
    expect(due).toContain("Kabel LAN Cat6 100m"); // satu-satunya terlambat
    expect(due).not.toContain("Mouse wireless");
    expect(due).not.toContain("SSD 1TB NVMe");
  });

  test("search q: item / vendor / kategori / deskripsi", async () => {
    const item = await (await app.request("/items?q=SSD")).text();
    expect(item).toContain("SSD 1TB NVMe");
    expect(item).not.toContain("Kertas HVS A4");

    const vendor = await (await app.request("/items?q=Kabel")).text();
    expect(vendor).toContain("Kabel LAN Cat6 100m"); // di item
    expect(vendor).toContain("&lt;img src=x"); // vendor PT. Kabel &amp; Co

    const kategori = await (await app.request("/items?q=Jaringan")).text();
    expect(kategori).toContain("Kabel LAN Cat6 100m");
    expect(kategori).not.toContain("Kertas HVS A4");

    const deskripsi = await (await app.request("/items?q=tebal")).text();
    expect(deskripsi).toContain("&lt;img src=x"); // deskripsi "Detail <b>tebal</b>..."
    expect(deskripsi).not.toContain("Mouse wireless");
  });

  test("search aman LIKE wildcard (%, _) — di-escape jadi literal", async () => {
    // Tanpa escape, '%' akan match "100m"; dengan escape, butuh '100%' literal.
    const pct = await app.request("/items?q=100%25");
    expect(pct.status).toBe(200);
    const pctHtml = await pct.text();
    expect(pctHtml).toContain("Tidak ada item yang cocok");
    expect(pctHtml).not.toContain("Kabel LAN Cat6 100m");

    const underscore = await app.request("/items?q=SS_");
    expect(underscore.status).toBe(200);
    const html = await underscore.text();
    expect(html).toContain("Tidak ada item yang cocok"); // _ = literal, bukan wildcard
    expect(html).not.toContain("SSD 1TB NVMe");
  });

  test("tab count mengikuti q (status diabaikan)", async () => {
    const html = await (await app.request("/items?q=SSD")).text();
    // Semua = 1 (SSD), sementara sidebar tanpa q = 6 — count tab ngikutin q.
    expect(html).toContain("Semua <span class=\"badge badge-sm badge-ghost\">1</span>");
    expect(html).toContain("Belum Selesai <span class=\"badge badge-sm badge-ghost\">0</span>");
    expect(html).toContain("Selesai <span class=\"badge badge-sm badge-ghost\">1</span>");
  });
});

// ---------- modal & validasi ----------

describe("modal form", () => {
  test("GET /items/new — anonymous & viewer 403", async () => {
    expect((await app.request("/items/new")).status).toBe(403);
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect((await app.request("/items/new", { headers: cookie(viewer) })).status).toBe(403);
  });

  test("GET /items/new — editor 200 form kosong", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const res = await app.request("/items/new", { headers: cookie(editor) });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('hx-post="/items"');
    expect(html).toContain('name="item"');
    expect(html).toContain('name="harga"');
    expect(html).toContain('name="due_date"');
  });

  test("GET /items/:id/edit — editor 200 terisi; id aneh ditangani", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const db = globalThis.__rndDb as Database;
    const id = db
      .query<{ id: number }, []>("SELECT id FROM procurement_items WHERE item = 'SSD 1TB NVMe'")
      .get()!.id;
    const html = await (
      await app.request(`/items/${id}/edit`, { headers: cookie(editor) })
    ).text();
    expect(html).toContain(`hx-post="/items/${id}"`);
    expect(html).toContain('value="SSD 1TB NVMe"');
    expect(html).toContain('value="1200000"');

    const bad = await app.request("/items/999999/edit", { headers: cookie(editor) });
    expect(bad.status).toBe(200);
    expect(await bad.text()).toContain("tidak ditemukan");
  });
});

// ---------- create ----------

describe("POST /items (create)", () => {
  test("anonymous & viewer → 403, nggak nambah baris", async () => {
    const before = countItems();
    expect((await formPost("/items", LOGIN_FORM)).status).toBe(403);
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect((await formPost("/items", LOGIN_FORM, viewer)).status).toBe(403);
    expect(countItems()).toBe(before);
  });

  test("editor sukses → oob list-region + HX-Trigger tutup modal + baris masuk", async () => {
    const before = countItems();
    const editor = await login("editor@rnd.dev", "password-editor");
    const res = await formPost(
      "/items",
      { ...LOGIN_FORM, date: "2026-11-20", due_date: "2026-12-05" },
      editor,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("hx-trigger")).toBe("rnd:modal-close");
    const html = await res.text();
    expect(html).toContain('id="list-region" hx-swap-oob="true"');
    expect(html).toContain("Item Uji"); // pin di atas
    expect(countItems()).toBe(before + 1);
  });

  test("total kosong → dihitung harga × qty", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    await formPost("/items", { item: "Hitung Total", kategori: "ATK", qty: "3", harga: "100000" }, editor);
    const row = (globalThis.__rndDb as Database)
      .query<{ total: number }, [string]>("SELECT total FROM procurement_items WHERE item = ?")
      .get("Hitung Total")!;
    expect(row.total).toBe(300000);
  });

  test("validasi gagal → error inline, tanpa insert", async () => {
    const before = countItems();
    const editor = await login("editor@rnd.dev", "password-editor");
    const res = await formPost("/items", { item: "", kategori: "", qty: "abc" }, editor);
    expect(res.status).toBe(200); // tetap 200 biar htmx swap error ke modal
    const html = await res.text();
    expect(html).toContain("Nama item wajib diisi.");
    expect(html).toContain("Kategori wajib diisi.");
    expect(html).toContain("Qty harus angka bulat ≥ 1.");
    expect(html).toContain('hx-post="/items"'); // form di-render ulang
    expect(countItems()).toBe(before);
  });

  test("tanggal rusak ditolak inline", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const res = await formPost(
      "/items",
      { item: "Tgl Rusak", kategori: "ATK", due_date: "05-12-2026" },
      editor,
    );
    expect(await res.text()).toContain("Format tanggal harus YYYY-MM-DD.");
  });

  test("duplikat (item, vendor, date) → pesan inline, bukan 500", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const res = await formPost(
      "/items",
      { ...LOGIN_FORM, date: "2026-11-20" }, // sama dengan yang sukses di atas
      editor,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("sudah ada");
  });
});

// ---------- update / toggle / delete ----------

describe("POST /items/:id (update)", () => {
  // Item "Mouse wireless" di-rename test "editor sukses" → pakai LIKE biar tetap ketemu.
  const itemId = () =>
    (globalThis.__rndDb as Database)
      .query<{ id: number }, [string]>(
        "SELECT id FROM procurement_items WHERE item LIKE 'Mouse wireless%' ORDER BY id LIMIT 1",
      )
      .get("Mouse wireless%")!.id;

  test("anonymous & viewer → 403, data tidak berubah", async () => {
    const before = countItems();
    expect((await formPost(`/items/${itemId()}`, LOGIN_FORM)).status).toBe(403);
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect((await formPost(`/items/${itemId()}`, LOGIN_FORM, viewer)).status).toBe(403);
    expect(countItems()).toBe(before);
  });

  test("editor sukses → field berubah, updated_at bergeser", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const db = globalThis.__rndDb as Database;
    // Tandai created_at lama biar pergeseran updated_at pasti kelihatan.
    db.query("UPDATE procurement_items SET created_at = '2020-01-01T00:00:00Z' WHERE id = ?").run(itemId());
    const res = await formPost(
      `/items/${itemId()}`,
      { item: "Mouse wireless upgraded", kategori: "ATK", qty: "2", harga: "160000", done: "on" },
      editor,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("hx-trigger")).toBe("rnd:modal-close");
    const row = db
      .query<Record<string, unknown>, [number]>("SELECT * FROM procurement_items WHERE id = ?")
      .get(itemId())!;
    expect(row.item).toBe("Mouse wireless upgraded");
    expect(row.qty).toBe(2);
    expect(row.harga).toBe(160000);
    expect(row.total).toBe(320000); // auto harga × qty
    expect(row.done).toBe(1);
    expect(String(row.updated_at)).not.toBe("2020-01-01T00:00:00Z");
  });

  test("validasi gagal → error inline, data tidak berubah", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const db = globalThis.__rndDb as Database;
    const before = db
      .query<{ item: string }, [number]>("SELECT item FROM procurement_items WHERE id = ?")
      .get(itemId())!.item;
    const res = await formPost(`/items/${itemId()}`, { item: "", kategori: "" }, editor);
    expect(await res.text()).toContain("Nama item wajib diisi.");
    const after = db
      .query<{ item: string }, [number]>("SELECT item FROM procurement_items WHERE id = ?")
      .get(itemId())!.item;
    expect(after).toBe(before);
  });
});

describe("POST /items/:id/toggle (done)", () => {
  const uncompleted = () =>
    (globalThis.__rndDb as Database)
      .query<{ id: number }, []>(
        "SELECT id FROM procurement_items WHERE item = 'Kertas HVS A4'",
      )
      .get()!.id;

  test("anonymous & viewer → 403", async () => {
    expect((await app.request(`/items/${uncompleted()}/toggle`, { method: "POST" })).status).toBe(403);
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect(
      (
        await app.request(`/items/${uncompleted()}/toggle`, {
          method: "POST",
          headers: cookie(viewer),
        })
      ).status,
    ).toBe(403);
  });

  test("editor → done flip 0→1, lalu 1→0", async () => {
    const editor = await login("editor@rnd.dev", "password-editor");
    const db = globalThis.__rndDb as Database;
    const id = uncompleted();

    await app.request(`/items/${id}/toggle`, { method: "POST", headers: cookie(editor) });
    expect(db.query<{ done: number }, [number]>("SELECT done FROM procurement_items WHERE id = ?").get(id)!.done).toBe(1);

    await app.request(`/items/${id}/toggle`, { method: "POST", headers: cookie(editor) });
    expect(db.query<{ done: number }, [number]>("SELECT done FROM procurement_items WHERE id = ?").get(id)!.done).toBe(0);
  });
});

describe("DELETE /items/:id", () => {
  const doomed = () =>
    (globalThis.__rndDb as Database)
      .query<{ id: number }, []>("SELECT id FROM procurement_items WHERE item = 'Hitung Total'")
      .get()!.id;

  test("anonymous, viewer, editor → 403, baris tetap ada", async () => {
    const before = countItems();
    expect((await app.request(`/items/${doomed()}`, { method: "DELETE" })).status).toBe(403);
    const viewer = await login("viewer@rnd.dev", "password-viewer");
    expect((await app.request(`/items/${doomed()}`, { method: "DELETE", headers: cookie(viewer) })).status).toBe(403);
    const editor = await login("editor@rnd.dev", "password-editor");
    expect((await app.request(`/items/${doomed()}`, { method: "DELETE", headers: cookie(editor) })).status).toBe(403);
    expect(countItems()).toBe(before);
  });

  test("admin → baris terhapus", async () => {
    const admin = await login("admin@rnd.dev", "password-admin");
    const before = countItems();
    const res = await app.request(`/items/${doomed()}`, { method: "DELETE", headers: cookie(admin) });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('id="list-region"'); // list di-refresh
    expect(countItems()).toBe(before - 1);
    const gone = (globalThis.__rndDb as Database)
      .query("SELECT id FROM procurement_items WHERE item = 'Hitung Total'")
      .get();
    expect(gone).toBeNull();
  });
});

// ---------- pagination ----------

describe("pagination (50/halaman)", () => {
  test("total > 50 → 2 halaman, next/prev jalan, clamp aman", async () => {
    const db = globalThis.__rndDb as Database;
    const start = countItems();
    const add = 56 - start; // pastikan total tepat 56 → 2 halaman
    expect(add).toBeGreaterThan(0);
    const insert = db.query(
      "INSERT INTO procurement_items (item, kategori, vendor, date) VALUES (?, 'Bulk', 'BulkCorp', '2026-10-01')",
    );
    db.transaction(() => {
      for (let i = 0; i < add; i++) insert.run(`Bulk item ${i + 1}`);
    })();

    expect(countItems()).toBe(56);

    // Urutan: date DESC, id DESC → bulk (2026-10-01) di bawah fixture 2026-11-*,
    // lalu item tanpa tanggal ("") paling bawah. 7 fixture + 43 bulk di halaman 1.
    const page1 = await (await app.request("/items")).text();
    expect(page1).toContain("Bulk item 48"); // id besar duluan
    expect(page1).not.toContain("Bulk item 5</span>"); // Bulk 1–5 di halaman 2
    expect(page1).toContain("Halaman 1 dari 2");
    expect(page1).toContain('hx-get="/items?page=2"'); // next link

    const page2 = await (await app.request("/items?page=2")).text();
    expect(page2).toContain("Bulk item 5</span>");
    expect(page2).toContain("Mouse wireless upgraded"); // item tanpa date → paling akhir
    expect(page2).toContain("Halaman 2 dari 2");
    expect(page2).toContain('hx-get="/items"'); // prev link (page 1 = tanpa param)

    const page99 = await (await app.request("/items?page=99")).text();
    expect(page99).toContain("Halaman 2 dari 2"); // clamp ke halaman terakhir
  });
});
