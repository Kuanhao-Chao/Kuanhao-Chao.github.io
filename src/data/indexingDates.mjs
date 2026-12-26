/**
 * Dates of significant edits to the career pages, recorded in UTC.
 *
 * `profileModifiedAt` is the `dateModified` of the ProfilePage JSON-LD on `/` and `/cv/`.
 * Google's ProfilePage rich result types that field as a DateTime — date, time AND offset —
 * and Search Console reported /cv/ as "Invalid datetime value for dateModified" while it
 * shipped the date-only "2026-12-10" (schema.org allows a bare Date; Google does not, here).
 * So a profile page's value must pass `isIsoDateTimeWithOffset`, and `profileDateModifiedFor`
 * throws at build time when it does not. Every other entry below feeds only the sitemap's
 * `lastmod`, where a date-only value is valid.
 */
export const profileModifiedAt = '2026-12-10T13:50:00Z';

export const careerPageLastModified = new Map([
  ['/', profileModifiedAt],
  // The CV shares the profile datetime by reference, so its sitemap lastmod and its
  // ProfilePage dateModified are one fact and cannot drift apart. A CV-only edit gets its
  // own full datetime (with Z or an offset) here — never a `modifiedTime` prop on the page.
  ['/cv/', profileModifiedAt],
  ['/news/', '2026-12-09'],
  ['/terminal/', '2026-12-09'],
]);

const ISO_DATETIME_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

/**
 * True for an ISO 8601 datetime with an explicit offset — `YYYY-MM-DDThh:mm[:ss[.f]]` plus `Z`
 * or `±hh:mm` — that names a real calendar instant. Deliberately not `Date.parse`, which
 * accepts the date-only "2026-12-10" (the exact value Google rejected) and silently rolls
 * "2026-02-30T00:00:00Z" over to March 2.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isIsoDateTimeWithOffset(value) {
  if (typeof value !== 'string') return false;
  const m = ISO_DATETIME_WITH_OFFSET.exec(value);
  if (!m) return false;
  const [year, month, day, hour, minute] = m.slice(1, 6).map(Number);
  const second = m[6] === undefined ? 0 : Number(m[6]);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (daysInMonth === undefined || day < 1 || day > daysInMonth) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (m[7] !== undefined) {
    const offsetMinutes = Number(m[7]) * 60 + Number(m[8]);
    if (Number(m[8]) > 59 || offsetMinutes > 14 * 60) return false;
  }
  return true;
}

/**
 * The ProfilePage `dateModified` for a page path: its entry in `careerPageLastModified`, else
 * `profileModifiedAt`. Throws — failing the build — when the value is not a full datetime with
 * an offset, because Google reports anything less as an invalid datetime.
 * @param {string} pathname
 * @param {Map<string, string>} [dates]
 * @returns {string}
 */
export function profileDateModifiedFor(pathname, dates = careerPageLastModified) {
  const value = dates.get(pathname) ?? profileModifiedAt;
  if (!isIsoDateTimeWithOffset(value)) {
    throw new Error(
      `ProfilePage dateModified for ${pathname} is ${JSON.stringify(value)}, but Google requires ` +
        'a full ISO 8601 datetime with Z or an offset (e.g. 2026-12-10T13:50:00Z). ' +
        'Set it in src/data/indexingDates.mjs.',
    );
  }
  return value;
}

/** Substantive edits to pages outside the dated content collections. */
export const pageLastModified = new Map([
  ...careerPageLastModified,
  ['/publications/', '2026-12-09'],
  ['/research/', '2026-12-09'],
  ['/research/splice-sites/', '2026-12-09'],
  ['/research/gene-expression/', '2026-12-09'],
  ['/research/genome-annotation/', '2026-12-09'],
  ['/research/genome-assembly/', '2026-12-09'],
  ['/research/pangenome-indexing/', '2026-12-09'],
  ['/posts/', '2026-12-09'],
  ['/software/', '2026-12-09'],
  ['/teaching/', '2026-12-09'],
  ['/talks/', '2026-12-09'],
  ['/projects/', '2026-12-09'],
  ['/fun-lab/', '2026-12-09'],
  ['/chromatin/', '2026-12-09'],
  ['/sonic-genome/', '2026-12-09'],
  ['/lab/', '2026-12-09'],
  ['/shorkie-lab/', '2026-12-09'],
  ['/shorkie-lab/genome/', '2026-12-09'],
  ['/shorkie-lab/shorkie/', '2026-12-09'],
  ['/shorkie-lab/shorkie_lm/', '2026-12-09'],
  ['/shorkie-lab/attention/', '2026-12-09'],
  ['/nn-lab/', '2026-12-09'],
  ['/nn-lab/mamba/', '2026-12-09'],
  ['/nn-lab/transformer/', '2026-12-09'],
  ['/algorithms/', '2026-12-09'],
  ['/algorithms/debruijn/', '2026-12-09'],
  ['/algorithms/duel/', '2026-12-09'],
  ['/algorithms/fm-index/', '2026-12-09'],
  ['/algorithms/ghmm/', '2026-12-09'],
  ['/algorithms/gwas/', '2026-12-09'],
  ['/algorithms/ism/', '2026-12-09'],
  ['/algorithms/minimap2/', '2026-12-09'],
  ['/algorithms/pairwise/', '2026-12-09'],
  ['/algorithms/phmm/', '2026-12-09'],
  ['/algorithms/string-graph/', '2026-12-09'],
  ['/algorithms/wfa/', '2026-12-09'],
  ['/papers/', '2026-12-09'],
  ['/papers/alphagenome/', '2026-12-09'],
  ['/papers/alphamissense/', '2026-12-09'],
  ['/papers/borzoi/', '2026-12-09'],
  ['/papers/borzoi-finemapped/', '2026-12-09'],
  ['/papers/borzoi-peft/', '2026-12-09'],
  ['/papers/borzoi-prime/', '2026-12-09'],
  ['/papers/decima/', '2026-12-09'],
  ['/papers/deepvariant/', '2026-12-09'],
  ['/papers/encode/', '2026-12-09'],
  ['/papers/gears/', '2026-12-09'],
  ['/papers/gpnstar/', '2026-12-09'],
  ['/papers/gtex/', '2026-12-09'],
  ['/papers/nucleotide-transformer/', '2026-12-09'],
  ['/papers/nucleotide-transformer-v3/', '2026-12-09'],
  ['/papers/scooby/', '2026-12-09'],
  ['/papers/traitgym/', '2026-12-09'],
  ['/papers/zoonomia/', '2026-12-09'],
  ['/papers/zoonomia-constraint/', '2026-12-09'],
  ['/deep_dives/', '2026-12-09'],
  ['/games/100-floor-descent/', '2026-12-09'],
  ['/games/2048/', '2026-10-13'],
  ['/games/bay-route/', '2026-10-13'],
  ['/games/chinese-chess/', '2026-12-09'],
  ['/games/crispr-commander/', '2026-12-25'],
  ['/games/dino-run/', '2026-12-24'],
  ['/games/genome-jumper/', '2026-12-24'],
  ['/games/jetpack-joyride/', '2026-12-23'],
  ['/games/little-light-below/', '2026-12-03'],
  ['/games/little-light-below/privacy/', '2026-12-09'],
  ['/games/little-light-below/support/', '2026-10-28'],
  ['/games/minesweeper/', '2026-10-13'],
  ['/games/phage-defense/', '2026-12-25'],
  ['/games/proofreader-classic/', '2026-12-23'],
  ['/games/proofreader/', '2026-12-25'],
  ['/games/snake/', '2026-12-23'],
  ['/games/tetris/', '2026-12-25'],
]);
