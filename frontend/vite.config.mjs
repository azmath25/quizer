import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Keep the router, session, cache, guard and callable clients as singletons.
// The six entry points share React and use the same relative paths as the SPA.
const entries = [
  'components/shell',
  'pages/home',
  'pages/catalog',
  'pages/login',
  'pages/teaching',
  'pages/activity',
]
export default defineConfig({
  base: './',
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  build: {
    outDir: '../dist',
    emptyOutDir: false,
    target: 'es2022',
    cssCodeSplit: false,
    rollupOptions: {
      input: Object.fromEntries(entries.map((name) => [name, resolve('src/' + name.split('/')[1] + '.tsx')])),
      preserveEntrySignatures: 'strict',
      external: (id) => id.startsWith('@app/'),
      output: {
        paths: (id) => id.replace(/^@app\//, '../'),
        entryFileNames: 'js/[name].js',
        chunkFileNames: 'js/interface/[name]-[hash].js',
        assetFileNames: (asset) =>
          asset.names.some((n) => n.endsWith('.css'))
            ? 'assets/css/system.css'
            : 'assets/fonts/[name]-[hash][extname]',
      },
    },
  },
})
