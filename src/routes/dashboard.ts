import { Hono } from "hono";
import { layout } from "../views/layout.ts";

export const dashboard = new Hono();

// Placeholder — halaman asli menyusul di #4.
dashboard.get("/", (c) =>
  c.html(
    layout({
      title: "Dashboard",
      active: "Dashboard",
      content: `<div class="r-grid">
  <div class="card bg-base-100 r-shadow">
    <div class="card-body">
      <h2 class="card-title">Selamat datang 👋</h2>
      <p>Fondasi RND udah jalan. Halaman procurement, vendor, dan jadwal menyusul di issue #4–#5.</p>
      <div class="card-actions"><span class="badge badge-outline">scaffold #1</span></div>
    </div>
  </div>
  <div class="stats shadow">
    <div class="stat">
      <div class="stat-title">Item Terbuka</div>
      <div class="stat-value">0</div>
      <div class="stat-desc">belum ada data</div>
    </div>
  </div>
</div>`,
    }),
  ),
);
