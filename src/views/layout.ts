import { esc } from "./esc.ts";
import { modalButton } from "./items.ts";
import type { ItemStats } from "../stats.ts";
import type { Role } from "../auth.ts";

export type MenuItem = { href: string; label: string; icon: string; active?: boolean };

const MENU: MenuItem[] = [
  { href: "/", label: "Dashboard", icon: "📊" },
  { href: "/items", label: "Daftar Item & Procurement", icon: "📦" },
  { href: "/vendors", label: "Rekap Vendor & Bayar", icon: "🧾" },
  { href: "/schedule", label: "Jadwal & Jatuh Tempo", icon: "🗓️" },
];

export type LayoutOpts = {
  title: string;
  active: string;
  content: string;
  user?: string;
  /** Role user login (untuk chip topbar) — null/undefined = anonymous. */
  role?: Role | null;
  /** Statistik item → badge menu + quick filter status di sidebar. */
  stats?: ItemStats;
  /** editor+ → tampilkan tombol "+ Item Baru" di sidebar. `false` eksplisit
   * (anonymous/viewer) → banner Mode Viewer tampil di atas konten. */
  canEdit?: boolean;
};

/** Link quick-filter status (sidebar) — label + count. */
function quickFilter(href: string, label: string, count: number): string {
  return `<li><a href="${href}">
    <span>${label}</span><span class="badge badge-sm badge-ghost">${count}</span></a></li>`;
}

/** Shell HTML server-rendered: sidebar + topbar + daisyUI + HTMX (vendored, tanpa CDN). */
export function layout(opts: LayoutOpts): string {
  const s = opts.stats;
  const badge = (key: keyof ItemStats) =>
    s ? `<span class="badge badge-sm badge-ghost">${s[key]}</span>` : "";

  const items = MENU.map((m) => {
    let count = "";
    if (s) {
      if (m.href === "/items") count = badge("total");
      else if (m.href === "/vendors") count = badge("vendors");
      else if (m.href === "/schedule") count = badge("terlambat");
    }
    return `<li><a href="${m.href}"${m.label === opts.active ? ' class="menu-active"' : ""}><span>${m.icon}</span>${esc(m.label)}${count}</a></li>`;
  }).join("\n");

  const quickFilters = s
    ? `<div class="r-quick-title">Status</div>
      <ul class="menu menu-sm bg-base-100 rounded-box">
${quickFilter("/items", "Semua", s.total)}
${quickFilter("/items?status=belum", "Belum Selesai", s.belum)}
${quickFilter("/items?status=selesai", "Selesai", s.selesai)}
${quickFilter("/items?status=due", "Jatuh Tempo", s.terlambat)}
      </ul>`
    : "";

  const newButton = opts.canEdit
    ? `<div class="r-newbtn">${modalButton({
        url: "/items/new",
        label: "+ Item Baru",
        classes: "btn btn-primary btn-sm w-full",
      })}</div>`
    : "";

  const userBox = opts.user
    ? `<div class="r-user">
        <button type="button" id="btn-share" class="btn btn-ghost btn-sm"
          title="Salin URL dashboard (root) — link share publik, read-only">🔗 Salin link share</button>
        <span class="r-chip" title="${esc(opts.user)}">
          <span class="badge badge-primary badge-sm">${esc(opts.role ?? "viewer")}</span>
          <span class="r-chip-email">${esc(opts.user)}</span>
        </span>
        <form method="post" action="/auth/logout" class="r-logout">
          <button type="submit" class="btn btn-sm">Logout</button>
        </form>
      </div>`
    : `<div class="r-user"><a href="/login" hx-get="/auth/login/modal" hx-target="#modal-root" class="btn btn-primary btn-sm">Login</a></div>`;

  /** Banner kuning Mode Viewer — anonymous / role viewer (canEdit === false). */
  const viewerBanner = opts.canEdit === false
    ? `<div class="alert alert-warning r-viewer-banner" role="alert">
  <span>👁 Anda sedang mengakses dashboard dalam Mode Viewer (Baca Saja). Data hanya dapat diubah oleh tim yang berwenang.</span>
  <a href="/auth/login" hx-get="/auth/login/modal" hx-target="#modal-root" class="btn btn-sm">Login sebagai Editor / Admin</a>
</div>`
    : "";

  return `<!doctype html>
<html lang="id" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(opts.title)} · RND</title>
  <link rel="stylesheet" href="/css/daisyui.css" />
  <link rel="stylesheet" href="/css/app.css" />
  <script src="/htmx.min.js" defer></script>
</head>
<body>
  <div class="r-app">
    <aside class="r-sidebar">
      <div class="r-brand">
        <span class="r-logo">R</span>
        <div>
          <div class="r-brand-name">RND</div>
          <div class="r-brand-sub">Procurement &amp; To-Do OS</div>
        </div>
      </div>
      <ul class="menu menu-lg bg-base-100 rounded-box">
${items}
      </ul>
${quickFilters}
${newButton}
      <div class="r-sync">
        <div class="r-sync-title">Sinkronisasi Data</div>
        <div class="r-row r-sync-row">
          <span class="badge badge-success badge-sm">Stag &amp; Aktif</span>
          <a href="https://github.com/wandyirawan/RND/blob/main/docs/IMPORT.md" target="_blank" rel="noopener">docs/IMPORT.md</a>
        </div>
      </div>
      <div class="r-viewer-note">Mode Viewer terbuka untuk umum; perubahan data terkunci hingga user resmi login.</div>
      <div class="r-sidebar-foot">R&amp;D · v0.1</div>
    </aside>
    <div class="r-main">
      <header class="navbar bg-base-200">
        <div class="navbar-start"><span class="r-title">${esc(opts.title)}</span></div>
        <div class="navbar-end">${userBox}</div>
      </header>
      <main class="r-content">
${viewerBanner}
${opts.content}
      </main>
    </div>
  </div>
  <div id="modal-root"></div>
  <dialog id="item-modal" class="modal">
    <div class="modal-box"><div id="item-modal-body"></div></div>
    <form method="dialog" class="modal-backdrop"><button aria-label="Tutup">close</button></form>
  </dialog>
  <script>
    // Sukses mutasi (HTMX HX-Trigger) → tutup modal.
    document.body.addEventListener("rnd:modal-close", function () {
      var d = document.getElementById("item-modal");
      if (d && d.open) d.close();
    });
    // Buka modal item: htmx:afterSwap ke-trigger di elemen yang di-swap
    // (#item-modal-body) dan bubble ke body — hx-on di tombol TAK PERNAH
    // kena karena tombol bukan leluhur target swap.
    document.body.addEventListener("htmx:afterSwap", function (evt) {
      var t = evt.detail && evt.detail.target;
      if (!t || t.id !== "item-modal-body") return;
      var d = document.getElementById("item-modal");
      // Sumber kebenaran = isi swap: ada form → buka modal (form baru/edit);
      // kosong (respons mutasi sukses, isinya cuma oob list) → tutup modal.
      if (t.querySelector("form")) {
        if (d && !d.open) d.showModal();
      } else if (d && d.open) {
        d.close();
      }
    });
    // Salin link share (root URL = read-only publik) → feedback di label tombol.
    var shareBtn = document.getElementById("btn-share");
    if (shareBtn) {
      shareBtn.addEventListener("click", function () {
        navigator.clipboard.writeText(window.location.origin).then(function () {
          shareBtn.textContent = "✓ Link tersalin!";
          setTimeout(function () {
            shareBtn.textContent = "🔗 Salin link share";
          }, 1500);
        });
      });
    }
  </script>
</body>
</html>`;
}

/** Halaman error kecil (non-API). */
export function errorPage(status: number, detail: string): string {
  return layout({
    title: `Error ${status}`,
    active: "",
    content: `<div class="card bg-base-100 r-card-narrow">
  <div class="card-body">
    <h1 class="card-title text-error">Oops — ${status}</h1>
    <p>${esc(detail)}</p>
    <div class="card-actions"><a href="/" class="btn btn-sm">Kembali ke Dashboard</a></div>
  </div>
</div>`,
  });
}
