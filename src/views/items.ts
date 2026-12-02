import { esc } from "./esc.ts";
import { dueBadge, rupiah } from "../format.ts";

/**
 * View daftar item & procurement (#4) — server-rendered HTMX partials.
 * Semua interpolasi user-data lewat esc(). Atribut URL selalu dibangun
 * dari param internal (bukan mentah user).
 */

export type Item = {
  id: number;
  date: string;
  item: string;
  kategori: string | null;
  deskripsi: string | null;
  vendor: string;
  qty: number;
  satuan: string | null;
  harga: number;
  total: number;
  payment: string | null;
  done: number;
  due_date: string | null;
  remarks: string | null;
};

export type StatusKey = "" | "belum" | "selesai" | "due";

const STATUS_LABELS: Record<string, string> = {
  "": "Semua",
  belum: "Belum Selesai",
  selesai: "Selesai",
  due: "Jatuh Tempo",
};

/** Bangun URL /items dari filter — param di-esc saat masuk atribut. */
function itemsUrl(status: string, q: string, page: number): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return `/items${qs ? `?${qs}` : ""}`;
}

/** Tombol aksi HTMX yang buka modal (form baru / edit) di #item-modal. */
export function modalButton(
  attrs: { url: string; label: string; classes: string },
): string {
  return `<button type="button" class="${attrs.classes}"
    hx-get="${esc(attrs.url)}" hx-target="#item-modal-body" hx-swap="innerHTML"
    hx-on::after-swap="document.getElementById('item-modal').showModal()">${esc(attrs.label)}</button>`;
}

// ---------- baris tabel ----------

function itemRow(it: Item, canEdit: boolean, isAdmin: boolean): string {
  const tooltip = [it.item, it.deskripsi].filter(Boolean).join("\n");
  const actions: string[] = [];
  if (canEdit) {
    actions.push(
      modalButton({
        url: `/items/${it.id}/edit`,
        label: "Edit",
        classes: "btn btn-ghost btn-xs",
      }),
    );
  }
  if (isAdmin) {
    actions.push(
      `<button type="button" class="btn btn-ghost btn-xs text-error"
        hx-delete="/items/${it.id}" hx-target="#list-region" hx-swap="outerHTML"
        hx-confirm="Hapus item &quot;${esc(it.item)}&quot;? Tindakan ini permanen.">Hapus</button>`,
    );
  }
  return `<tr>
    <td class="r-nowrap">${esc(it.date || "—")}</td>
    <td>
      <span class="r-truncate" title="${esc(tooltip)}">${esc(it.item)}</span>
      <div class="r-sub">${esc(it.payment || "")}</div>
    </td>
    <td><span class="badge badge-outline badge-sm">${esc(it.kategori || "—")}</span></td>
    <td><span class="r-truncate" title="${esc(it.vendor)}">${esc(it.vendor || "—")}</span></td>
    <td class="r-nowrap">${esc(it.qty)}${it.satuan ? ` ${esc(it.satuan)}` : ""}</td>
    <td class="r-nowrap r-num">${rupiah(it.harga)}</td>
    <td class="r-nowrap r-num">${rupiah(it.total)}</td>
    <td>${dueBadge(it.due_date, it.done === 1)}</td>
    <td>
      <input type="checkbox" class="toggle toggle-success toggle-sm r-done"
        ${it.done === 1 ? "checked" : ""} ${canEdit ? "" : "disabled"}
        aria-label="Tandai selesai"
        hx-post="/items/${it.id}/toggle" hx-target="#list-region" hx-swap="outerHTML" />
    </td>
    <td><span class="r-truncate r-sub" title="${esc(it.remarks || "")}">${esc(it.remarks || "—")}</span></td>
    <td class="r-nowrap">${actions.join(" ") || ""}</td>
  </tr>`;
}

// ---------- list region (partial utama) ----------

export type ListRegionOpts = {
  items: Item[];
  counts: { semua: number; belum: number; selesai: number; due: number };
  status: StatusKey;
  q: string;
  page: number;
  pages: number;
  total: number; // jumlah baris filter aktif (bukan semua)
  canEdit: boolean;
  isAdmin: boolean;
};

function tab(status: StatusKey, opts: ListRegionOpts): string {
  const count = opts.counts[
    status === "" ? "semua" : status === "due" ? "due" : (status as "belum" | "selesai")
  ];
  const active = opts.status === status ? " tab-active" : "";
  return `<a role="tab" class="tab${active}"
    hx-get="${esc(itemsUrl(status, opts.q, 1))}" hx-target="#list-region"
    hx-swap="outerHTML" hx-push-url="${esc(itemsUrl(status, opts.q, 1))}">
    ${esc(STATUS_LABELS[status])} <span class="badge badge-sm badge-ghost">${count}</span></a>`;
}

/** Partial #list-region (isi) — tabs + search + tabel + pagination. */
export function listRegionInner(opts: ListRegionOpts): string {
  const rows = opts.items.map((it) => itemRow(it, opts.canEdit, opts.isAdmin)).join("\n");

  const empty = opts.items.length === 0
    ? `<div class="alert alert-info my-4"><span>Tidak ada item yang cocok${opts.q ? ` dengan pencarian &quot;${esc(opts.q)}&quot;` : ""}.</span></div>`
    : "";

  const pagination = opts.pages > 1
    ? `<div class="r-row r-pagebar">
      <span class="text-sm opacity-70">Halaman ${opts.page} dari ${opts.pages} · ${opts.total} item</span>
      <div class="join">
        ${opts.page > 1
          ? `<a class="join-item btn btn-sm"
              hx-get="${esc(itemsUrl(opts.status, opts.q, opts.page - 1))}"
              hx-target="#list-region" hx-swap="outerHTML"
              hx-push-url="${esc(itemsUrl(opts.status, opts.q, opts.page - 1))}">« Prev</a>`
          : `<a class="join-item btn btn-sm" aria-disabled="true">« Prev</a>`}
        ${opts.page < opts.pages
          ? `<a class="join-item btn btn-sm"
              hx-get="${esc(itemsUrl(opts.status, opts.q, opts.page + 1))}"
              hx-target="#list-region" hx-swap="outerHTML"
              hx-push-url="${esc(itemsUrl(opts.status, opts.q, opts.page + 1))}">Next »</a>`
          : `<a class="join-item btn btn-sm" aria-disabled="true">Next »</a>`}
      </div>
    </div>`
    : `<div class="r-pagebar text-sm opacity-70">${opts.total} item</div>`;

  return `<div id="list-region">
  <div class="r-row r-filterbar">
    <div role="tablist" class="tabs tabs-box">
${(["", "belum", "selesai", "due"] as StatusKey[])
    .map((s) => tab(s, opts))
    .join("\n")}
    </div>
    <input type="search" name="q" value="${esc(opts.q)}"
      class="input input-sm r-search" placeholder="Cari item / vendor / kategori…"
      hx-get="${esc(itemsUrl(opts.status, "", 1))}"
      hx-trigger="input changed delay:300ms, search"
      hx-target="#list-region" hx-swap="outerHTML" hx-push-url="true" />
  </div>
  <div class="card bg-base-100 r-shadow">
    <div class="card-body p-0">
      <div class="r-table-wrap">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>Tanggal</th><th>Item</th><th>Kategori</th><th>Vendor</th>
              <th>Qty</th><th>Harga</th><th>Total</th><th>Due</th>
              <th>Done</th><th>Remarks</th>${opts.canEdit ? "<th>Aksi</th>" : ""}
            </tr>
          </thead>
          <tbody>
${rows}
          </tbody>
        </table>
${empty}
      </div>
    </div>
  </div>
${pagination}
</div>`;
}

/** #list-region utuh (dipakai respons GET halaman & partial). */
export function listRegion(opts: ListRegionOpts): string {
  return `<div id="list-region">
${listRegionInner(opts)}
</div>`;
}

// ---------- modal form (tambah / edit) ----------

export type FormState = {
  date: string;
  item: string;
  kategori: string;
  deskripsi: string;
  vendor: string;
  qty: string;
  satuan: string;
  harga: string;
  total: string;
  payment: string;
  due_date: string;
  done: boolean;
  remarks: string;
};

export type FormErrors = Record<string, string>;

export const emptyFormState: FormState = {
  date: "",
  item: "",
  kategori: "",
  deskripsi: "",
  vendor: "",
  qty: "1",
  satuan: "",
  harga: "",
  total: "",
  payment: "",
  due_date: "",
  done: false,
  remarks: "",
};

function field(
  label: string,
  inner: string,
  error?: string,
  span2 = false,
): string {
  return `<label class="r-field${span2 ? " r-span2" : ""}">
  <span>${esc(label)}</span>
  ${inner}
  ${error ? `<span class="r-error">${esc(error)}</span>` : ""}
</label>`;
}

function input(
  name: string,
  state: FormState,
  extra = "",
): string {
  return `<input type="text" name="${name}" value="${esc(String((state as unknown as Record<string, string>)[name] ?? ""))}"
    class="input input-sm input-bordered" ${extra} />`;
}

/** Isi modal form — partial #item-modal-body. action = "/items" atau "/items/:id". */
export function modalBody(opts: {
  heading: string;
  action: string;
  values: FormState;
  errors: FormErrors;
}): string {
  const e = opts.errors;
  const alert = e.form || Object.keys(e).length
    ? `<div class="alert alert-error py-2"><span>${esc(e.form ?? "Periksa isian yang ditandai.")}</span></div>`
    : "";
  const done = opts.values.done ? "checked" : "";
  return `<form hx-post="${esc(opts.action)}" hx-target="#item-modal-body" hx-swap="innerHTML">
  <h3 class="r-modal-title">${esc(opts.heading)}</h3>
  ${alert}
  <div class="r-form-grid">
    ${field("Nama item *", input("item", opts.values, 'placeholder="Nama item / barang"'), e.item, true)}
    ${field("Kategori *", input("kategori", opts.values, 'placeholder="mis. ATK, Alat, Konsumsi"'), e.kategori)}
    ${field("Vendor", input("vendor", opts.values), e.vendor)}
    ${field("Tanggal order", `<input type="date" name="date" value="${esc(opts.values.date)}" class="input input-sm input-bordered" />`, e.date)}
    ${field("Qty", `<input type="number" name="qty" value="${esc(opts.values.qty)}" min="1" step="1" class="input input-sm input-bordered" />`, e.qty)}
    ${field("Satuan", input("satuan", opts.values, 'placeholder="Pcs / Kg / Box"'), e.satuan)}
    ${field("Harga (Rp)", `<input type="number" name="harga" value="${esc(opts.values.harga)}" min="0" step="1" class="input input-sm input-bordered" />`, e.harga)}
    ${field("Total (Rp)", `<input type="number" name="total" value="${esc(opts.values.total)}" min="0" step="1" class="input input-sm input-bordered" placeholder="kosong = harga × qty" />`, e.total)}
    ${field("Payment (ref bukti)", input("payment", opts.values), e.payment)}
    ${field("Due date", `<input type="date" name="due_date" value="${esc(opts.values.due_date)}" class="input input-sm input-bordered" />`, e.due_date)}
    ${field(
      "Deskripsi",
      `<textarea name="deskripsi" rows="3" class="textarea textarea-sm textarea-bordered">${esc(opts.values.deskripsi)}</textarea>`,
      e.deskripsi,
      true,
    )}
    ${field(
      "Remarks",
      `<textarea name="remarks" rows="2" class="textarea textarea-sm textarea-bordered">${esc(opts.values.remarks)}</textarea>`,
      e.remarks,
      true,
    )}
    <label class="r-field r-span2 r-check">
      <input type="checkbox" name="done" class="toggle toggle-success toggle-sm" ${done} />
      <span>Selesai (done)</span>
    </label>
  </div>
  <div class="r-modal-actions">
    <button type="button" class="btn btn-sm" onclick="document.getElementById('item-modal').close()">Batal</button>
    <button type="submit" class="btn btn-primary btn-sm">Simpan</button>
  </div>
</form>`;
}

/** Respons sukses mutasi: swap #list-region out-of-band + tutup modal. */
export function oobListRegion(opts: ListRegionOpts): string {
  return `<div id="list-region" hx-swap-oob="true">
${listRegionInner(opts)}
</div>`;
}
