import { describe, expect, test } from "bun:test";
import { app } from "./index.ts";

describe("routes", () => {
  test("GET /healthz -> 200 {status: ok}", async () => {
    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  test("GET / merender layout + sidebar menu", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Dashboard");
    expect(html).toContain("Daftar Item &amp; Procurement");
    expect(html).toContain("Rekap Vendor &amp; Bayar");
    expect(html).toContain("Jadwal &amp; Jatuh Tempo");
  });

  test("asets vendored tersedia tanpa CDN", async () => {
    for (const path of ["/htmx.min.js", "/css/daisyui.css", "/css/app.css"]) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
    }
  });

  test("404 path HTML -> halaman error, bukan JSON", async () => {
    const res = await app.request("/halaman-aneh");
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Error 404");
  });

  test("404 path API -> JSON {detail}", async () => {
    const res = await app.request("/api/halaman-aneh");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ detail: "Not found" });
  });
});
