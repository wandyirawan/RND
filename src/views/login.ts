import { esc } from "./esc.ts";

/**
 * Login — satu sumber form (`loginForm`) dipakai halaman penuh (`loginPage`)
 * & modal HTMX (`loginModal`). Nggak ada register: user dibuat via
 * `bun run seed`.
 */

/** Alert error daisyUI — dipakai di slot `#login-error` (inline & swap HTMX). */
export function loginError(message: string): string {
  return `<div class="alert alert-error"><span>${esc(message)}</span></div>`;
}

/**
 * Card form login. Mode modal menambah atribut HTMX: submit via AJAX,
 * error di-swap ke slot `#login-error` (sukses → handler kirim HX-Redirect).
 * Tanpa HTMX (no-JS) tetap fallback POST normal ke /auth/login.
 */
export function loginForm(opts: { error?: string; modal?: boolean } = {}): string {
  const hx = opts.modal
    ? ` hx-post="/auth/login" hx-target="#login-error" hx-swap="innerHTML"`
    : "";
  const errorSlot = opts.modal
    ? `<div id="login-error" class="r-login-error">${opts.error ? loginError(opts.error) : ""}</div>`
    : opts.error
      ? loginError(opts.error)
      : "";

  return `<form method="post" action="/auth/login"${hx} class="card bg-base-100 r-login-card shadow-xl">
      <div class="card-body">
        <div class="r-brand">
          <span class="r-logo">R</span>
          <div>
            <div class="r-brand-name">RND</div>
            <div class="r-brand-sub">Procurement &amp; To-Do OS</div>
          </div>
        </div>
        ${errorSlot}
        <label class="r-field">
          <span>Email</span>
          <input type="email" name="email" class="input" required autofocus autocomplete="username" />
        </label>
        <label class="r-field">
          <span>Password</span>
          <input type="password" name="password" class="input" required autocomplete="current-password" />
        </label>
        <button type="submit" class="btn btn-primary">Login</button>
        <p class="r-login-foot">Akun dibuat via <code>bun run seed</code> — nggak ada register.</p>
      </div>
    </form>`;
}

/**
 * Modal login HTMX — fragment `<dialog class="modal">` (daisyUI, centered)
 * untuk di-swap ke `#modal-root`. State `open` sudah disertakan supaya tampil
 * begitu di-swap; tombol Tutup & backdrop cukup `close()` (tanpa framework).
 */
export function loginModal(opts: { error?: string } = {}): string {
  return `<dialog open class="modal">
  <div class="modal-box">
    ${loginForm({ error: opts.error, modal: true })}
    <div class="modal-action">
      <button type="button" class="btn btn-sm" onclick="this.closest('dialog').close()">Tutup</button>
    </div>
  </div>
  <form method="dialog" class="modal-backdrop"><button aria-label="Tutup">close</button></form>
</dialog>`;
}

/**
 * Halaman login — card centered, mirror shell layout (daisyUI + app.css
 * vendored, tanpa CDN).
 */
export function loginPage(opts: { error?: string }): string {
  return `<!doctype html>
<html lang="id" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Login · RND</title>
  <link rel="stylesheet" href="/css/daisyui.css" />
  <link rel="stylesheet" href="/css/app.css" />
</head>
<body>
  <div class="r-login">
    ${loginForm({ error: opts.error })}
  </div>
</body>
</html>`;
}
