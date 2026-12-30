# Recipe Library

<a href="https://giesb004.github.io/recipe-library/"><img src="docs/open-app.svg" alt="Open Receptenboek" width="420"></a>

**Link naar de app: <https://giesb004.github.io/recipe-library/>**

**Installeren op Android**

1. Open de link in de browser waarin je recepten al staan, bijvoorbeeld Brave of Chrome.
2. Tik op **⋮** en kies **App installeren** of **Toevoegen aan startscherm**.

**Installeren op iPhone:** open de link in Safari, tik op **Deel** en kies **Zet op beginscherm**.

Elke browser bewaart zijn eigen recepten. Stap je over naar een andere browser of telefoon, maak dan eerst een back-up in de app via **Instellingen → Back-up downloaden**.

---

A personal recipe app for Android, iOS and desktop. Paste text, import photos of written recipes, scale servings, cook step by step, plan dinners and make shopping lists.

The interface is in Dutch. Recipes can be in Dutch or English.

- **Offline by default.** The app runs on GitHub Pages. Recipes and images are stored locally in IndexedDB. Text parsing and local screenshot recognition need no API.
- **Optional cloud backup.** Save an encrypted private copy in Cloudflare and restore it on a new phone. See [Cloud backup](#cloud-backup).
- **Optional AI import.** **Lezen met AI → Versturen en controleren** sends the selected text or resized photos to a private, code-protected Cloudflare Worker. See [AI import](#ai-import) for privacy, configuration and usage limits.
- **Installable.** The Progressive Web App works offline after setup.

---

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Project structure](#project-structure)
4. [Local development](#local-development)
5. [Deploying to GitHub Pages](#deploying-to-github-pages)
6. [Installing the app (Android, iOS, desktop)](#installing-the-app)
7. [Backup and restore](#backup-and-restore)
8. [How data is stored](#how-data-is-stored)
9. [Known limitations](#known-limitations)

---

## Features

| Area | What you get |
| --- | --- |
| Library | Grid and list views. Search across titles, ingredients, categories and tags. Filter by favourites, category or tag. Sort by recently added, recently edited, A–Z or quickest first. Duplicate and delete recipes. Possible duplicates are flagged before saving and never merged automatically. |
| Import | **Paste text**: a rule-based parser finds the title, servings, prep/cook/total time, ingredient groups, ingredients and steps, and drops stories, ads, comments and nutrition blocks. **Screenshots**: several images per recipe that you can reorder or remove. OCR runs locally with Tesseract.js in Dutch and English, shows progress, and removes text that overlaps between consecutive screenshots. **Manual** entry. Every import opens as an editable preview with review warnings before it is saved. |
| Parsing | Handles integers, decimal points and commas, `½ ¼ ¾ ⅓…`, `1 1/2`, ranges (`2-3`, `2 tot 3`, `1 to 2`) and number words (`een`, `anderhalve`, `a`, `two`…). Understands Dutch and English units (`el`, `tl`, `tbsp`, `tsp`, `gr`, `teentjes`, `cloves`, `blik`, `ons`, `pond`, …). Never invents missing data: unreadable values stay empty and are flagged. |
| Metric | Converts oz, lb, fl oz and cups to g/ml, switches between g/kg and ml/l, and converts °F in steps to °C with the original kept in brackets. Spoons and counts stay as they are. Pints, quarts and gallons (US and UK sizes differ) are kept and flagged rather than guessed. Volume is never converted to weight. The original ingredient text is always kept. |
| Servings | Plus and minus controls with a reset button. Amounts are always computed from the stored originals (`original × selected / original servings`), so repeated changes never drift and the recipe is never changed. Results are shown as practical fractions and avoid floating-point artefacts. Ingredients can be marked as not scalable. Times and temperatures are never scaled. If the original servings are unknown, the app asks for them first. |
| Editing | Every field is editable: ingredient groups, adding/removing/reordering ingredients and steps, structured quantity/unit/name/note fields, categories, tags, notes and a cover image (photo library or camera). Drafts are saved automatically and restored after an accidental close. You are warned before unsaved changes are discarded. |
| Cooking mode | Large type, ingredient and step check boxes, an optional one-step-at-a-time view with previous/next, a progress bar and serving adjustment. Uses the Screen Wake Lock API where supported and says so when it isn't. Progress survives closing the app and can be reset. Checking items never changes the recipe. |
| Week planner | Monday to Sunday, dinners only. Plan one or more recipes per day, each with its own servings. Replace, remove, open, and move between weeks. Build a shopping list from selected days or the whole week. |
| Shopping list | Grouped by recipe and never merged across recipes, at the planned servings. Check boxes, manual items (shown separately), edit or remove items, remove whole recipe groups, clear completed, uncheck all, copy as text and share through the Web Share API. Everything persists. |
| Backup | Versioned ZIP (JSON plus image files). It is fully validated before import. You can merge (with a conflict policy) or replace (only after you confirm). Restores run as one atomic transaction. The app shows the last backup date and gives a monthly reminder. |
| PWA | Manifest, maskable icons, standalone mode, offline app shell, an update prompt, and install instructions per platform. OCR files are cached for offline use only after they have been downloaded. |
| Settings | Light, dark or system theme. Storage usage and persistent-storage status. Backup and restore. OCR offline download. Category management. Install help, app version, and a full reset with typed confirmation. |

### Find a cover photo

On a recipe, tap **Foto toevoegen** (or **⋯ → Andere foto kiezen**). While editing, tap **Foto zoeken**. The app shortens the title to a few words ("Romige pasta met zalm" becomes "pasta zalm") and searches [Pixabay](https://pixabay.com/) through the Worker, among food photos only. If nothing matches, it tries fewer words. You can change the search, load more photos or pick your own photo. The search sends only that term and needs an internet connection.

Until the Worker has a Pixabay key, the app searches [Wikimedia Commons](https://commons.wikimedia.org/) instead. See [Photo search](#photo-search) for the setup.

Select a photo to save a compressed copy alongside the recipe. It works offline and travels with cloud and ZIP backups. The recipe credits and links to the photographer or the original.

### Save a recipe from ChatGPT

- Copy the answer in ChatGPT, open **+ → Plakken uit ChatGPT**, check the ingredients and steps, then tap **Recept opslaan**. If the browser blocks clipboard access, paste into the text box and tap **Recept lezen**.
- On Android with the app installed, select the recipe text and choose **Delen → Recepten** if available. A shared conversation URL alone does not contain the recipe. No chat history is accessed.
- For a clickable link to the final version in a chat, open **+ → Opslaglink maken in ChatGPT → Opdracht kopiëren**. Paste the prompt into that chat. Open the resulting link in the browser you use for your library.

The link format is `<app URL>#/import?text=<URL-encoded recipe>`. Put the title, servings, headings, each ingredient and each numbered step on separate lines. Anyone who receives the link can read the included recipe. The browser keeps the fragment out of HTTP requests to GitHub Pages. Android text shares are handled by the installed service worker. Both paths use the local parser, open an editable draft and require an explicit save. If a chat app truncates a long link, copy the recipe text instead.

## Tech stack

React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, Dexie 4 (IndexedDB), Tesseract.js 7, lucide-react, vite-plugin-pwa (Workbox), fflate (ZIP), Vitest, ESLint, and Playwright for the end-to-end script.

All dependencies are bundled. The OCR engine and the Dutch and English language files are copied from `node_modules` into the build (`/ocr/…`), so no CDN is ever contacted.

## Project structure

```
.
├── .github/workflows/deploy-pages.yml   Lint, test, build and publish to GitHub Pages
├── index.html                 App shell (theme applied before first paint)
├── vite.config.ts             Base path, PWA/Workbox config, OCR asset bundling, Vitest
├── public/                    Favicon and PWA icons
├── scripts/
│   ├── e2e.mjs                End-to-end acceptance run in Chromium (npm run e2e)
│   ├── serve.mjs              Static server that mimics GitHub Pages sub-paths
│   └── generate-icons.mjs     Renders the icon sizes from public/cookbook-maskable-512.png
├── src/
│   ├── types.ts               Versioned data model
│   ├── db/
│   │   ├── db.ts              Dexie schema and migrations
│   │   └── repo.ts            All reads and writes (transactions, backup/restore)
│   ├── lib/                   Framework-free logic (unit-tested)
│   │   ├── quantity.ts        Numbers, fractions, ranges, formatting
│   │   ├── units.ts           Unit recognition and metric conversion
│   │   ├── ingredientParser.ts
│   │   ├── recipeParser.ts    Sections, metadata, noise removal, steps
│   │   ├── duration.ts        "1 uur 20 min" → 80
│   │   ├── scaling.ts         Serving calculator and display
│   │   ├── shoppingList.ts
│   │   ├── backup.ts          ZIP format, validation, merge planning
│   │   ├── recipeModel.ts     Normalisation of old or imported records
│   │   ├── duplicates.ts      Duplicate detection
│   │   ├── ocr.ts / ocrMerge.ts
│   │   ├── image.ts           Resize, compress, hash
│   │   ├── router.tsx         Hash router with an unsaved-changes guard
│   │   └── …
│   ├── hooks/                 Theme, wake lock, PWA install, settings, image URLs
│   ├── components/            UI primitives, dialogs, editor parts
│   └── pages/                 Recipes, detail, editor, cooking, planner, import, shopping, settings
└── tests/                     Vitest unit and IndexedDB integration tests
```

## Local development

Requirements: Node.js 20 or newer (22 recommended) and npm.

```bash
npm ci              # install exact dependency versions
npm run dev         # http://localhost:5173 (service worker disabled in dev)
npm test            # unit and integration tests (Vitest, fake IndexedDB)
npm run lint        # ESLint
npm run typecheck   # TypeScript
npm run build       # type-check + production build into dist/
npm run preview     # serve dist/ locally, with the service worker enabled
npm run e2e         # build v1 and v2, then run the full acceptance scenario in Chromium
```

`npm run e2e` needs Playwright with Chromium available (`npm i -g playwright && npx playwright install chromium`). It serves the build under `/recipe-library/` to mimic GitHub Pages. It covers paste import, multi-screenshot OCR, editing, scaling 4 → 8 → 4, drafts, duplicates, persistence across restarts, the planner, the shopping list, cooking-mode persistence, backup export and restore, offline use, offline OCR, and an app update from v1 to v2 without data loss. It writes screenshots to `$E2E_OUT` (default: a temp folder).

To test against a sub-path manually:

```bash
BASE_PATH=/my-repo/ npm run build
node scripts/serve.mjs dist /my-repo/ 4173   # http://localhost:4173/my-repo/
```

## Deploying to GitHub Pages

The workflow `.github/workflows/deploy-pages.yml` runs on every push to `main` (and on demand). It lints, tests and builds the app, then publishes it at `https://<user>.github.io/<repository>/`.

### One-time setup

1. On GitHub, open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Open the **Actions** tab and wait for **Deploy GitHub Pages** to finish, or start it with **Run workflow**.
4. Open `https://<user>.github.io/<repository>/`.

The base path is computed from the repository name (`BASE_PATH=/<repository>/`). Vite uses it for asset URLs, the manifest `start_url` and `scope`, and the service-worker scope. Routing uses URL hashes (`#/recipe/…`), so deep links work on GitHub Pages without 404 workarounds and keep working offline.

For a user site (`<user>.github.io`) or a custom domain, set `BASE_PATH: /` in the workflow.

Installed copies of the app keep the data of the URL they were installed from. If you change the URL, make a backup at the old address and restore it at the new one.

## AI import

In **Recept toevoegen**, choose **Tekst plakken** or **Foto’s**. Paste up to 16,000 characters or select one to three photos of one written recipe in reading order. Choose **Lezen met AI**, enter the library's separate import code and tap **Versturen en controleren**. The app creates an editable draft. Verify ingredients, allergens, portions, timing and temperatures before saving. A photo of a finished dish alone is insufficient.

The app re-encodes photos as JPEG with a maximum edge of 1,600 pixels. Each request is limited to 6 MiB. The Worker sends the selected input to Cloudflare Workers AI (Llama 4 Scout). The Worker does not log or persist the recipe. A request can still consume usage if you cancel after sending. **Recept lezen** and **Tekst lezen** use the original local import paths.

The optional **Code onthouden op dit apparaat** setting stores the import code in that browser's IndexedDB. Use only on trusted devices. **Instellingen → Importeren met AI → Importcode vergeten** removes it. Backups exclude it. Never enter a Cloudflare password or API token here.

### Worker maintenance

The GitHub Pages deployment publishes only the front end. The independent Worker source is in `worker/`. The frontend endpoint is in `src/lib/aiImport.ts`. For a fork, change that endpoint and `APP_ORIGIN` in `worker/cloudflare.config.ts` to match your own deployment before use.

1. Run `npm ci` in the project root and `npm ci` in `worker/`. Run `npm run build` inside `worker/` to build the Worker.
2. Use a random private import code of 24 URL-safe characters (18 random bytes encoded as base64url). Store **only the lowercase SHA-256 hex digest of the code without a trailing newline** as the Worker secret `IMPORT_KEY_HASH`. Store the original in a password manager. Rotate the secret to revoke old codes. No Cloudflare credentials belong in the site bundle.
3. Deploy with the Cloudflare CLI from the worker directory or the Workers API with the AI, rate limit, origin and secret bindings in the configuration. The Worker rejects requests if a required binding is missing. The rate limiter allows six imports per minute per Cloudflare location.
4. Verify that a POST to `/api/recognize` from the configured origin requires the code. Run the tests from the project root with `npm test` and `npm run e2e`. The latter mocks inference and can use a system Chromium via `CHROMIUM_PATH`.

On [Workers Free](https://developers.cloudflare.com/workers-ai/platform/pricing/), the daily AI allowance is shared across the account. Above the free quota the request fails and local import remains available. Workers Paid has different billing rules.

## Photo search

The AI Worker also serves `GET /api/photos` (search) and `GET /api/photos/file` (download of Pixabay photos only). The Pixabay key exists only as a Worker secret. Requests must come from the configured origin. They need no import code, so a rate limit of 40 requests per minute per Cloudflare location protects the Pixabay allowance (100 requests per minute). Searches are cached for a day, as Pixabay asks, and chosen photos are stored as a copy because permanent hotlinking is not allowed.

1. Create a free Pixabay account and copy the key shown at [pixabay.com/api/docs](https://pixabay.com/api/docs/) while signed in.
2. Add it as the secret `PIXABAY_KEY` of the Worker `recipe-library-ai`.
3. Deploy the Worker again, as described in [Worker maintenance](#worker-maintenance). This adds the `PHOTO_LIMIT` binding and the new routes.

## Installing the app

**Android (Chrome, Edge, Samsung Internet)**
1. Open the app URL.
2. Tap **Receptenboek installeren** in **Instellingen → App installeren**, or use the browser menu **⋮ → Install app / Add to Home screen**.

**iPhone and iPad (Safari)**
1. Open the app URL in **Safari**.
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Start the app from the home-screen icon. On iOS, data in an installed web app is kept separately from Safari's, so import or restore your recipes inside the installed app.

**Desktop (Chrome / Edge)**: click the install icon in the address bar. **Safari on macOS**: File → Add to Dock.

After the first visit, the app shell works offline. To use screenshot import offline, open **Instellingen → Offline tekstherkenning → Downloaden voor offline gebruik** once (about 10 MB). The first screenshot import you do online also caches these files.

When a new version is deployed, the app shows **"Er is een nieuwe versie"**. Tap **Bijwerken** to reload. Your data in IndexedDB is not touched by updates.

## Cloud backup

On the phone and browser containing your library, open **Instellingen → Cloudback-up → Herstelbestand kiezen**. Select the private text file or paste its 43-character code. Tap **Verbinden met Cloudflare**, check the recipe count and choose **Back-up starten**. Wait for **Automatische back-up staat aan** and the saved time. The app remembers your code in this browser. Anyone with this file has access to the library. Keep it in a password manager and use only trusted devices.

Saved recipes and their covers, categories, meal plans, shopping lists and cooking progress are included. Drafts, settings and codes are excluded. Changes upload while the app is open and online. Offline edits are checked on reconnect and when you open the app again. **Nu back-up maken** checks the cloud revision and uploads pending changes. An empty browser cannot overwrite the last saved recipes. A cloud snapshot is separate from the ZIP backup reminder.

On a new phone, connect using the same recovery file and choose **Terugzetten uit cloud**. The app validates the downloaded records and images before replacing the local library. Preserve local changes in a ZIP first. Restore also enables automatic backup on that phone. Use one primary device at a time. The app can verify and resume an upload after a missed confirmation. If the cloud and device copies have different changes, uploads pause. Keep a ZIP of the copy you want to set aside, then choose which library to continue with. **Ontkoppelen** removes the saved code and stops automatic backup on this device. The cloud copy remains. Keep an independent ZIP in a safe location such as Proton Drive in case you lose access to the code.

### Cloud storage maintenance

The storage Worker in `worker/storage/` is independent of the AI Worker. It uses a private SQLite Durable Object in Cloudflare's EU jurisdiction. The browser encrypts each chunk with AES-GCM with a fresh 96-bit nonce and authenticates its private content ID. The server sees sizes, timestamps and opaque chunk identifiers. A transaction checks the expected version and existence of all chunks before publishing a snapshot. The preceding snapshot is retained internally. The app exposes the current one. There is no multi-user invitation or automatic merge.

For a new deployment, generate 32 random bytes and encode as unpadded base64url. Store the recovery code privately. Derive a bearer token as the lowercase SHA-256 hex of the UTF-8 string `recipe-cloud:v1:token:` followed by that code. Set `ACCESS_HASH` to the lowercase SHA-256 hex of the token text. Deploy the build from `npm run build:storage --prefix worker` with the configured origin, secret and `LIBRARY` binding to the same Worker's SQLite class `Library`. Declare the SQLite class only on initial deployment. Set the origin in `src/lib/cloudStorage.ts` to your own Worker before publishing a fork. Keep the original key for existing libraries.

Run `node scripts/cloud-e2e.mjs` after building the app and storage Worker and running `npm run e2e`, using the same `E2E_OUT`. The test uses two temporary browser profiles and local Miniflare storage. See [Cloudflare free limits](https://developers.cloudflare.com/durable-objects/platform/limits/) for storage and daily quotas. When a quota is reached, continue working locally and export a ZIP.

## Backup and restore

**Create a backup**: Instellingen → Back-up maken en terugzetten → **Back-up downloaden**. On phones that support it, **Bewaren in Bestanden…** opens the share sheet so you can save to iCloud Drive or Google Drive. The date of the last successful backup is shown. A monthly reminder appears in the library (you can turn it off).

**File format** (`recipe-library-backup-YYYY-MM-DD.zip`):

```
manifest.json      { "format": "recipe-library-backup", "formatVersion": 1, "appVersion", "createdAt", "counts" }
data.json          recipes, categories, mealPlan, shoppingGroups, shoppingItems, cookingProgress, settings, images (metadata)
images/<sha256>.webp|jpg|png
```

- Image files are named after the SHA-256 of their contents. Identical images are stored once, and their integrity is checked on import.
- Included settings: theme, view, sort and reminder preference. Device-specific values (such as the last backup date) and unsaved editing drafts are not included.

**Restore**: Instellingen → **Terugzetten uit bestand**. The whole file is validated first (ZIP structure, format version, every record, every image checksum). If anything is wrong, nothing is changed and you see what failed. Then choose:

- **Merge with existing data** (default). Adds what is missing and never deletes anything. If the same recipe exists on both sides, you choose: keep the most recently edited version, keep this device's version, or keep both (the backup's version is added as a copy). Identical recipes, including the same recipe stored under a different id, are skipped.
- **Replace all data**. Wipes this device's data and restores the backup exactly. You must type `REPLACE` to confirm.

Both run inside a single IndexedDB transaction: a failure part-way rolls everything back. Backups made by a newer app version are refused with a request to update the app first.

## How data is stored

The library has no fixed recipe count limit. **Instellingen → Opslag op dit apparaat** shows browser storage usage and quota when available. It estimates the space for 1,000 similar recipes using the latest 100 recipes or the entire library if smaller. The estimate counts UTF-8 JSON and distinct cover image sizes. Compression, indexes, caches and available device space can affect actual storage use.

| Table | Contents |
| --- | --- |
| `recipes` | Recipe documents (`schemaVersion` 2) |
| `images` | Compressed cover images (WebP or JPEG, max. 1600 px), keyed by SHA-256 |
| `categories` | Custom categories |
| `mealPlan` | Planned dinners (date, recipe, servings) |
| `shoppingGroups`, `shoppingItems` | Shopping list |
| `cookingProgress` | Check marks and current step per recipe |
| `drafts` | Autosaved editor and import drafts |
| `settings` | Preferences and the last backup date |

Schema changes go through Dexie versions in `src/db/db.ts`. Never edit an existing version. Add `this.version(n + 1)` with an `upgrade()` function, and extend `normalizeRecipe()` for the new fields. `tests/migrations.test.ts` shows how to test an upgrade from an older database.

The app asks the browser for persistent storage (`navigator.storage.persist()`) after the first recipe is saved. Settings shows whether it was granted, along with current usage. Storage-quota errors are reported with advice, and existing data is never discarded. Screenshots used for OCR are only kept if you choose one as the cover image. Images no longer used by any recipe or draft are removed automatically.

## Known limitations

- **Browser storage is not a backup.** Clearing site data, uninstalling the browser, or losing the device deletes your library. Safari can remove data of websites (not installed home-screen apps) that have not been used for a while. Install the app and export backups regularly.
- **Single-owner backup.** Cloud restore and ZIP export allow migration between devices. Multiple people editing the same library simultaneously is unsupported.
- **Text recognition** quality depends on the screenshot: sharp, uncropped text on a plain background works best. HEIC photos are not supported (screenshots are PNG or JPEG). OCR uses a lot of memory on very old phones. Offline OCR has been verified in Chromium. Safari stores the files in the same way, but has not been tested here on a real iPhone.
- **Local parsing is rule-based.** It handles common Dutch and English layouts well, but unusual layouts, several recipes on one page, or heavily formatted text may need manual corrections in the preview. Only Dutch and English are recognised for parsing and OCR. Other languages can still be pasted and edited manually.
- **Conversions**: cups use the US cup (236.6 ml) and fluid ounces the US fl oz. Pints, quarts and gallons are flagged instead of converted. Nothing is converted from volume to weight. Word forms are not adjusted when scaling ("1 uien").
- **Wake lock** needs browser support (Chrome, Edge, Safari 16.4+). Elsewhere the screen may dim, and cooking mode says so.
- **Web Share** (share list, save backup to Files) is only offered where the browser supports it. Otherwise use copy or download.
- URLs use a hash (`…/#/recipe/<id>`) so they work on GitHub Pages and offline.
- `npm audit` reports moderate advisories in `glob`/`minimatch` pulled in by `workbox-build`. They are build-time tools only and are not shipped to the browser.
