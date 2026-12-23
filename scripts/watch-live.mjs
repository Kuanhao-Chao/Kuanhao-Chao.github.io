#!/usr/bin/env node
/**
 * Is khchao.com still up, and is anything about to lapse? `npm run watch:live`.
 *
 * live-watch.yml runs this every week, and GitHub emails the owner when it fails. It reads the public
 * site the way a visitor would and changes nothing. Node built-ins only, so the job installs nothing.
 *
 * WATCH_SITE points it at another address, which is how to see it fail.
 */
import { readFileSync } from 'node:fs';
import { connect } from 'node:tls';
import { fileURLToPath } from 'node:url';

const SITE = process.env.WATCH_SITE ?? 'https://khchao.com';
const DOMAIN = 'khchao.com';
const BROWSER = 'https://ccb.jhu.edu/openspliceai/genome/';
const CHATBOT = 'https://khchao-ask.khchao.workers.dev';
// Project repositories that publish their own documentation under this domain.
const PROJECT_SITES = ['OpenSpliceAI', 'LiftOn', 'splam', 'shorkie', 'gffbase'];
// Let's Encrypt certificates renew with about 30 days left, the domain with about 15.
const CERTIFICATE_DAYS = 21;
const DOMAIN_DAYS = 12;

export const locations = (xml) =>
  [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(([, url]) => url.replaceAll('&amp;', '&'));

export function daysLeft(date, now = Date.now()) {
  const days = Math.floor((Date.parse(date) - now) / 86_400_000);
  if (Number.isNaN(days)) throw new Error(`unreadable date: ${date}`);
  return days;
}

export function registrationExpiry(record) {
  const event = record.events?.find(({ eventAction }) => eventAction === 'expiration');
  if (!event) throw new Error('no expiration date in the registry record');
  return event.eventDate;
}

/** The words of a streamed reply, without the frames around them. */
export function chatText(stream) {
  let text = '';
  for (const line of stream.split('\n')) {
    if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
    text += JSON.parse(line.slice(5)).choices?.[0]?.delta?.content ?? '';
  }
  return text;
}

export function analyticsToken(source) {
  const match = source.match(/export const cloudflareAnalyticsToken = '([^']*)'/);
  if (!match) throw new Error('cloudflareAnalyticsToken is missing from src/data/site.ts');
  return match[1];
}

/** Every check runs and is tried twice, so one dropped connection does not send an email. */
export function runChecks(checks, { retryDelay = 15_000 } = {}) {
  return Promise.all(
    checks.map(async ([name, check]) => {
      try {
        return { name, ok: true, detail: await check() };
      } catch {
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
      }
      try {
        return { name, ok: true, detail: await check() };
      } catch (error) {
        return { name, ok: false, detail: error.cause?.message ?? error.message };
      }
    })
  );
}

async function get(url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), ...options });
  const body = await response.text();
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return body;
}

async function page(url) {
  const html = await get(url);
  if (!/<html[\s>]/i.test(html)) throw new Error(`${url} is not a page`);
  return html;
}

async function everyPage() {
  const [index] = locations(await get(`${SITE}/sitemap-index.xml`));
  if (!index) throw new Error('the sitemap index is empty');
  const urls = locations(await get(index));
  if (urls.length < 100) throw new Error(`the sitemap lists only ${urls.length} pages`);
  const queue = [...urls];
  const failed = [];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let url = queue.pop(); url; url = queue.pop()) {
        await page(url).catch((error) => failed.push(error.message));
      }
    })
  );
  if (failed.length)
    throw new Error(`${failed.length} of ${urls.length} failed: ${failed.slice(0, 5).join('; ')}`);
  return `${urls.length} pages load`;
}

async function browserMove() {
  if (!(await page(`${SITE}/OpenSpliceAI/genome/`)).includes(BROWSER))
    throw new Error('the old genome browser address no longer forwards to CCB');
  if (!(await page(BROWSER)).includes('OpenSpliceAI'))
    throw new Error(`${BROWSER} is not the browser`);
  return 'old address forwards, CCB answers';
}

async function chatbot() {
  const text = chatText(
    await get(CHATBOT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${DOMAIN}` },
      body: JSON.stringify({
        question: 'What does Kuan-Hao Chao work on?',
        context: 'Kuan-Hao Chao is a scientist who works on computational genomics.',
      }),
    })
  );
  if (!text.trim()) throw new Error('the chatbot replied with nothing');
  return `replied with ${text.trim().length} characters`;
}

async function analytics() {
  const token = analyticsToken(
    readFileSync(new URL('../src/data/site.ts', import.meta.url), 'utf8')
  );
  if (!token) return 'not set up, nothing to check';
  if (!(await page(`${SITE}/`)).includes(token))
    throw new Error('the homepage no longer carries the analytics token');
  return 'token is on the homepage';
}

function certificate() {
  const { hostname } = new URL(SITE);
  return new Promise((resolve, reject) => {
    const socket = connect(
      { host: hostname, port: 443, servername: hostname, timeout: 15_000 },
      () => {
        const { valid_to: until } = socket.getPeerCertificate();
        socket.end();
        try {
          const days = daysLeft(until);
          if (days <= CERTIFICATE_DAYS)
            throw new Error(`the HTTPS certificate ends in ${days} days`);
          resolve(`${days} days left`);
        } catch (error) {
          reject(error);
        }
      }
    );
    socket.on('error', reject);
    socket.on('timeout', () => socket.destroy(new Error('the HTTPS connection timed out')));
  });
}

async function domain() {
  const record = JSON.parse(await get(`https://rdap.verisign.com/com/v1/domain/${DOMAIN}`));
  const days = daysLeft(registrationExpiry(record));
  if (days <= DOMAIN_DAYS)
    throw new Error(`${DOMAIN} expires in ${days} days: check that it renewed at Squarespace`);
  return `${days} days left`;
}

async function main() {
  const results = await runChecks([
    ['Pages', everyPage],
    ...PROJECT_SITES.map((name) => [
      `${name} docs`,
      async () => (await page(`${SITE}/${name}/`), 'loads'),
    ]),
    ['Genome browser', browserMove],
    ['Chatbot', chatbot],
    ['Analytics', analytics],
    ['HTTPS certificate', certificate],
    ['Domain', domain],
  ]);
  for (const { name, ok, detail } of results)
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
  const failed = results.filter(({ ok }) => !ok).length;
  console.log(
    failed
      ? `Live watch failed ${failed} of ${results.length} checks.`
      : `Live watch passed ${results.length} checks.`
  );
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
