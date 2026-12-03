'use strict';
/**
 * Скрапер NoFlufJobs.com — прямий HTTPS API, без браузера.
 *
 * Раніше сканував HTML-сторінки (/pl/praca/..., /pl/testowanie-qa) через
 * Playwright — CloudFront віддавав 403 "ERROR: The request could not be
 * satisfied" саме для headless Chromium (TLS/бот-фінгерпринт), тоді як
 * звичайний HTTPS-запит той самий CloudFront пропускає без проблем.
 *
 * /api/posting віддає ВЕСЬ каталог вакансій одним запитом (з gzip — ~2-3MB
 * замість 136MB без стиснення), фільтруємо локально по category==='testing' —
 * той самий підхід, що вже використовує solidjobs.js (RSS усіх вакансій +
 * локальний фільтр), тільки тут дані структуровані (JSON), а не RSS/XML.
 */
const https  = require('https');
const zlib   = require('zlib');
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE   = 'nofluffjobs';
const BASE_URL = 'https://nofluffjobs.com';
const API_URL  = `${BASE_URL}/api/posting`;
const QA_CATEGORY = 'testing';

function fetchPostings() {
  return new Promise((resolve, reject) => {
    https.get(API_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
      },
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try {
          const buf = Buffer.concat(chunks);
          const raw = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(buf) : buf;
          resolve(JSON.parse(raw.toString('utf8')));
        } catch (err) { reject(err); }
      });
    }).on('error', reject);
  });
}

// salary: { from, to, type, currency, period: 'Hour'|'Month'|'Year', disclosedAt }
function salaryRawString(salary) {
  if (!salary || salary.disclosedAt !== 'VISIBLE' || !salary.from) return '';
  let { from, to, currency, period } = salary;
  if (period === 'Year') { from = Math.round(from / 12); to = Math.round((to || from) / 12); }
  const range = to && to !== from ? `${from}–${to}` : `${from}`;
  return period === 'Hour' ? `${range} ${currency}/godz.` : `${range} ${currency}`;
}

function normalizeCoop(type) {
  const t = (type || '').toLowerCase();
  if (t === 'b2b') return 'B2B';
  if (t === 'permanent' || t === 'uop') return 'UoP';
  return 'Full-time';
}

module.exports = async function scrapeNoFlufJobs(page, opts = {}) {
  const jobs    = [];
  const titleKw = opts.titleMustMatch || null;
  opts.onProgress?.('API: /api/posting (весь каталог, gzip)...');

  let data;
  try {
    data = await fetchPostings();
  } catch (err) {
    logger.error(SOURCE, 'Fetch failed', { error: err.message });
    return jobs;
  }

  const postings = data?.postings || [];
  logger.info(SOURCE, `Fetched ${postings.length} total postings from /api/posting`);

  for (const p of postings) {
    if (p.category !== QA_CATEGORY) continue;
    if (!isTitleMatch(p.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${p.title}"`); continue; }

    const place   = p.location?.places?.[0];
    const salRaw  = salaryRawString(p.salary);
    // location.fullyRemote (вкладене) — авторитетне; верхньорівневе p.fullyRemote
    // у деяких записах застаріле й не збігається (напр. місто="Remote", але fullyRemote:false).
    const isRemote = !!p.location?.fullyRemote || (place?.city || '').toLowerCase() === 'remote';

    jobs.push({
      source:        SOURCE,
      title:         p.title || '',
      url:           p.url ? `${BASE_URL}/pl/job/${p.url}` : '',
      company:       p.name || '',
      country:       'Poland',
      location:      isRemote ? 'Remote / Poland' : (place?.city || 'Poland'),
      salary:        salRaw,
      salaryParsed:  parseSalary(salRaw),
      workType:      isRemote ? 'remote' : 'hybrid',
      cooperation:   normalizeCoop(p.salary?.type),
      posted:        p.posted ? new Date(p.posted).toISOString().slice(0, 10) : '',
      expires:       '',
      technologies:  p.technology ? [p.technology] : [],
      description:   '',
      requirements:  '',
      searchKeyword: QA_CATEGORY,
      scrapedAt:     new Date().toISOString(),
    });
  }

  logger.info(SOURCE, `Total NoFlufJobs QA jobs: ${jobs.length} (category=${QA_CATEGORY} з ${postings.length} усіх)`);
  return jobs;
};
