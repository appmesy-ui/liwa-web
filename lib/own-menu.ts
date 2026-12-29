/** Pantallas con el diseño nuevo: llevan su propio menú (TopNav) y ocupan todo el ancho. */
const PAGES = ["/dashboard", "/dashboard/live", "/dashboard/availability", "/dashboard/performance", "/dashboard/quality", "/dashboard/reporting", "/settings"];
export const hasOwnMenu = (pathname: string) => PAGES.includes(pathname) || ["/dashboard/line/", "/pending"].some((p) => pathname.startsWith(p));
