/** Pantallas con el diseño nuevo: llevan su propio menú (TopNav) y ocupan todo el ancho. */
const PAGES = ["/dashboard", "/dashboard/live", "/dashboard/availability"];
export const hasOwnMenu = (pathname: string) => PAGES.includes(pathname);
