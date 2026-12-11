# Hebrew Reader

A local-first web app for studying Hebrew from real text. Paste a text or upload a page, tap any word to see its translation and possible word structure (prefixes and base word), listen to the text sentence by sentence, and save words and texts for later study.

## Features

- **Read**: paste text or upload up to 10 page photos at once (local Tesseract OCR or Google Vision, read one after another into one text), clickable words, reading pages of about 250 words, full-screen reading view.
- **Word structure**: possible split into prefixes and base word, e.g. `למקום` → `ל` + `מקום` (HebPipe segmentation; it can be wrong, so it is labeled "possible").
- **Translation**: Google Translate first, MyMemory as the automatic fallback (so it works without Google credentials); results are cached in the browser. Choose any of English, Russian and Ukrainian.
- **Read aloud**: sentence-by-sentence speech with a highlight, Stop and Resume; click a word to mark where to continue.
- **Saved Words**: searchable vocabulary, spaced-repetition Study view, monthly calendar.
- **Trainer**: short exercises on saved words; "Fill the blank" asks for the missing word of a saved sentence and feeds the review schedule.
- **Progress**: active time, pages and characters read or scanned, reviews and new words per day (chart), streak and retention.
- **Notes**: select a passage while reading and save it under a name of your own; the calendar marks the pages read for the first time each day.
- **Saved Texts**: texts of the current session with their sentence translations, which can be named and stored permanently.
- Light and dark themes (Swiss style).

## Screenshots

Made with invented demo data by `python scripts/take_screenshots.py` (light and dark versions are in `docs/screenshots/`).

| Reading and word structure | Progress chart |
| --- | --- |
| ![Reading a text with the word panel open](docs/screenshots/read-light.png) | ![Progress page with the time chart](docs/screenshots/progress-dark.png) |
| **Trainer: fill the blank** | **Calendar with newly read pages** |
| ![Trainer question](docs/screenshots/trainer-light.png) | ![Word calendar](docs/screenshots/calendar-light.png) |

## Requirements

- Python 3.12
- PostgreSQL. The app runs its own private cluster and never touches another PostgreSQL service. On macOS: `brew install postgresql@15`. On Linux/Windows make sure `initdb`, `pg_ctl`, `createdb` and `psql` are available.
- About 2 GB of disk space: the Hebrew segmentation stack is the heavy part (PyTorch plus models of about 540 MB).

## Quick start

```bash
python3.12 scripts/setup.py        # creates .venv, installs dependencies, downloads and verifies models
source .venv/bin/activate
python scripts/run_hebrew_reader.py
```

On Windows use `py -3.12 scripts/setup.py` and `.\.venv\Scripts\activate`.

The launcher prepares the private database under `~/.hebrew-reader/` (a generated password is stored only in the git-ignored `.env`), applies migrations and starts the app at <http://127.0.0.1:8000>. Next time just activate `.venv` and run the launcher again. `Control + C` stops the web server; `python scripts/stop_db.py` also stops the database.

Optional demo data: `python scripts/run_hebrew_reader.py --demo`. To use your own PostgreSQL, set `DATABASE_URL` in `.env` (`postgresql+psycopg://USER:PASSWORD@HOST:PORT/hebrew_reader`).

## Works without Google Cloud

By default the app uses local Tesseract for OCR, your system's Hebrew voice, and MyMemory for translation. For better quality, enable Google Cloud:

```bash
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
gcloud services enable vision.googleapis.com translate.googleapis.com texttospeech.googleapis.com
gcloud auth application-default login
```

Restart the app, then pick **Google NMT**, **Google Vision** and a WaveNet voice in **Settings**. Billing must be enabled for the project; the app falls back to the local tools if a Google request fails. Check what is available at `/api/tts/status`, `/api/ocr/status`, `/api/translate/status` and `/api/morphology/status`.

## Privacy and security

- Your words, texts and review history stay in the local database. Images are sent to Google only with Google Vision selected; text goes to the chosen translation provider; selecting a WaveNet voice sends the text to Google Text-to-Speech.
- Local OCR downloads Tesseract.js and its Hebrew language data from a CDN on first use, so it needs internet access once.
- The server is meant for local use: it listens on `127.0.0.1`, serves only the web app's own files, answers only requests whose `Host` and `Origin` are this machine, accepts writes only as JSON (or an image for OCR), and the database requires a password.
- Keep credentials in `.env` and never commit database contents or backups.

## Development

```bash
python -m unittest discover -s tests -v      # unit tests (database and browser tests are skipped)
node --test tests/*.mjs                       # frontend tests
```

Database and browser tests need a throwaway PostgreSQL whose name contains `test` (they empty it) and, for the
browser tests, `pip install -r requirements-dev.txt && playwright install chromium`:

```bash
export HEBREW_READER_TEST_DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/hebrew_reader_test
coverage run --source=backend -m unittest discover -s tests && coverage report   # adds database and end-to-end tests
```

GitHub Actions runs all of this on every push (backend with coverage, frontend, Chromium end-to-end tests and a
dependency audit); a tag such as `v1.0.0` creates a release. See [SECURITY.md](SECURITY.md) for the protections and measurements.

```text
index.html, app.js, styles.css   app shell and composition root
styles/                          core + features (behavior), calm (layout), swiss (tokens and look)
ui/  services/  utils/           controllers, API clients, helpers
backend/                         HTTP routing (http_handler), cloud/model actions (integrations), URL and Host
                                 rules (web_security), SQLAlchemy models and one module per feature
migrations/                      Alembic revisions
requirements.txt, constraints.txt  exact pins of direct dependencies and of the whole tested environment
scripts/                         setup, database bootstrap, launcher, screenshot generator
tests/                           Python unit, database and browser (e2e) tests; Node tests (node --test)
```

## License

[PolyForm Noncommercial License 1.0.0](LICENSE): use, change and share for noncommercial purposes only. Third-party components keep their own licenses, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
