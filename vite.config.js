import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
  plugins: [{
    name: 'absolute-og-image',
    transformIndexHtml() {
      // Vercel exposes the exact deployment host at build time. Never invent one.
      const host = process.env.VERCEL_URL;
      if (!host || !/^[a-z0-9.-]+$/i.test(host)) return [];
      return [{ tag: 'meta', attrs: { property: 'og:image', content: `https://${host}/icons/og-image-v1.png` }, injectTo: 'head' }];
    }
  }]
});
