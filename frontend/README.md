# Quizer interface

Use Node 22.12+ and run these commands at the repository root.

```sh
npm run dev
```

This builds the interface and serves `dist/` on port 4173. Restart after source changes. The first build installs the pinned frontend dependencies. Run `npm ci --prefix frontend --ignore-scripts` after changing the frontend lockfile.

## What the build serves

- `scripts/build.mjs` prepares the static pages and includes the shared styles and local DM Sans fonts. The relative paths support both the site root and a Pages subdirectory.
- `vite.config.mjs` builds the shared navigation and eight React entries into the existing router paths. Edit the TSX sources here for Home, Quizzes, Sign in, Teaching My activity, Quiz, Quiz editor and AI Studio. Use the built application for browser testing. Raw source paths alone do not mount the React views.
- `@app/` imports resolve to existing browser modules. The application owns a single session, request cache, router and MathJax instance. For Quiz, Quiz editor and AI Studio, Vite bundles each TSX entry with its matching JS controller. The controller still owns data loading, authorization, saving, and workflow calls. The React views own form, question, preview, navigation, composer, message, thread and document list markup. Static Studio regions, job details, review tools, dialogs, handwriting and math processing retain specialized DOM code.
- `src/workspace.tsx` commits before binding MathJax and input controls. Release child roots before replacing a preview. Quiz item changes remount answer fields by version and keep navigator keys stable. Studio keeps the previous message elements while appending the local send preview.
- `src/system.css` styles the shared layout and controls. Existing page styles still supply specialized layouts. Use `src/shared.tsx` for cards, paginated lists, tabs and loading states. Use router cleanup when mounting new React pages.

## Local verification

```sh
npm run prepare:backend
npm run verify:static
npm test
npm run build
python3 tests/qa/interface.py
python3 tests/qa/navigation-assistant.py
python3 tests/qa/react-workspaces.py
python3 tests/qa/unified-studio.py
SAMPLES=1 python3 tests/qa/quiz-speed.py
```

Run the default build after the test suite because its staging test replaces the distribution config. Browser checks require Python Playwright and Chromium. Set `CHROMIUM_EXECUTABLE` if using a system browser. The browser checks use fixture accounts and simulated API responses. Live authentication, uploads, PDF generation and real-device Safari still require release verification.
