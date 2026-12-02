/**
 * Escape minimal untuk interpolasi string ke HTML.
 * Jangan pernah pakai ini untuk atribut URL — selalu hardcode / whitelist.
 */
export function esc(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
