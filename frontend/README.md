# Quizer interface

Use Node 22.12+ and run these commands at the repository root.

```sh
npm run dev
```

This builds the interface and serves `dist/` on port 4173. Restart after source changes. The first build installs the pinned frontend dependencies. Run `npm ci --prefix frontend --ignore-scripts` after changing the frontend lockfile.

## What the build serves

- `scripts/build.mjs` prepares the static pages and includes the shared styles and local DM Sans fonts. The relative paths support both the site root and a Pages subdirectory.
- `vite.config.mjs` builds the shared navigation, all 15 routed page views and the separate AI Studio entry with TypeScript and React. Edit their components in `frontend/src/`. The 19 HTML paths also include two redirect pages and the 404 page. Test the built application so that you exercise the React entries.
- `@app/` imports resolve to existing browser modules. The application owns a single session, request cache, router and MathJax instance. For pages with a matching `@controller/` import, Vite bundles the JS controller with the view. Controllers retain authorization, data loading, saving, workflow calls and interaction handlers. Some rows in bank, admin and report lists, Studio job details, dialogs, handwriting and math processing still use specialized DOM code.
- `src/controls.tsx` provides headings, labeled inputs, selects, status badges and statistics. The primary tabs in `src/shared.tsx` support arrow keys, Home and End. Management lists load on explicit user action. A problem linked to a quiz keeps the saved revision and slot reference locally if the draft write fails. Saving again checks the current slot and retries the outstanding update.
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
python3 tests/qa/additional-routes.py
python3 tests/qa/auth-persistence.py
python3 tests/qa/unified-studio.py
SAMPLES=1 python3 tests/qa/quiz-speed.py
```

The staging bundle test runs in a disposable directory and leaves the release build intact. Browser checks require Python Playwright and Chromium. Set `CHROMIUM_EXECUTABLE` if using a system browser. The browser checks use fixture accounts and simulated API responses. Live authentication, uploads, PDF generation and real-device Safari still require release verification.

With Java and Firebase emulators installed, `npm run test:connected` uses demo identities and the local callable handler. Set `QUIZER_TEST_XELATEX=1` for the same command to compile the submitted fixture with XeLaTeX and verify question text and an embedded image with Poppler. The browser download check uses a simulated remote compiler. Run `node tests/qa/compiled-quiz.mjs` separately for the 35-question regression with Azerbaijani text, a table and PNG.
