import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const web = (p: string) => fileURLToPath(new URL(`../../../../web/${p}`, import.meta.url))

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: { '@contracts': web('../src/contracts'), '@': web('src') } },
  server: { port: 18811, fs: { strict: false } },
  plugins: [react(), tailwindcss()],
})
