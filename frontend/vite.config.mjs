import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Keep the router, session, cache, guard and callable clients as singletons.
// The entry points share React and use the same relative paths as the SPA.
const entries = [
  'components/shell',
  'pages/home',
  'pages/catalog',
  'pages/login',
  'pages/teaching',
  'pages/activity',
  'pages/quiz',
  'pages/quiz-editor',
  'pages/ai-studio',
  'pages/access',
  'pages/guide',
  'pages/profile',
  'pages/problem-edit',
  'pages/problems',
  'pages/quiz-manage',
  'pages/admin',
  'pages/results',
]
export default defineConfig({
  base: './',
  // Bundle the controllers with their React views. Keep their browser imports
  // relative to js/pages so every route shares the same auth and cache modules.
  plugins: [
    {
      name: 'quizer-pages',
      enforce: 'pre',
      resolveId(id, importer) {
        if (id.startsWith('@controller/')) return resolve('../js/pages/' + id.slice(12) + '.js')
        if (importer?.startsWith(resolve('../js/pages') + '/') && id.startsWith('.'))
          return { id, external: true }
      },
    },
  ],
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
