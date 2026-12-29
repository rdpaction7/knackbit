import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { injectRouteSeoIntoHtml } from './src/lib/seoHtml.ts';
import { PUBLIC_INDEXABLE_PAGES } from './src/lib/seoMeta.ts';
import { getPathnameForPage } from './src/lib/appRoutes.ts';

const ROOT_DIR = import.meta.dirname;

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds, and pre-renders static SEO route HTML shells
      // for Vercel static hosting.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }

          const baseIndexPath = path.join(distDir, 'index.html');
          if (fs.existsSync(baseIndexPath)) {
            const baseHtml = fs.readFileSync(baseIndexPath, 'utf-8');
            fs.writeFileSync(
              baseIndexPath,
              injectRouteSeoIntoHtml(baseHtml, '/', '/'),
              'utf-8'
            );

            for (const page of PUBLIC_INDEXABLE_PAGES) {
              if (page === 'landing') continue;
              const routePath = getPathnameForPage(page);
              const slug = routePath.replace(/^\/+/, '');
              if (!slug) continue;
              const outPath = path.join(distDir, `${slug}.html`);
              fs.writeFileSync(
                outPath,
                injectRouteSeoIntoHtml(baseHtml, routePath, routePath),
                'utf-8'
              );
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)/,
                priority: 30,
              },
              {
                name: 'vendor-firebase-auth',
                test: /node_modules[\\/](@firebase[\\/]auth|firebase[\\/]auth)/,
                priority: 27,
              },
              {
                name: 'vendor-firebase-firestore',
                test: /node_modules[\\/](@firebase[\\/]firestore|firebase[\\/]firestore)/,
                priority: 26,
              },
              {
                name: 'vendor-firebase-core',
                test: /node_modules[\\/](firebase|@firebase)/,
                priority: 25,
              },
              {
                name: 'vendor-motion',
                test: /node_modules[\\/](motion|framer-motion)/,
                priority: 20,
              },
              {
                name: 'vendor-capacitor',
                test: /node_modules[\\/](@capacitor|@capgo)/,
                priority: 15,
              },
              {
                name: 'vendor-winkfold',
                test: /node_modules[\\/]@winkfold[\\/]avatars/,
                priority: 18,
              },
              {
                name: 'data-embedded-courses',
                test: /src[\\/]lib[\\/]embeddedCourses\.ts$/,
                priority: 12,
              },
            ],
          },
        },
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
