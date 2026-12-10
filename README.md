# TanyaPacil

Final Project of DDP1 — Fasilkom UI.  
Made by **Team C14** (Team 14, Class C) with the help of big G.

**TanyaPacil** is a single-window, pixel-art Visual Novel chatbot web app powered by Django and Google Gemini. Students can ask **Pak Chill** (our chill mecha mentor) about DDP1 lecture slides, Python concepts, and curated coding resources like GeeksforGeeks and W3Schools.

## Features
- **Pixel-Art Visual Novel UI**: Single-window classroom scene with custom pixel art, animated lighting VFX, checkerboard splash screen, and a morphing chatbox that expands for long code examples.
- **Pak Chill Mascot & Audio**: 4 animation states (`idle`, `thinking`, one-shot `found`, `answering`) behind a pixel desk, 5 random opening greetings, Deltarune-style talking SFX, and dual menu/classroom BGM.
- **Code Input & Reader Plugin**: Attach or paste code snippets for safe AST-assisted explanations and debugging (without executing user code).
- **Faculty Resource RAG & Past Exams**: Pre-indexed Week 00–15 DDP1 lecture modules and 6 UTS/UAS past exam packs (2023/2024–2025/2026) via `manage.py seed_resources` (plus `export_resources`), searchable/filterable Resources modal, inline original PDF & Markdown viewer on `[PDF]` citations and `View`, and direct PDF download.
- **In-Window Menu**: Collapsible bottom-left menu for BGM, Voice SFX, Backlog, Resources, New Chat, and Admin.

## Tech Stack
- **Backend**: Python 3, Django 5, SQLite, `python-dotenv`
- **AI, RAG & Code Analysis**: Google Gemini API (`google-genai` / `gemini-3.5-flash-lite`), `pypdf`, `BeautifulSoup4`, `requests`, Python `ast` (read-only static analysis)
- **Frontend & Visuals**: HTML5, CSS3 (Pixel-Art UI), Vanilla JavaScript, HTML5 Canvas VFX, Web Audio API, Piskel (pixel art & GIF animations)
- **Hosting**: PythonAnywhere (WSGI + Nginx static/media serving)

## Setup & Run Locally

1. **Install dependencies**:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\pip.exe install -r requirements.txt
   ```
2. **Create `.env`** from `.env.example` and add your free `GEMINI_API_KEY`:
   ```powershell
   copy .env.example .env
   ```
3. **Initialize database & admin account**:
   ```powershell
   .\.venv\Scripts\python.exe manage.py migrate
   .\.venv\Scripts\python.exe manage.py seed_resources
   .\.venv\Scripts\python.exe manage.py createsuperuser
   ```
4. **Start the server**:
   ```powershell
   .\.venv\Scripts\python.exe manage.py runserver
   ```
   Open `http://127.0.0.1:8000/` for the classroom and `http://127.0.0.1:8000/admin/` to upload resources.

## Deployment (PythonAnywhere)
1. Clone the repo in a PythonAnywhere Bash console, create a virtualenv (`.venv`), and install `requirements.txt`.
2. Create `.env` with `DJANGO_DEBUG=False`, `DJANGO_ALLOWED_HOSTS=<user>.pythonanywhere.com`, `DJANGO_CSRF_TRUSTED_ORIGINS=https://<user>.pythonanywhere.com`, `DJANGO_SECRET_KEY`, and `GEMINI_API_KEY`.
3. Run `python manage.py migrate` and `python manage.py seed_resources --update` (and optionally upload the Week 00–15 PDFs into `media/resources/pdfs/` for inline original PDF viewing).
4. Point PythonAnywhere's WSGI file to `tanyapacil.settings`, map `/static/` → `/home/<user>/TanyaPacil/static`, `/static/admin/` → `.venv/.../django/contrib/admin/static/admin`, and `/media/` → `/home/<user>/TanyaPacil/media`, then click **Reload**.

## Development Log

<details>
<summary>Click to view changelog</summary>

### 25/11/26 — 12:04 (Brainstorming)
- The name changed from Pacil to Pak Chill
- Built, migrated, and seeded (with big G)
- Test

### 25/11/26 — 15:31
- Made new `.env` file with Gemini API key
- Added `.gitattributes` for build flexibility across platforms

### 26/11/26 — 09:37
- Updated `README.md` format

### 30/11/26 — 14:03
- Created a superuser account
- Added resource categories via admin panel
- Deleted unused assets

### 2/12/26 — 09:41
- Added background (human made btw)
- Changed UI to pixel art

### 2/12/26 — 14:49
- Updated UI configuration
- Added logo
- Added splash screen

### 3/12/26 — 12:51
- Added resources
- Added SFX

### 3/12/26 — 19:26
- Security update:
  - Environment handling (key & API safety)
  - HTTPS, reverse proxy, & trusted origins
  - Rate limiting
  - Admin optimization

### 5/12/26 — 7:33
- Deleted unused assets code :
   - old logo and door html code @ `template`
   - unused css & SVG for old classroom ui
   - assets keys for splash door and splash logo 

### 7/12/26 — 4:21
- Fixed problem `Gemini Client : ClientError: 400 INVALID_ARGUMENT (..)`
- Fixed gemini's client configuration
- Updated git ignore to not ignore `media` and `db.sqlite3`

### 8/12/26 — 16:16
- Added dual Background Music (BGM):
  - Upgraded `static/js/audio.js` with dual-track looping playback and autoplay-block handling
  - Added splash screen BGM toggle button 
  - Synced splash/classroom BGM controls and enter transition in `static/js/vn_app.js`

### 8/12/26 — 20:32
- Added modular Code Input & Reader Plugin (`CodeReaderPlugin` + `CodeInputPlugin`):
  - Added backend plugin package (`apps/chat/plugins/`)
  - Integrated plugin into `apps/chat/views.py`, `apps/chat/services/gemini_client.py`, and `tanyapacil/settings.py`
  - Added frontend plugin (`static/js/plugins/code_input_plugin.js` & `static/css/code_plugin.css`) 
  - Added unit tests for code detection, AST analysis, non-execution safety, and chat API integration in `apps/chat/tests.py`

### 9/12/26 — 11:04 - branch : before-code-reader-plugin
- Changed the old vibe-coded panda mascot 
- Added 4 events: `thinking`, `answering`, `idle`, `aha`, and a `table`
- Added 3 new resources for Week 15, also added in the fixtures
- Updated the chatbox to be able to expand and shrink
- Updated the UI
- Added extra random greetings
- Added extra VFX (on the mascot)

### 9/12/26 — 11:31
- Merged the branch before-code-reader-plugin to main

### 9/12/26 — 15:36
- Added new behaviours on the `PAK_CHILL_SYSTEM_PROMPT` 

### 9/12/26 — 17:17
- Updated menu/splash screen BGM audio (`static/assets/audio/bgm_menu.wav`)

### 9/12/26 — 17:33
- Added 6 DDP1 Past Exam packs (UTS & UAS 2023/2024 – 2025/2026) with verified solutions & AI exam mode:
  - Added `Bank Soal UTS` & `Bank Soal UAS` categories and all 6 exam packs (98 questions total, PII-free) into `apps/resources/fixtures/ddp1_resources.json`
  - Upgraded `apps/chat/services/retriever.py` with question-aware chunking + table-of-contents chunk, and added Past Exam Mode instructions to `PAK_CHILL_SYSTEM_PROMPT`
  - Added `manage.py export_resources` command and `--update` flag to `manage.py seed_resources`
  - Added search bar and category filter tabs (`All`, `UTS / UAS`, `Week 00–15`, `Notes & Web`) to the Resources modal
  - Added unit tests for past-exam chunking, RAG retrieval, and PII check in `apps/chat/tests.py`

### 9/12/26 — 18:01
- Added In-App Resource Viewer & direct PDF download:
  - Added pure-Python PDF generator (`apps/resources/services/pdf_generator.py`) with zero external dependencies
  - Added `/api/resources/<id>/` (detail viewer) and `/api/resources/<id>/download/` (direct `.pdf` download) endpoints in `apps/resources/views.py` & `urls.py`
  - Updated `[PDF]` citation chips to directly download PDFs on click, and added `PDF` + `View` buttons in the Resources modal (`static/js/vn_app.js`, `templates/chat/index.html`, `static/css/vn.css`)
  - Added PDF validity verification (`pypdf.PdfReader`) and resource detail tests in `apps/chat/tests.py`

### 9/12/26 — 20:14
- Configured PythonAnywhere deployment (`CSRF_TRUSTED_ORIGINS`, `SECURE_PROXY_SSL_HEADER`, `.env.example`)
- Updated `README.md` Tech Stack & PythonAnywhere deployment guide

### 10/12/26 — 13:07
- Fixed one-shot `found.gif` ("aha") animation on hosted servers by preloading it into an in-memory `Blob` (`URL.createObjectURL`) in `static/js/vn_app.js`
- Changed chatbox `[PDF]` citation chips to open the In-App Resource Viewer instead of forcing a direct download
- Added inline original PDF viewing (`/api/resources/<id>/view/`, `X_FRAME_OPTIONS = 'SAMEORIGIN'`, embedded `<iframe>` in the viewer modal with Markdown fallback for Notes/Bank Soal)
- Linked Week 00–15 PDF paths in `ddp1_resources.json` & `seed_resources.py` and deployed live on PythonAnywhere

</details>
