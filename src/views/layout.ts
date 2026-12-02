import { esc } from "./esc.ts";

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
};

/** Shell HTML server-rendered: sidebar + topbar + daisyUI + HTMX (vendored, tanpa CDN). */
export function layout(opts: LayoutOpts): string {
  const items = MENU.map(
    (m) => `<li><a href="${m.href}"${m.label === opts.active ? ' class="menu-active"' : ""}><span>${m.icon}</span>${esc(m.label)}</a></li>`,
  ).join("\n");

  const userBox = opts.user
    ? `<div class="r-user"><span class="badge badge-primary">${esc(opts.user)}</span></div>`
    : `<div class="r-user"><a href="/login" class="btn btn-primary btn-sm">Login</a></div>`;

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
      <div class="r-sidebar-foot">R&amp;D · v0.1</div>
    </aside>
    <div class="r-main">
      <header class="navbar bg-base-200">
        <div class="navbar-start"><span class="r-title">${esc(opts.title)}</span></div>
        <div class="navbar-end">${userBox}</div>
      </header>
      <main class="r-content">
${opts.content}
      </main>
    </div>
  </div>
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
