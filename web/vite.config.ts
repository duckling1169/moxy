import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: {
    alias: {
      ...(mode === 'sandbox'
        ? {
            '@/lib/api': fileURLToPath(new URL('./src/preview/api.ts', import.meta.url)),
            '@/hooks/use-live-state': fileURLToPath(new URL('./src/preview/live.ts', import.meta.url)),
          }
        : {}),
      '@contracts': fileURLToPath(new URL('../src/contracts', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  base: mode === 'sandbox' ? '/preview/' : '/',
  publicDir: mode === 'sandbox' ? false : 'public',
  build: { outDir: mode === 'sandbox' ? 'preview-dist' : 'dist', emptyOutDir: mode === 'sandbox', target: 'es2022' },
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === 'sandbox'
      ? [
          {
            name: 'sandbox-document',
            transformIndexHtml: (html: string) =>
              html
                .replace(/\s*<link rel="manifest"[^>]*>/, '')
                .replace(
                  '<title>Moxy</title>',
                  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'" /><title>Moxy Preview</title>`,
                ),
          },
        ]
      : []),
  ],
}))
