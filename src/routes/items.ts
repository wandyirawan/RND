import { Hono } from "hono";
import type { Context } from "hono";
import type { SQLQueryBindings } from "bun:sqlite";
import { getDb } from "../db.ts";
import { getSession, hasRole, requireRole, type SessionUser } from "../auth.ts";
import { getItemStats } from "../stats.ts";
import { layout } from "../views/layout.ts";
import {
  emptyFormState,
  listRegion,
  listRegionInner,
  modalBody,
  modalButton,
  oobListRegion,
  type FormErrors,
  type FormState,
  type Item,
  type ListRegionOpts,
  type StatusKey,
} from "../views/items.ts";
import { esc } from "../views/esc.ts";

/**
 * Daftar item & procurement (#4).
 * Read = public (viewer/anonymous). Semua mutasi di-gate requireRole:
 * create/update/toggle = editor+, delete = admin.
 * Update daftar selalu HTMX partial (#list-region) — no full-page reload.
 */

export const items = new Hono();

const PAGE_SIZE = 50;
const STATUSES: StatusKey[] = ["", "belum", "selesai", "due"];

// ---------- query builder ----------

type ListQuery = { status: StatusKey; q: string; page: number };

function parseQuery(c: Context): ListQuery {
  const rawStatus = c.req.query("status") ?? "";
  const status = (STATUSES as string[]).includes(rawStatus) ? (rawStatus as StatusKey) : "";
  const q = (c.req.query("q") ?? "").trim().slice(0, 100);
  const page = Math.max(1, Number.parseInt(c.req.query("page") ?? "1", 10) || 1);
  return { status, q, page };
}

/** Filter aktif dari referer (respons mutasi tetap di konteks filter user). */
function queryFromReferer(c: Context): ListQuery {
  const referer = c.req.header("referer");
  if (!referer) return { status: "", q: "", page: 1 };
  try {
    const sp = new URL(referer).searchParams;
    return {
      status: (STATUSES as string[]).includes(sp.get("status") ?? "")
        ? (sp.get("status") as StatusKey)
        : "",
      q: (sp.get("q") ?? "").trim().slice(0, 100),
      page: Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1),
    };
  } catch {
    return { status: "", q: "", page: 1 };
  }
}

/** LIKE pattern aman: escape \, %, _ di input user. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

/** Kondisi pencarian (item/vendor/kategori/deskripsi) + arg-nya. */
function searchCond(q: string): { sql: string; args: string[] } {
  if (!q) return { sql: "", args: [] };
  const pat = likePattern(q);
  return {
    sql:
      `(item LIKE ? ESCAPE '\\' OR vendor LIKE ? ESCAPE '\\'` +
      ` OR kategori LIKE ? ESCAPE '\\' OR deskripsi LIKE ? ESCAPE '\\')`,
    args: [pat, pat, pat, pat],
  };
}

/** Kondisi status (done / jatuh tempo) — tanpa arg. */
function statusCond(status: StatusKey): string {
  switch (status) {
    case "belum":
      return "done = 0";
    case "selesai":
      return "done = 1";
    case "due":
      return "done = 0 AND due_date IS NOT NULL AND due_date <> '' AND due_date < date('now')";
    default:
      return "";
  }
}

function whereSql(conds: string[]): string {
  const active = conds.filter(Boolean);
  return active.length ? `WHERE ${active.join(" AND ")}` : "";
}

/** Susun opts partial #list-region. firstId = item baru → dipin di atas. */
function buildOpts(user: SessionUser | null, query: ListQuery, firstId = 0): ListRegionOpts {
  const db = getDb();
  const canEdit = !!user && hasRole(user.role, "editor");
  const isAdmin = !!user && hasRole(user.role, "admin");

  const search = searchCond(query.q);
  const conds = [search.sql, statusCond(query.status)];

  // Tab counts: q dihitung, status diabaikan.
  const countsRow = db
    .query<{ semua: number; belum: number; selesai: number; due: number }, SQLQueryBindings[]>(
      `SELECT COUNT(*) AS semua,
         SUM(CASE WHEN done = 0 THEN 1 ELSE 0 END) AS belum,
         SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END) AS selesai,
         SUM(CASE WHEN done = 0 AND due_date IS NOT NULL AND due_date <> ''
                  AND due_date < date('now') THEN 1 ELSE 0 END) AS due
       FROM procurement_items ${whereSql([search.sql])}`,
    )
    .get(...search.args)!;
  const counts = {
    semua: countsRow.semua,
    belum: countsRow.belum ?? 0,
    selesai: countsRow.selesai ?? 0,
    due: countsRow.due ?? 0,
  };

  const total = db
    .query<{ n: number }, SQLQueryBindings[]>(
      `SELECT COUNT(*) AS n FROM procurement_items ${whereSql(conds)}`,
    )
    .get(...search.args)!.n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(query.page, pages);
  const offset = (page - 1) * PAGE_SIZE;

  const order = firstId
    ? "ORDER BY (id = ?) DESC, date DESC, id DESC"
    : "ORDER BY date DESC, id DESC";
  const orderArgs: SQLQueryBindings[] = firstId ? [firstId] : [];

  const rows = db
    .query<Item, SQLQueryBindings[]>(
      `SELECT * FROM procurement_items ${whereSql(conds)} ${order} LIMIT ? OFFSET ?`,
    )
    .all(...search.args, ...orderArgs, PAGE_SIZE, offset);

  return {
    items: rows,
    counts,
    status: query.status,
    q: query.q,
    page,
    pages,
    total,
    canEdit,
    isAdmin,
  };
}

// ---------- validasi form ----------

type Parsed = {
  state: FormState; // nilai mentah untuk re-render form saat error
  errors: FormErrors;
  values?: {
    date: string;
    item: string;
    kategori: string;
    deskripsi: string;
    vendor: string;
    qty: number;
    satuan: string;
    harga: number;
    total: number;
    payment: string;
    due_date: string;
    done: number;
    remarks: string;
  };
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateInt(raw: string): number | null {
  if (!DATE_RE.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00`))) return null;
  return 0;
}

function parseIntField(
  raw: string,
  fallback: number,
  min: number,
  label: string,
  errors: FormErrors,
): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const n = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(n) || String(n) !== trimmed || n < min) {
    errors[label] = `${label === "qty" ? "Qty" : label === "harga" ? "Harga" : "Total"} harus angka bulat ≥ ${min}.`;
    return fallback;
  }
  return n;
}

/** Validasi form item — errors per field, values siap insert kalau valid. */
function validateForm(body: Record<string, string>): Parsed {
  const errors: FormErrors = {};
  const str = (n: string) => (body[n] ?? "").trim();

  const state: FormState = {
    date: str("date"),
    item: str("item"),
    kategori: str("kategori"),
    deskripsi: str("deskripsi"),
    vendor: str("vendor"),
    qty: str("qty") || "1",
    satuan: str("satuan"),
    harga: str("harga"),
    total: str("total"),
    payment: str("payment"),
    due_date: str("due_date"),
    done: body["done"] === "on",
    remarks: str("remarks"),
  };

  if (!state.item) errors.item = "Nama item wajib diisi.";
  if (!state.kategori) errors.kategori = "Kategori wajib diisi.";

  const qty = parseIntField(state.qty, 1, 1, "qty", errors);
  const harga = parseIntField(state.harga, 0, 0, "harga", errors);
  let total = parseIntField(state.total, 0, 0, "total", errors);
  if (!state.total.trim()) total = harga * qty; // kosong → harga × qty

  for (const key of ["date", "due_date"] as const) {
    if (state[key] && parseDateInt(state[key]) === null) {
      errors[key] = "Format tanggal harus YYYY-MM-DD.";
    }
  }

  if (Object.keys(errors).length) return { state, errors };

  return {
    state,
    errors,
    values: {
      date: state.date,
      item: state.item,
      kategori: state.kategori,
      deskripsi: state.deskripsi,
      vendor: state.vendor,
      qty,
      satuan: state.satuan,
      harga,
      total,
      payment: state.payment,
      due_date: state.due_date,
      done: state.done ? 1 : 0,
      remarks: state.remarks,
    },
  };
}

/** Error unique index (item, vendor, date) → pesan inline, bukan 500. */
function isDuplicateError(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/.test(err.message);
}

// ---------- halaman & partial ----------

/** Konten atas halaman /items (judul kecil + tombol tambah). */
function pageHead(canEdit: boolean): string {
  return `<div class="r-row r-page-head">
  <p class="r-grow opacity-70">Data procurement tim R&amp;D — filter status, cari, kelola item.</p>
  ${canEdit
    ? modalButton({ url: "/items/new", label: "+ Item Baru", classes: "btn btn-primary btn-sm" })
    : `<span class="badge badge-ghost">Mode read-only</span>`}
</div>`;
}

function fullPage(user: SessionUser | null, opts: ListRegionOpts, stats: ReturnType<typeof getItemStats>): string {
  return layout({
    title: "Daftar Item & Procurement",
    active: "Daftar Item & Procurement",
    user: user?.email,
    canEdit: !!user && hasRole(user.role, "editor"),
    stats,
    content: `${pageHead(!!user && hasRole(user.role, "editor"))}
<div id="list-region">
${listRegionInner(opts)}
</div>`,
  });
}

/** Fragmen 200 kecil untuk kasus langka (id nggak valid / item hilang). */
function modalAlert(message: string): string {
  return `<div class="alert alert-error"><span>${esc(message)}</span></div>`;
}

// ---------- routes ----------

/** GET /items — halaman penuh, atau partial kalau HX-Request. */
items.get("/", (c) => {
  const user = getSession(c);
  const opts = buildOpts(user, parseQuery(c));
  if (c.req.header("hx-request")) {
    return c.html(listRegion(opts));
  }
  return c.html(fullPage(user, opts, getItemStats()));
});

// semua yang menulis → editor ke atas
const editorGate = requireRole("editor");

/** GET /items/new — form kosong di modal. */
items.get("/new", editorGate, (c) => {
  return c.html(
    modalBody({
      heading: "Item Baru",
      action: "/items",
      values: emptyFormState,
      errors: {},
    }),
  );
});

/** GET /items/:id/edit — form terisi di modal. */
items.get("/:id/edit", editorGate, (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id)) return c.html(modalAlert("ID item tidak valid."));
  const row = getDb().query<Item, [number]>("SELECT * FROM procurement_items WHERE id = ?").get(id);
  if (!row) return c.html(modalAlert("Item tidak ditemukan (mungkin sudah dihapus)."));
  return c.html(
    modalBody({
      heading: "Edit Item",
      action: `/items/${id}`,
      values: {
        date: row.date ?? "",
        item: row.item,
        kategori: row.kategori ?? "",
        deskripsi: row.deskripsi ?? "",
        vendor: row.vendor ?? "",
        qty: String(row.qty),
        satuan: row.satuan ?? "",
        harga: String(row.harga),
        total: String(row.total),
        payment: row.payment ?? "",
        due_date: row.due_date ?? "",
        done: row.done === 1,
        remarks: row.remarks ?? "",
      },
      errors: {},
    }),
  );
});

/** POST /items — create (editor+). Sukses: oob list + tutup modal. */
items.post("/", editorGate, async (c) => {
  const body = await c.req.parseBody().then((b) =>
    Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === "string" ? v : ""])),
  );
  const parsed = validateForm(body);
  if (!parsed.values) {
    return c.html(modalBody({ heading: "Item Baru", action: "/items", values: parsed.state, errors: parsed.errors }));
  }
  const db = getDb();
  try {
    const res = db
      .query(
        `INSERT INTO procurement_items (date, item, kategori, deskripsi, vendor, qty, satuan, harga, total, payment, done, due_date, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        parsed.values.date, parsed.values.item, parsed.values.kategori, parsed.values.deskripsi,
        parsed.values.vendor, parsed.values.qty, parsed.values.satuan, parsed.values.harga,
        parsed.values.total, parsed.values.payment, parsed.values.done, parsed.values.due_date,
        parsed.values.remarks,
      );
    const opts = buildOpts(getSession(c), queryFromReferer(c), Number(res.lastInsertRowid));
    return c.html(oobListRegion(opts), 200, { "HX-Trigger": "rnd:modal-close" });
  } catch (err) {
    if (isDuplicateError(err)) {
      parsed.errors.form = "Gagal simpan: kombinasi item + vendor + tanggal sudah ada.";
    } else {
      parsed.errors.form = "Gagal simpan item (kesalahan tak terduga).";
    }
    return c.html(modalBody({ heading: "Item Baru", action: "/items", values: parsed.state, errors: parsed.errors }));
  }
});

/** POST /items/:id — update (editor+). */
items.post("/:id", editorGate, async (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id)) return c.html(modalAlert("ID item tidak valid."));
  const db = getDb();
  const row = db.query<Item, [number]>("SELECT id FROM procurement_items WHERE id = ?").get(id);
  if (!row) return c.html(modalAlert("Item tidak ditemukan (mungkin sudah dihapus)."));

  const body = await c.req.parseBody().then((b) =>
    Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === "string" ? v : ""])),
  );
  const parsed = validateForm(body);
  if (!parsed.values) {
    return c.html(modalBody({ heading: "Edit Item", action: `/items/${id}`, values: parsed.state, errors: parsed.errors }));
  }
  try {
    db.query(
      `UPDATE procurement_items SET date = ?, item = ?, kategori = ?, deskripsi = ?, vendor = ?,
         qty = ?, satuan = ?, harga = ?, total = ?, payment = ?, done = ?, due_date = ?, remarks = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE id = ?`,
    ).run(
      parsed.values.date, parsed.values.item, parsed.values.kategori, parsed.values.deskripsi,
      parsed.values.vendor, parsed.values.qty, parsed.values.satuan, parsed.values.harga,
      parsed.values.total, parsed.values.payment, parsed.values.done, parsed.values.due_date,
      parsed.values.remarks, id,
    );
    const opts = buildOpts(getSession(c), queryFromReferer(c));
    return c.html(oobListRegion(opts), 200, { "HX-Trigger": "rnd:modal-close" });
  } catch (err) {
    if (isDuplicateError(err)) {
      parsed.errors.form = "Gagal simpan: kombinasi item + vendor + tanggal sudah ada.";
    } else {
      parsed.errors.form = "Gagal simpan item (kesalahan tak terduga).";
    }
    return c.html(modalBody({ heading: "Edit Item", action: `/items/${id}`, values: parsed.state, errors: parsed.errors }));
  }
});

/** DELETE /items/:id — hapus permanen (admin saja), konfirmasi via hx-confirm. */
items.delete("/:id", requireRole("admin"), (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id)) return c.html(modalAlert("ID item tidak valid."));
  getDb().query("DELETE FROM procurement_items WHERE id = ?").run(id);
  const opts = buildOpts(getSession(c), queryFromReferer(c));
  return c.html(listRegion(opts));
});

/** POST /items/:id/toggle — flip done (editor+), swap row via list region. */
items.post("/:id/toggle", editorGate, (c) => {
  const id = Number.parseInt(c.req.param("id"), 10);
  if (!Number.isInteger(id)) return c.html(modalAlert("ID item tidak valid."));
  getDb()
    .query(
      `UPDATE procurement_items SET done = 1 - done,
         updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE id = ?`,
    )
    .run(id);
  const opts = buildOpts(getSession(c), queryFromReferer(c));
  return c.html(listRegion(opts));
});
