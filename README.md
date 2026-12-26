# khchao.com

Personal academic website for **Kuan-Hao Chao** — computational biologist and
Machine Learning Scientist at Calico Life Sciences LLC.

Built with [Astro](https://astro.build) (content collections, zero client-side
frameworks), self-hosted variable fonts, and a small CSS design-token system.
The visual design is a minimalist, Calico-Labs-inspired aesthetic: warm off-white
background, near-black ink, a single muted-teal accent, large light-weight
headlines, and generous whitespace.

## Develop

Requires Node ≥ 22.23.4 (Node 22 LTS — see `.nvmrc`).

```sh
npm install
npm run dev        # dev server at http://localhost:4321
npm run build      # production build to ./dist, including post PDFs
npm run pdf:posts  # regenerate post PDFs after an existing build
npm run preview    # preview the production build
npm run check      # astro check (types + content schemas)
npm test           # vitest unit and content tests
```

`npm run build` expects a Playwright Chromium browser for PDF generation. On a new
machine, run `npx playwright install chromium` once after installing dependencies.

## Where things live

```
src/
  data/site.ts        # name, role, bio, nav menu, social links  ← edit identity here
  data/cv.ts          # experience, education, honors, mentorship, reviewing, side projects
  content/            # the content collections (Markdown + frontmatter)
    publications/      ·  presentations/  ·  research/  ·  teaching/  ·  news/
  content.config.ts   # collection schemas (the source of truth for frontmatter fields)
  styles/tokens.css   # colors, fonts, type scale, spacing  ← edit the design system here
  components/          # Header, Footer, Hero, cards, PublicationsList (+ filter island), …
  layouts/             # BaseLayout, PageLayout, EntryLayout
  pages/               # routes (index, publications, research, talks, teaching, cv, photos, news)
  assets/              # images optimized at build via astro:assets (figures, photos, profile)
public/                # CNAME, favicon, og.jpg, .nojekyll (served verbatim)
scripts/migrate-content.mjs  # one-time importer used to migrate the old Jekyll site
```

## Adding content

Each collection is a folder of Markdown files; the frontmatter fields are defined
and validated in `src/content.config.ts`. Examples:

- **Publication** — add `src/content/publications/<year>-<slug>.md` with `title`,
  `authors` (plain text; the owner's name "Kuan-Hao Chao" is auto-highlighted, keep
  `*`/`†` markers), `venue`, `date`, `type` (`journal` / `conference` / `preprint`),
  optional `doi`, `code`, `docs`, `slides`, `poster`, `video`, `news`, `bibtex`, and
  `featured: true` to surface it on the homepage.
- **Talk** — add to `src/content/presentations/` with `title`, `type`, `venue`,
  `startDate`, and optional `slides` / `poster` / `video` / `link`.
- **News** — add to `src/content/news/` with `title`, `date`, `category`; put the rich
  text (with links) in the Markdown body. The newest 6 appear on the homepage and the
  feed at `/rss.xml`.
- **Research area** — add to `src/content/research/`; the Markdown body becomes the
  detail page at `/research/<slug>/`.

PDFs and slides are linked from external storage (`storage.khchao.com`) rather than
committed to the repo.

Blog post PDFs are the exception: they are generated into `dist/posts/<slug>/<slug>.pdf`
from the built HTML during `npm run build` and are not committed.

## Deploy (GitHub Pages → khchao.com)

Pushing to `main` triggers `.github/workflows/deploy.yml`, which builds the site and
publishes it to GitHub Pages. The custom domain is set via `public/CNAME`
(`khchao.com`) and `site` in `astro.config.mjs`.

Push deployments deliberately run only the production build (including post PDFs),
then indexing, built-link, and static-security audits. Only Chromium's headless shell
is installed, for PDF printing. Type checks, unit tests, and interactive browser
audits do **not** delay pushes. Keep running `npm test` before every local commit,
and `npm run check`, `npm run build`, then `npm run audit:indexing` before submitting
route, asset, Markdown, or configuration changes.

The longer checks remain available on demand from the Actions **Run workflow** menu:

- **Comprehensive site audit (manual)** (`site-audit.yml`): types, unit/content tests,
  build/PDF/indexing, runtime regressions, browser smoke audits, and static audits.
- **Full game browser audit** (`game-audit.yml`): all twelve in-house games across
  desktop/phone and light/dark in Chromium/WebKit, plus Firefox smoke checks.

Neither audit runs on push or a schedule, nor can it deploy Pages. Run them when
needed, for example `gh workflow run site-audit.yml --ref main`.

**Weekly live site watch** (`live-watch.yml`) is the one scheduled job. Every Monday it runs
`npm run watch:live`, which reads the published site and fails if a page, a project docs site,
the genome browser's forwarding address or the chatbot stops answering, if the analytics token
goes missing, or if the HTTPS certificate or the domain is about to lapse. GitHub emails you when
it fails, and pauses the schedule after 60 days without activity in the repository.

For the fifteen-game listing and shared illustrated icons alone, run
`npm run audit:software` after a build (Chromium/WebKit at 320, 390, and 1440 px).
For the homepage's opening screen and its Diffusion background, run `npm run audit:hero` after a build.
For the small drawing beside each page's title, run `npm run audit:title-art` after a build.
For how the pages fit a phone (text and button sizes, how soon the content starts, nothing cut off),
run `npm run audit:phone` after a build.
For what a page downloads before anyone touches it, run `npm run audit:load` after a build.
For who is counted as a visitor, run `npm run audit:analytics` after a build.
For how the games start, end and take the keyboard, and whether each board fits the first screen,
run `npm run audit:game-controls` after a build.

### Visitor counts

Cloudflare Web Analytics counts visits to `khchao.com`; the numbers are in the Cloudflare
dashboard under **Web Analytics**. The token is `cloudflareAnalyticsToken` in `src/data/site.ts`,
and an empty string turns counting off. Open `https://khchao.com/#count-me-out` once in each
browser you use to leave your own visits out, and `#count-me-in` to undo it.

First-time setup on the new repository:

1. Create the GitHub repo and push this project to `main`.
2. **Settings → Pages → Source → GitHub Actions**.
3. **Settings → Pages → Custom domain → `khchao.com`**, then enable _Enforce HTTPS_.
4. Because a custom domain can only be attached to one Pages site at a time, first
   verify this site on its `*.github.io` URL, then **remove the `khchao.com` custom
   domain from the old `Kuanhao-Chao.github.io` repo** before binding it here. DNS does
   not need to change. HTTPS may take a few minutes to re-provision after the switch.
