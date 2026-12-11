# Security and performance notes

Hebrew Reader is a **local, single-user** app: the server listens on `127.0.0.1` only and
has no accounts. These are the measures that protect your data on your own machine.

## What is protected, and how

| Risk | Measure |
| --- | --- |
| Another website talking to the local server (CSRF, DNS rebinding) | Requests are accepted only when `Host` and `Origin` are loopback; writes must be `application/json` (or an image for OCR) |
| Reading project files through the web server | Only an allowlist of web-app files is served; `.env`, `.git`, backend code and tests answer 404 |
| Script injection | A strict Content-Security-Policy (no inline scripts or styles, only the app and two pinned CDNs), text is inserted with `textContent` only |
| Tampered CDN script | Tesseract.js is pinned to an exact version with a Subresource Integrity hash |
| Tampered ML models | Model downloads are verified against SHA-256 checksums before use |
| Database access | A generated password in a private `.env` (mode 600, git-ignored); the private PostgreSQL cluster accepts TCP only with a password |
| Oversized or malformed input | Size limits on every request body, strict validation in each backend module, parameterized SQL through SQLAlchemy |
| Supply chain | Exact versions in `requirements.txt`, the whole tested environment in `constraints.txt`, GitHub Dependabot for GitHub Actions |

Never commit `.env`, database dumps or backups. Optional Google Cloud services use your own
Application Default Credentials; nothing is sent to them unless you pick a Google engine in Settings.

## Known limits

- The HebPipe model stack is pinned to the versions its downloaded models need (`torch`, `transformers`,
  `scikit-learn`, `urllib3`, `flair`). Public advisories exist for them, mostly about loading untrusted model
  files or crafted network input. The app loads only checksum-verified models, serves nobody but you, and the CI
  audit lists these packages separately so the decision stays visible.
- No authentication: anyone who can run a browser on your machine can use the app. Do not expose the port to a network.
- The server is Python's standard `http.server` (threaded, HTTP/1.0). It is fine for one user and not meant for the public internet.
- Tesseract's worker, WebAssembly core and Hebrew language data come from public CDNs on first use.

## Performance (measured on a laptop)

| What | Result |
| --- | --- |
| Page load with a warm cache (40 JS modules) | about 56 ms |
| `/api/stats` (90 days) and `/api/flashcards` | 5 ms and 28 ms |
| Statistics for 100,000 activity rows and 100,000 reviews | about 160 ms |
| Trainer round built from 5,000 saved words | about 6 ms |
| Splitting and paginating a 100,000-word text | about 4 ms |

Long texts are shown one reading page (about 250 words) at a time, so the DOM stays small.

## Reporting a problem

Open a private security advisory on the GitHub repository, or an issue for non-sensitive bugs.
