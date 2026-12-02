import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { getDb } from "./db.ts";
import { dashboard } from "./routes/dashboard.ts";
import { items } from "./routes/items.ts";
import { vendors } from "./routes/vendors.ts";
import { schedule } from "./routes/schedule.ts";
import { exportCsv } from "./routes/export.ts";
import { auth } from "./routes/auth.ts";
import { errorPage } from "./views/layout.ts";

// Named export (bukan default) supaya Bun nggak auto-serve entri ini
// — server jelas dijalankan di blok import.meta.main di bawah.
export const app = new Hono();

// Aset vendored (htmx, css) — tanpa CDN di runtime.
app.use("/*", serveStatic({ root: "./public" }));

app.route("/", dashboard);
app.route("/items", items);
app.route("/vendors", vendors);
app.route("/schedule", schedule);
app.route("/", exportCsv);
app.route("/auth", auth);

// Alias biar link "Login" di layout (→ /login) tetap nyambung ke halaman auth.
app.get("/login", (c) => c.redirect("/auth/login"));

app.get("/healthz", (c) => c.json({ status: "ok" }));

// Warm-up DB (schema idempotent) saat boot, bukan di request pertama.
app.use(async (_c, next) => {
  getDb();
  await next();
});

/** API-ish path → JSON {"detail": ...}; path HTML → halaman error kecil. */
function isApiPath(path: string): boolean {
  return path.startsWith("/api/") || path === "/healthz" || path.startsWith("/api");
}

app.onError((err, c) => {
  const detail = err instanceof Error ? err.message : String(err);
  if (isApiPath(c.req.path)) {
    return c.json({ detail }, 500);
  }
  return c.html(errorPage(500, detail), 500);
});

app.notFound((c) => {
  if (isApiPath(c.req.path)) {
    return c.json({ detail: "Not found" }, 404);
  }
  return c.html(errorPage(404, "Halaman tidak ditemukan."), 404);
});

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4025);
  const server = Bun.serve({ port, fetch: app.fetch });
  console.log(`🧪 RND jalan di http://localhost:${server.port}`);
}
