'use strict';
/**
 * Скрапер Ministry of Testing (ministryoftesting.com/jobs) — нішева QA-спільнота.
 * Прямий HTTPS-запит, без браузера: сторінка сервер-рендерена (Rails/Turbo),
 * жодного бот-захисту не виявлено.
 *
 * ВАЖЛИВО (чесно про обмеження джерела — знайдено при дослідженні):
 *  - Дуже малий обсяг: сторінка показує ~8 вакансій одночасно, пагінації немає
 *    (перевірено ?page=2 — 0 результатів). Це нішева дошка, не масовий job-борд.
 *  - Назви компанії в списку немає взагалі (тільки заголовок, локація, дата) —
 *    сторінка вакансії робить зовнішній редирект (302), тому не витягуємо звідти.
 *  - Дата публікації часто без року ("17 Sep") — дописуємо поточний рік,
 *    інакше не спрацює кольоровий індикатор "днів тому" в звіті.
 */
const https  = require('https');
const zlib   = require('zlib');
const logger = require('../utils/logger');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE   = 'ministryoftesting';
const BASE_URL = 'https://www.ministryoftesting.com';
const JOBS_URL = `${BASE_URL}/jobs`;

function fetchHtml() {
  return new Promise((resolve, reject) => {
    https.get(JOBS_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html',
        'Accept-Encoding': 'gzip',
      },
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try {
          const buf = Buffer.concat(chunks);
          const raw = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(buf) : buf;
          resolve(raw.toString('utf8'));
        } catch (err) { reject(err); }
      });
    }).on('error', reject);
  });
}

function decodeEntities(s) {
  return (s || '')
    .replace(/&amp;/g, '&').replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .trim();
}

// "17 Sep" → "17 Sep 2026" (поточний рік), якщо року немає — інакше дата не розпізнається далі.
function normalizePosted(raw) {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/\d{4}/.test(s)) return s;
  return `${s} ${new Date().getFullYear()}`;
}

function parseCards(html) {
  const cards = [];
  const cardRegex = /<div class="card-body position-relative">([\s\S]*?)<\/div>\s*<\/div>\s*<div class="card-footer[\s\S]*?<div class="published[^>]*>\s*([^<]*)</g;
  let m;
  while ((m = cardRegex.exec(html)) !== null) {
    const block = m[1];
    const linkMatch  = block.match(/<a[^>]*class="stretched-link[^"]*"[^>]*href="(\/jobs\/[^"]+)"[^>]*>([^<]*)<\/a>/);
    const summaryMatch = block.match(/<div class="summary">\s*([^<]*)</);
    if (!linkMatch) continue;
    cards.push({
      href:     linkMatch[1],
      title:    decodeEntities(linkMatch[2]),
      location: decodeEntities(summaryMatch?.[1] || ''),
      posted:   decodeEntities(m[2] || ''),
    });
  }
  return cards;
}

module.exports = async function scrapeMinistryOfTesting(page, opts = {}) {
  const jobs    = [];
  const titleKw = opts.titleMustMatch || null;
  opts.onProgress?.('ministryoftesting.com/jobs...');

  let html;
  try {
    html = await fetchHtml();
  } catch (err) {
    logger.error(SOURCE, 'Fetch failed', { error: err.message });
    return jobs;
  }

  const cards = parseCards(html);
  logger.info(SOURCE, `Fetched ${cards.length} job cards`);

  for (const c of cards) {
    if (!c.title || !c.href) continue;
    if (!isTitleMatch(c.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${c.title}"`); continue; }
    jobs.push({
      source:        SOURCE,
      title:         c.title,
      url:           `${BASE_URL}${c.href}`,
      company:       '', // недоступно в списку цього джерела
      country:       c.location || '',
      location:      c.location || '',
      salary:        '',
      salaryParsed:  null,
      workType:      '',
      cooperation:   'Full-time',
      posted:        normalizePosted(c.posted),
      expires:       '',
      technologies:  [],
      description:   '',
      requirements:  '',
      searchKeyword: 'testing',
      scrapedAt:     new Date().toISOString(),
    });
  }

  logger.info(SOURCE, `Total Ministry of Testing QA jobs: ${jobs.length}`);
  return jobs;
};
