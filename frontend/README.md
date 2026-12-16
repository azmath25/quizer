# Quizer interface

Use Node 22.12+ and run these commands at the repository root.

```sh
npm run dev
```

This builds the interface and serves `dist/` on port 4173. Restart after source changes. The first build installs the pinned frontend dependencies. Run `npm ci --prefix frontend --ignore-scripts` after changing the frontend lockfile.

## What the build serves

- `scripts/build.mjs` prepares the static pages and includes the shared styles and local DM Sans fonts. The relative paths support both the site root and a Pages subdirectory.
- `vite.config.mjs` builds the shared navigation and five React pages into the existing router paths. Edit the TSX sources here for Home, Quizzes, Sign in, Teaching and My activity. The unbundled JS files at those paths are retained for source compatibility.
- `@app/` imports resolve to existing browser modules. The application owns a single session, request cache, router and MathJax instance. The quiz player, editor, results, problem bank, profile, admin, AI Studio and assistant retain their existing controllers.
- `src/system.css` styles the shared layout and controls. Existing page styles still supply specialized layouts. Use `src/shared.tsx` for cards, paginated lists, tabs and loading states. Use router cleanup when mounting new React pages.

## Local verification

```sh
npm run prepare:backend
npm run verify:static
npm test
npm run build
python3 tests/qa/interface.py
python3 tests/qa/navigation-assistant.py
```

Run the default build after the test suite because its staging test replaces the distribution config. Browser checks require Python Playwright and Chromium. Set `CHROMIUM_EXECUTABLE` if using a system browser. Both checks use fixture accounts and simulated API responses. Live authentication, uploads, PDF generation and real-device Safari still require release verification.
