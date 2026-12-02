import { esc } from "./esc.ts";
import { rupiah } from "../format.ts";

/**
 * View Rekap Vendor & Bayar (#5) — agregat per vendor, tabel daisyUI.
 * Semua interpolasi user-data lewat esc(); URL link dibangun dari param internal.
 */

export type VendorRekap = {
  vendor: string;
  items: number; // jumlah item
  belum: number; // belum selesai (done = 0)
  nilai: number; // SUM(total), rupiah integer
};

/** Baris tabel satu vendor — link filter ke /items?q=<vendor>. */
function vendorRow(v: VendorRekap): string {
  const label = v.vendor || "(tanpa vendor)";
  const href = `/items?q=${encodeURIComponent(v.vendor)}`;
  return `<tr>
  <td><span class="r-truncate" title="${esc(label)}">${esc(label)}</span></td>
  <td class="r-num">${v.items}</td>
  <td class="r-num">${v.belum > 0 ? `<span class="badge badge-warning badge-sm">${v.belum}</span>` : `<span class="badge badge-ghost badge-sm">0</span>`}</td>
  <td class="r-nowrap r-num">${rupiah(v.nilai)}</td>
  <td class="r-nowrap"><a class="link link-primary link-sm" href="${href}">Lihat item →</a></td>
</tr>`;
}

/** Halaman rekap vendor: card header + tabel, urut total nilai desc. */
export function vendorPage(rows: VendorRekap[]): string {
  const body = rows.length
    ? rows.map(vendorRow).join("\n")
    : `<tr><td colspan="5"><div class="alert alert-info my-2"><span>Belum ada data vendor.</span></div></td></tr>`;

  const totalNilai = rows.reduce((acc, v) => acc + v.nilai, 0);
  const totalItems = rows.reduce((acc, v) => acc + v.items, 0);

  return `<div class="r-row r-page-head">
  <p class="r-grow opacity-70">Agregat per vendor — jumlah item, belum selesai, total bayar. Urut nilai terbesar.</p>
</div>
<div class="card bg-base-100 r-shadow">
  <div class="card-body p-0">
    <div class="r-table-wrap">
      <table class="table table-sm">
        <thead>
          <tr>
            <th>Vendor</th><th>Item</th><th>Belum Selesai</th><th>Total Bayar</th><th></th>
          </tr>
          <tr class="r-sub-head">
            <td>Total ${rows.length} vendor</td><td class="r-num">${totalItems}</td><td></td>
            <td class="r-nowrap r-num">${rupiah(totalNilai)}</td><td></td>
          </tr>
        </thead>
        <tbody>
${body}
        </tbody>
      </table>
    </div>
  </div>
</div>`;
}
