import { esc } from "./esc.ts";

/**
 * Halaman login — card centered, mirror shell layout (daisyUI + app.css
 * vendored, tanpa CDN). Nggak ada register: user dibuat via `bun run seed`.
 */
export function loginPage(opts: { error?: string }): string {
  const error = opts.error
    ? `<div class="alert alert-error"><span>${esc(opts.error)}</span></div>`
    : "";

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
    <form method="post" action="/auth/login" class="card bg-base-100 r-login-card shadow-xl">
      <div class="card-body">
        <div class="r-brand">
          <span class="r-logo">R</span>
          <div>
            <div class="r-brand-name">RND</div>
            <div class="r-brand-sub">Procurement &amp; To-Do OS</div>
          </div>
        </div>
        ${error}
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
    </form>
  </div>
</body>
</html>`;
}
