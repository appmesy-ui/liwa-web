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
    ];
  },
};

export default nextConfig;
