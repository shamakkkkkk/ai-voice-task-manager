import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV === 'development';

// Live conversations open a WebRTC call straight from the browser to this host; everything else stays on our own origin.
const GEMINI = 'https://generativelanguage.googleapis.com';

const csp = [
  "default-src 'self'",
  // Pages are static, so there is no per-request nonce to hand out. External scripts are still refused.
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self'",
  `connect-src 'self' ${GEMINI}${dev ? ' ws:' : ''}`,
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  agentRules: false,
  // The language is a part of the address, so there is no single layout that a 404 page could use.
  experimental: { agentUpgrade: false, globalNotFound: true },
  ...(process.env.DOCKER_BUILD && { output: 'standalone' as const }), // a small image; `next start` and Vercel do without
  poweredByHeader: false,
  reactStrictMode: true,
  // Native SQLite bindings must be loaded by Node at runtime, not bundled.
  serverExternalPackages: ['@libsql/client', 'libsql'],

  headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Permissions-Policy', value: 'microphone=(self), camera=(), geolocation=()' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    ];
  },

  // "/" has no page of its own: both languages are prerendered, English is the default, and a cookie remembers those who
  // have switched to Russian. A rewrite keeps that decision on the CDN, so opening the app never has to start a function.
  rewrites() {
    return Promise.resolve({
      beforeFiles: [
        { source: '/', has: [{ type: 'cookie', key: 'language', value: 'ru' }], destination: '/ru' },
        { source: '/', destination: '/en' },
      ],
      afterFiles: [],
      fallback: [],
    });
  },
};

export default config;
