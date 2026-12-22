import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import {defineConfig} from 'vite';

// The public address used in link previews, the canonical tag, robots.txt and the sitemap.
// Set LINX_PUBLIC_SITE_URL at build time when LINX moves to its own domain.
const SITE_URL = (process.env.LINX_PUBLIC_SITE_URL || 'https://linx-api-production.up.railway.app').replace(
  /\/+$/,
  ''
);

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'linx-site-url-and-seo-files',
        transformIndexHtml: {
          order: 'pre',
          handler: (html: string) => html.replaceAll('%LINX_SITE_URL%', SITE_URL),
        },
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'robots.txt',
            source: `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
          });
          const pages = ['/', '/hosts', '/cleaners', '/pricing', '/legal/terms.html', '/legal/privacy.html', '/legal/sms.html'];
          this.emitFile({
            type: 'asset',
            fileName: 'sitemap.xml',
            source:
              '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
              pages.map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`).join('\n') +
              '\n</urlset>\n',
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      // Writes .br and .gz copies of the built JS and CSS next to the originals, so the
      // server can send the small version (see server/staticAssets.ts).
      {
        name: 'linx-precompress-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const assetsDir = path.resolve(__dirname, 'dist/assets');
          if (!fs.existsSync(assetsDir)) {
            return;
          }
          for (const name of fs.readdirSync(assetsDir)) {
            if (!/\.(js|css|svg|json)$/.test(name)) {
              continue;
            }
            const file = path.join(assetsDir, name);
            const data = fs.readFileSync(file);
            if (data.length < 1024) {
              continue;
            }
            fs.writeFileSync(
              `${file}.br`,
              zlib.brotliCompressSync(data, {
                params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length },
              })
            );
            fs.writeFileSync(`${file}.gz`, zlib.gzipSync(data, { level: 9 }));
          }
        },
      },
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/firebase/') || id.includes('node_modules/@firebase/')) return 'vendor-firebase';
            if (id.includes('node_modules/@stripe/')) return 'vendor-stripe';
            if (id.includes('node_modules/lucide-react/')) return 'vendor-icons';
            if (id.includes('node_modules/react-dom/') || id.includes('node_modules/react/')) return 'vendor-react';
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
