import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  analyticsToken,
  chatText,
  daysLeft,
  locations,
  registrationExpiry,
  runChecks,
} from '../watch-live.mjs';

test('sitemap addresses are read in order and unescaped', () => {
  assert.deepEqual(
    locations(
      '<urlset><url><loc>https://a.b/</loc></url><url><loc> https://a.b/?x=1&amp;y=2 </loc></url></urlset>'
    ),
    ['https://a.b/', 'https://a.b/?x=1&y=2']
  );
  assert.deepEqual(locations('<html>Not found</html>'), []);
});

test('days left are whole days, and an unreadable date is never "plenty"', () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  assert.equal(daysLeft('2027-01-12T18:47:22Z', now), 21);
  assert.equal(daysLeft('Mar 18 00:00:00 2027 GMT', now), 86);
  assert.equal(daysLeft('2026-12-20T00:00:00Z', now), -2);
  assert.throws(() => daysLeft(undefined, now), /unreadable date/);
});

test('the registration date comes from the expiration event', () => {
  const record = {
    events: [
      { eventAction: 'last changed', eventDate: '2025-12-28T19:42:23Z' },
      { eventAction: 'expiration', eventDate: '2027-01-12T18:47:22Z' },
    ],
  };
  assert.equal(registrationExpiry(record), '2027-01-12T18:47:22Z');
  assert.throws(() => registrationExpiry({ events: [] }), /no expiration date/);
});

test('a chatbot reply is the words it streamed, not the frames around them', () => {
  const frame = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`;
  assert.equal(
    chatText([frame(''), '', frame('Kuan'), frame('-Hao'), 'data: [DONE]'].join('\n')),
    'Kuan-Hao'
  );
  // A stream that opens and never says anything is the failure this check exists to catch.
  assert.equal(chatText([frame(''), 'data: [DONE]'].join('\n')), '');
  assert.equal(chatText('{"error":"model unavailable"}'), '');
});

test('the token is read from the one place the site reads it', () => {
  const source = readFileSync(new URL('../../src/data/site.ts', import.meta.url), 'utf8');
  assert.match(source, /export const cloudflareAnalyticsToken = '[0-9a-f]*';/);
  assert.equal(analyticsToken("export const cloudflareAnalyticsToken = 'abc123';"), 'abc123');
  assert.equal(analyticsToken("export const cloudflareAnalyticsToken = '';"), '');
  assert.throws(() => analyticsToken('nothing here'), /cloudflareAnalyticsToken/);
});

test('a failed check is tried once more, then reported, and never hides the others', async () => {
  const calls = { flaky: 0, broken: 0 };
  const results = await runChecks(
    [
      [
        'flaky',
        async () => {
          if (++calls.flaky === 1) throw new Error('reset');
          return 'fine';
        },
      ],
      [
        'broken',
        async () => {
          calls.broken += 1;
          throw new Error('HTTP 404');
        },
      ],
      ['good', async () => 'ok'],
    ],
    { retryDelay: 0 }
  );
  assert.deepEqual(calls, { flaky: 2, broken: 2 });
  assert.deepEqual(results, [
    { name: 'flaky', ok: true, detail: 'fine' },
    { name: 'broken', ok: false, detail: 'HTTP 404' },
    { name: 'good', ok: true, detail: 'ok' },
  ]);
});
