# Combined Quizer AI release

Branch: release/ai-full-test-20261213. Core and AI editions remain separate. Core uses perf/quizer-latency-20261213 (edb2178), including the latency and browser PDF export changes.

Included: prior latency fixes; owner-authorized browser PDF print export; PDF page/image attachment through existing vision extraction; whole-document review with a single confirmation and per-page durable receipts; responsive layout pass; private admin compiler tool (XeLaTeX/pdfLaTeX and independent TikZ figures). Long extraction jobs remain durable and visible in Documents.

The raw TeX compiler is administrator-only intentionally: the existing Mimo private services are not a hostile-TeX sandbox. Teachers can save quiz PDFs via browser print. Chat uses extracted mathematics, not native full-document multimodal input. Automatic multi-figure reconstruction in the published extraction workflow still needs workflow changes. The Mimo worker manager, administrator, retry and artifact foundations already exist; this release does not replace them.

Deployment requires authenticated Cloud Shell with access to both existing projects. The release script deploys only the changed Firebase functions, checks private compiler IAM, provisions the PDF compiler if absent, and publishes the two editions to the existing Firebase Hosting site. No GitHub Actions minutes or full test workflow required. No claim of live deployment until the CLI reports success.
