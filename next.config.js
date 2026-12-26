/** @type {import('next').NextConfig} */
const withPWA = require('next-pwa')({
  dest: 'public',
  // Install icons and the og image are fetched by the OS / link previews, not
  // by the page, so they don't need to be precached by the service worker.
  publicExcludes: ['!noprecache/**/*', '!brand/icon-*.png', '!brand/og.jpg'],
  disable: process.env.NODE_ENV === 'development',
  // next-pwa registers from the Pages Router bundle, which App Router pages
  // never load: src/app/RegisterServiceWorker.tsx does it instead.
  register: false,
  skipWaiting: true,
  // Precache "/" together with the scripts of the same build, so the app opens
  // without internet (and at once on a bad connection). After a deploy, the
  // first open still shows the previous build; the next one shows the new one.
  dynamicStartUrl: false,
  // Shared links add these; they must still match the precached "/".
  ignoreURLParametersMatching: [/^utm_/, /^fbclid$/],
  // Next doesn't serve this file: its 404 made the whole install fail.
  buildExcludes: [/app-build-manifest\.json$/],
  fallbacks: {
    document: '/offline.html'
  },
  runtimeCaching: [
    // dolarapi.com is deliberately not cached here: the service worker would
    // hand the app an old rate as if it had just been fetched. The app keeps
    // its own dated copy in localStorage for offline use.
    {
      urlPattern: /^https:\/\/.*\.(png|jpg|jpeg|svg|gif|webp)$/i,
      handler: 'CacheFirst',
      options: {
        cacheName: 'images',
        expiration: {
          maxEntries: 50,
          maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
        }
      }
    }
  ]
});

// Exchange houses embedded in "Ver cotizaciones" (www and bare domain).
const EXCHANGE_HOUSE_FRAMES = [
  'https://cambioschaco.com.py',
  'https://www.cambioschaco.com.py',
  'https://maxicambios.com.py',
  'https://www.maxicambios.com.py',
];

const isDev = process.env.NODE_ENV === 'development';

// script-src needs 'unsafe-inline': the App Router injects inline bootstrap
// scripts, and the nonce-based alternative forces every page to render
// dynamically. 'unsafe-eval' is only needed by the dev server (React Refresh).
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://dolarapi.com",
  `frame-src ${EXCHANGE_HOUSE_FRAMES.join(' ')}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

const nextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: __dirname,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

module.exports = withPWA(nextConfig);
