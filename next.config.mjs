// next.config.mjs
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  async redirects() {
    return [
      {
        source: "/login",
        destination: "/signin",
        permanent: false, // 307 redirect
      },
      // Los tres detalles de línea son ahora una sola pantalla
      {
        source: "/dashboard/:metric(availability|performance|quality)/:line",
        destination: "/dashboard/line/:line",
        permanent: false,
      },
      { source: "/events/pending", destination: "/pending", permanent: false },
      { source: "/events/:id", destination: "/pending/:id", permanent: false },
      { source: "/settings/admin-users", destination: "/settings?tab=users", permanent: false },
      // Los informes son ahora una sola pantalla
      { source: "/dashboard/reporting/turno-paros", destination: "/dashboard/reporting?informe=paros", permanent: false },
      { source: "/dashboard/reporting/:old", destination: "/dashboard/reporting", permanent: false },
    ];
  },
};

export default nextConfig;
