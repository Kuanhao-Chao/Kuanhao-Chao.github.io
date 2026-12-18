import { describe, expect, it } from 'vitest';
import {
  careerPageLastModified,
  isIsoDateTimeWithOffset,
  profileDateModifiedFor,
  profileModifiedAt,
} from '../data/indexingDates.mjs';

// Google's ProfilePage rich result types `dateModified` as a DateTime — "the date and time …
// in ISO 8601" — and Search Console reported /cv/ as "Invalid datetime value for
// dateModified" when it shipped the date-only "2026-12-10". schema.org allows a bare Date, so
// the stricter rule is Google's, and only these profile values are held to it.
describe('isIsoDateTimeWithOffset', () => {
  it.each([
    '2026-12-10T13:50:00Z',
    '2026-12-10T13:50Z',
    '2026-12-10T13:50:00.123Z',
    '2026-12-10T05:50:00-08:00',
    '2026-12-10T19:20:00+05:30',
    '2028-02-29T00:00:00Z',
    '2026-12-31T23:59:59+14:00',
  ])('accepts %s', (value) => {
    expect(isIsoDateTimeWithOffset(value)).toBe(true);
  });

  it.each([
    ['2026-12-10', 'date only — the value Search Console rejected'],
    ['2026-12-10T13:50:00', 'no offset'],
    ['2026-02-30T00:00:00Z', 'Feb 30 (Date.parse rolls it over to Mar 2)'],
    ['2026-02-29T00:00:00Z', 'Feb 29 in a non-leap year'],
    ['2100-02-29T00:00:00Z', 'century non-leap year'],
    ['2026-04-31T00:00:00Z', 'Apr 31'],
    ['2026-13-01T00:00:00Z', 'month 13'],
    ['2026-00-10T00:00:00Z', 'month 0'],
    ['2026-12-00T00:00:00Z', 'day 0'],
    ['2026-12-10T24:00:00Z', 'hour 24'],
    ['2026-12-10T13:60:00Z', 'minute 60'],
    ['2026-12-10T13:50:60Z', 'second 60'],
    ['2026-12-10T13:50:00+15:00', 'offset past +14:00'],
    ['2026-12-10T13:50:00+05:60', 'offset minute 60'],
    ['2026-12-10T13:50:00z', 'lowercase z'],
    ['2026-12-10 13:50:00Z', 'space separator'],
    ['2026-12-10T13:50:00+0500', 'offset without a colon'],
    [' 2026-12-10T13:50:00Z', 'leading space'],
    ['', 'empty string'],
  ])('rejects %s (%s)', (value) => {
    expect(isIsoDateTimeWithOffset(value)).toBe(false);
  });

  it.each([undefined, null, 1796910600000, new Date('2026-12-10T13:50:00Z')])(
    'rejects the non-string %s',
    (value) => {
      expect(isIsoDateTimeWithOffset(value)).toBe(false);
    },
  );
});

describe('profileDateModifiedFor', () => {
  it('gives the homepage and /cv/ the one shared profile datetime', () => {
    expect(profileDateModifiedFor('/')).toBe(profileModifiedAt);
    expect(profileDateModifiedFor('/cv/')).toBe(profileModifiedAt);
  });

  it('keeps the sitemap and the JSON-LD on the same value for /cv/', () => {
    // One fact, one place: the sitemap lastmod reads this map too.
    expect(careerPageLastModified.get('/cv/')).toBe(profileModifiedAt);
  });

  it('falls back to the profile datetime for a path the map does not list', () => {
    expect(profileDateModifiedFor('/some-future-profile/')).toBe(profileModifiedAt);
  });

  it('only ever returns values Google accepts as a ProfilePage DateTime', () => {
    expect(isIsoDateTimeWithOffset(profileModifiedAt)).toBe(true);
    expect(isIsoDateTimeWithOffset(profileDateModifiedFor('/cv/'))).toBe(true);
  });

  it('throws at build time on a date-only value, naming the path, the value and the file', () => {
    const dates = new Map([['/cv/', '2026-12-10']]);
    expect(() => profileDateModifiedFor('/cv/', dates)).toThrow(/\/cv\//);
    expect(() => profileDateModifiedFor('/cv/', dates)).toThrow(/2026-12-10/);
    expect(() => profileDateModifiedFor('/cv/', dates)).toThrow(/indexingDates\.mjs/);
  });
});
