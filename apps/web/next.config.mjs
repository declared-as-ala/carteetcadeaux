const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Socket.IO appelle /api/socket.io/ (avec « / » final) : ne pas le rediriger, il doit atteindre l'API tel quel.
  skipTrailingSlashRedirect: true,
  // L'interface et l'API partagent la meme origine (cookies SameSite, pas de CORS).
  async rewrites() {
    return [
      { source: '/api/socket.io/:path*', destination: `${API_URL}/socket.io/:path*` }, // Socket.IO : conserve le « / » final
      { source: '/api/:path*', destination: `${API_URL}/:path*` },
    ];
  },
  async headers() {
    // Espaces prives : jamais indexes par les moteurs de recherche.
    const noindex = ['/admin/:p*', '/pro/:p*', '/mes-cartes/:p*', '/mes-cartes', '/compte', '/messages', '/connexion', '/reinitialiser', '/mot-de-passe-oublie', '/verifier-email', '/desinscription']
      .map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }));
    return [
      ...noindex,
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // La camera est necessaire au scanner (cette origine uniquement) ; rien d'autre.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default nextConfig;
