'use strict';
/**
 * Скрапер JustJoin.it — прямий HTTPS API, без браузера.
 *
 * Раніше — React SPA (Playwright, infinite scroll, кілька окремих запитів
 * по ключових словах). /api/candidate-api/offers — той самий бекенд, що й
 * у RocketJobs.pl (candidate-api), тому й пагінація влаштована так само:
 * offset-курсор + itemsCount. Дає структуровані дані, недоступні через
 * HTML-скрапінг: requiredSkills/niceToHaveSkills окремо, experienceLevel,
 * isOpenToHireUkrainians, точну зарплату по валюті "original" (решта —
 * авто-конвертовані copies, не брати їх як джерело істини).
 */
const https  = require('https');
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE      = 'justjoin';
const BASE_URL    = 'https://justjoin.it';
const API_HOST    = 'justjoin.it';
const QA_CATEGORY = 'testing';
const PAGE_SIZE   = 100;

function fetchPage(from) {
  return new Promise((resolve, reject) => {
    // Параметр наступної сторінки — "from" (значення береться з meta.next.cursor попередньої
    // відповіді), а НЕ "cursor" — той API мовчки ігнорує й завжди повертає першу сторінку.
    const path = `/api/candidate-api/offers?categories=${QA_CATEGORY}&sortBy=publishedAt&orderBy=descending&itemsCount=${PAGE_SIZE}` +
      (from ? `&from=${from}` : '');
    https.get({
      hostname: API_HOST, path, method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
      },
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (err) { reject(new Error('JSON parse error: ' + data.slice(0, 150))); }
      });
    }).on('error', reject);
  });
}

// employmentTypes містить кілька валют — лише currencySource==='original' є реальним джерелом,
// решта авто-конвертовані копії (не брати їх як факт, курс може відрізнятись від нашого).
function salaryRawString(employmentTypes) {
  const orig = (employmentTypes || []).find(e => e.currencySource === 'original') || employmentTypes?.[0];
  if (!orig || !orig.from) return '';
  const range = orig.to && orig.to !== orig.from ? `${orig.from}–${orig.to}` : `${orig.from}`;
  return `${range} ${orig.currency}`;
}

function normalizeCoop(type) {
  const t = (type || '').toLowerCase();
  if (t === 'b2b') return 'B2B';
  if (t === 'permanent' || t === 'uop') return 'UoP';
  return 'Full-time';
}

function normalizeWorkType(workplaceType) {
  if (workplaceType === 'remote') return 'remote';
  if (workplaceType === 'hybrid') return 'hybrid';
  return 'onsite';
}

module.exports = async function scrapeJustJoin(page, opts = {}) {
  const jobs    = [];
  const titleKw = opts.titleMustMatch || null;

  let from    = null;
  let fetched = 0;
  let pageNum = 0;

  for (;;) {
    pageNum++;
    opts.onProgress?.(`API стор ${pageNum}`);
    let result;
    try {
      result = await fetchPage(from);
    } catch (err) {
      logger.error(SOURCE, `Fetch failed on page ${pageNum}`, { error: err.message });
      break;
    }

    const offers = result?.data || [];
    if (offers.length === 0) break;

    for (const o of offers) {
      if (!isTitleMatch(o.title, titleKw)) continue;
      const salRaw = salaryRawString(o.employmentTypes);
      jobs.push({
        source:        SOURCE,
        title:         o.title || '',
        url:           o.slug ? `${BASE_URL}/job-offer/${o.slug}` : '',
        company:       o.companyName || '',
        country:       'Poland',
        location:      o.workplaceType === 'remote' ? 'Remote / Poland' : (o.city || 'Poland'),
        salary:        salRaw,
        salaryParsed:  parseSalary(salRaw),
        workType:      normalizeWorkType(o.workplaceType),
        cooperation:   normalizeCoop((o.employmentTypes || []).find(e => e.currencySource === 'original')?.type),
        posted:        o.publishedAt ? o.publishedAt.slice(0, 10) : '',
        expires:       o.expiredAt ? o.expiredAt.slice(0, 10) : '',
        technologies:  [...(o.requiredSkills || []), ...(o.niceToHaveSkills || [])].map(s => s.name).filter(Boolean).slice(0, 12),
        description:   '',
        requirements:  '',
        searchKeyword: QA_CATEGORY,
        scrapedAt:     new Date().toISOString(),
      });
    }

    fetched += offers.length;
    const total = result?.meta?.totalItems ?? 0;
    logger.info(SOURCE, `Page ${pageNum}: +${offers.length} offers (${fetched}/${total} fetched)`);

    const nextFrom = result?.meta?.next?.cursor;
    if (nextFrom == null || fetched >= total) break;
    from = nextFrom;
  }

  logger.info(SOURCE, `Total JustJoin QA jobs: ${jobs.length}`);
  return jobs;
};
