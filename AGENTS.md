# Repository Guidelines

Astro static site for `khchao.com` (Node 22 — see `.nvmrc`). No client-side framework; content is Markdown/MDX collections validated by `src/content.config.ts`.

## Commands
- `npm install` — install deps.
- `npm run dev` — dev server at `http://localhost:4321`.
- `npm run check` — `astro check`: TypeScript + content-schema validation, the primary type and content gate.
- `npm test` — the vitest suite (4,000+ tests over the pure `src/lib/` layers and the content contracts). Run it before every commit; the manual comprehensive audit also runs it.
- `npm run build` — runs `build:site` (`astro build`) then `pdf:posts`. Run this before submitting changes to routes, assets, MD, or config.
- `npm run pdf:posts` — regenerates `dist/<section>/<slug>/<slug>.pdf` from an **existing** build (needs `dist/posts` to exist).
- `npm run audit:hero` checks the homepage's opening screen, its Diffusion dust, and the type sizes of the eight main pages. Run it after a build whenever you change `Hero.astro`, `HeroArt.astro`, `background.ts`, `src/lib/diffusion*` or `.page-roomy` in `global.css`. `docs/background-scenes.md` has the details.
- `npm run audit:title-art` — post-build check of the small drawing beside each page's title, in Chromium and WebKit. Run it after changing `src/lib/titleArt.ts`, `src/scripts/titleArt.ts`, `PageLayout.astro`, or what stands beside a title.
- `npm run audit:phone` — post-build check of the phone sizes, in Chromium and WebKit: how soon each page's content starts, row heights, text of 12px or more, 44px buttons, 16px fields, and nothing cut off or wider than the screen at 320 to 430px. Run it after changing `tokens.css`, `global.css`, a list component or a page's own styles.
- `npm run audit:load` — post-build first-load checker: the heavy modules (terminal shell, Living Cells engine, genome browser, command list) and the data files must not be fetched on arrival, the shell and the list *must* arrive when the card or the palette is opened, no first-screen text may be waiting on the reveal script, and `/`, `/deep_dives/`, `/talks/` and `/papers/` stay under their element, height and script budgets. `audit:load:ci` is the desktop-only form, and it runs in `site-audit.yml`.
- `npm run audit:analytics` — post-build check of who Cloudflare Web Analytics counts, in Chromium and WebKit (needs the network; reports go to a stand-in, never to the real numbers). Run it after changing the analytics script or the security policy in `BaseHead.astro`, or `cloudflareAnalyticsToken` in `src/data/site.ts`.
- `npm run watch:live` — checks the published site: pages, project docs, forwarding address, chatbot, analytics token, HTTPS and domain expiry. Node built-ins only. `live-watch.yml` runs it weekly.
- `npm run audit:game-controls` — post-build check, in Chromium and WebKit, of how the games start, end and take the keyboard: the first key reaches the board, search and scrolling keep theirs, a result cannot be dismissed by a key still held from the run, and each board with its touch buttons fits the first screen at four window sizes. `GAME_CONTROLS_GAMES` and `GAME_CONTROLS_BROWSERS` narrow it. Run it after changing `src/lib/gameInput.ts`, `gameExperience.ts`, `gameCard.ts`, `gameFrame.css`, `ArcadeShell.astro` or a game controller.
- `npm run audit:indexing` — post-build SEO/indexing invariant checker. Runs against the built `dist/` directory. **Always run this after `npm run build` to verify indexing and PDF standards.**
- `npm run preview` — serve the built site.

## Build & deploy quirks
- **PDF generation needs Playwright Chromium.** `npm run build` prints each `/posts/<slug>/` and `/reports/<slug>/` page to PDF via `scripts/gen-post-pdfs.mjs`. On a new machine run `npx playwright install chromium` once (CI does this with `--with-deps`).
- Push to `main` triggers `.github/workflows/deploy.yml` → build → GitHub Pages. Keep `public/CNAME` (`khchao.com`), `astro.config.mjs` `site` (`https://khchao.com`), and SEO metadata aligned.
- Push CI intentionally runs only the production build/PDF generation plus indexing, built-link, and static-security audits. Type checks, unit tests, and browser/runtime audits stay local or manual-only in `site-audit.yml` and `game-audit.yml`; do not add them back to push CI without approval. Neither audit publishes Pages. The only scheduled job is `live-watch.yml`, which is read-only and separate from deploys.

## Content collections
**`node scripts/verify-paper-claims.mjs`** cross-checks every number rendered on a `/papers/<slug>/`
page against the full text of the paper it summarises (`extracted_text.txt` beside each PDF in
`~/Documents/papers_summaries/`). It is **local-only and deliberately not in CI** — the papers live
outside the repo. Run `npm run build` first; it reads `dist/`. Pass `--slug <name>` for one page.
The `ALLOW` map at the top is for numbers a page may legitimately carry that its own paper does not
contain (a cross-reference to another paper, say) — every entry must state why.

Collections live in `src/content/` (`publications`, `presentations`, `research`, `teaching`, `news`, `posts`, `reports`). `src/content.config.ts` is the **source of truth** for frontmatter fields — read it before adding/editing content. Identity, nav, and CV data are centralized in `src/data/site.ts` and `src/data/cv.ts`; the design system is `src/styles/tokens.css`. `public/` is served verbatim; `src/assets/` images are optimized at build via `astro:assets`.

## Search indexing

- **Google Scholar scope (`/posts/*` only):** Only live `/posts/<slug>/` pages emit `citation_*` meta tags, `ScholarlyArticle` JSON-LD, and crawlable same-directory `<slug>.pdf` files for Google Scholar. No other route on `khchao.com` emits Scholar metadata or exposes crawlable Scholar PDFs.
- **Publication edits:** Use the correct publisher version in `src/content/publications/`. Local pages remain indexed for ordinary web search as bibliographic records with a brief original `summary`, an optional `abstractUrl`, `rel="nofollow"` on `.pdf` resource links, and links to the official publication. Keep full abstracts, full text, and Scholar metadata on the publisher or repository record. Use the complete ordered byline in `authorList` when the display byline is abbreviated, and `datePrecision: year` for dates verified to the year.
- **Report visibility:** Set `unlisted: false` and add the slug to `src/data/indexingPolicy.mjs` to publish a report for web search. The shared list drives robots, sitemap, and PDF generation. Public report HTML stays crawlable via exact-match `Allow: /reports/<slug>/$` while `Disallow: /reports/` keeps report PDFs out of Google Scholar. The build audit checks that the list and report frontmatter agree.
- **Discovery and updates:** Give each sitemap page an HTML link path from the homepage and a verified `lastmod` date via collection `updated`/`date` or `pageLastModified` in `src/data/indexingDates.mjs`. Run `npm run build` and `npm run audit:indexing` with Poppler available. See [the search indexing audit](docs/research/search-indexing-audit-2026-12-02.md) for the publication sources and live verification.
- **ProfilePage `dateModified` is a full datetime:** Google's ProfilePage rich result requires `dateModified` as a date *and* time with `Z` or an offset (`2026-12-10T13:50:00Z`). Search Console reported `/cv/` as "Invalid datetime value for dateModified" while it shipped the date-only `2026-12-10`, which schema.org allows and Google does not. `BaseHead.astro` takes a profile page's value from `profileDateModifiedFor(pathname)` in `src/data/indexingDates.mjs` (never from the `modifiedTime` prop, which carries date-only article dates) and fails the build on a date-only value; `audit:indexing` checks every ProfilePage. Date-only stays correct for sitemap `lastmod` and article dates.

## Non-obvious gotchas
- **`src/legacy-redirects.mjs` is auto-generated** by `scripts/gen-legacy-redirects.mjs` ("do not edit by hand"). Edit the generator, not the data file.
- **`scripts/gen-legacy-redirects.mjs`, `scripts/gen-og-and-icons.mjs`, and `scripts/migrate-content.mjs` are one-time, local-only** — CI never runs them; their outputs (redirects, `og.jpg`, favicons, manifest) are committed.
- **`scripts/check-jsx-spacing.py`** finds swallowed spaces in `.astro` SOURCE. A newline between prose and an inline tag *or a JSX expression* is deleted by JSX rather than collapsed to a space, so `across the\n{nLoci} windows` renders "across the23 windows" — invisible in the source, and it survives `astro check`, the test suite and every static audit. `audit:playground` runs it over the three `/shorkie-lab/` routes before it opens a browser; run it by hand on any page you have been editing (`python3 scripts/check-jsx-spacing.py $(find src -name '*.astro')`). It found three live rendering bugs on its first widened run.
- **`scripts/shorkie/` is offline model tooling** — it turns the released Keras checkpoint into the ONNX and JSON that `/shorkie-lab/shorkie/` (interpretability, per locus) and `/shorkie-lab/genome/` (the genome browser) load. The route was `/variant-playground/`, which now redirects. CI never runs it and it needs `h5py numpy torch onnx onnxruntime` (plus `pyBigWig` for the optional measured-coverage overlay). Its outputs are committed; `scripts/shorkie/_scratch/` is not. `scripts/shorkie/README.md` holds the verification chain, and no change to `shorkie_torch.py` ships without re-running all of it.
- **The LiftOn `v2` → `v1-0-9` redirects in `astro.config.mjs` are intentional** ("v2.0.0" is reserved for a separate experimental project). Do not "fix" them back.
- **Math (KaTeX) is configured** in `astro.config.mjs` (`remark-math` + `rehype-katex`) for the LaTeX-heavy `reports` section; `mdx()` extends the same markdown config to `.mdx`.

## Style
2-space indentation in `.astro`, `.ts`, `.mjs`, JSON, Markdown frontmatter, CSS. Component files are PascalCase (`PublicationItem.astro`); utility modules are camelCase (`relatedPosts.ts`). Collection filenames use lowercase slug patterns, often date-prefixed (`2025-06-openspliceai.md`).

## Commits & PRs
Short, imperative, sentence-case summaries (e.g. `Add software logos to /software listing and tool post headers`). Keep commits focused. For layout/visual changes, review locally with `npm run dev` or `npm run preview` and include screenshots in the PR.

## Do not commit
`.env`, `paper/` (local paper materials), `dist/`, `.astro/`, generated blog/report PDFs.
