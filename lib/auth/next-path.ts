// Destino tras iniciar sesión o confirmar el email. Solo rutas internas:
// "//sitio" o "/\sitio" llevarían a otra web.
const KEY = "liwa_next";

export function safeNext(value: string | null | undefined, fallback = "/dashboard") {
  return value && /^\/(?![/\\])/.test(value) ? value : fallback;
}

export function rememberNext(path: string) {
  try { localStorage.setItem(KEY, path); } catch {}
}

/** Lee el destino guardado una sola vez. */
export function takeNext(fallback = "/dashboard") {
  try {
    const value = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    return safeNext(value, fallback);
  } catch {
    return fallback;
  }
}
