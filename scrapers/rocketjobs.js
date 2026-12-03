'use strict';
/**
 * Скрапер RocketJobs.pl — прямий HTTPS API, без браузера
 */
const https  = require('https');
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE   = 'rocketjobs';
const BASE_URL = 'https://rocketjobs.pl';
const API_HOST = 'rocketjobs.pl';

const DEFAULT_KEYWORDS = ['tester', 'qa engineer', 'quality assurance', 'inżynier testów'];

function fetchAPI(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: API_HOST, path, method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Referer': 'https://rocketjobs.pl/oferty-pracy',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        'Origin': 'https://rocketjobs.pl',
      },
    };
    const req = https.request(options, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('JSON parse error: ' + data.slice(0, 100))); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function fetchPage(keyword, from) {
  const encoded = encodeURIComponent(keyword);
  const path = `/api/candidate-api/offers?from=${from}&itemsCount=100&keywords=${encoded}&keywordType=any&orderBy=descending&sortBy=match`;
  return fetchAPI(path);
}

module.exports = async function scrapeRocketJobs(page, opts = {}) {
  logger.info(SOURCE, 'Fetching via HTTPS API...');
  const jobs     = [];
  const seen     = new Set();
  const keywords = opts.sourceOverrides?.rocketjobs || opts.keywords || DEFAULT_KEYWORDS;
  const titleKw  = opts.titleMustMatch || null;

  for (const keyword of keywords) {
    opts.onProgress?.(`"${keyword}"`);
    logger.info(SOURCE, `Keyword: "${keyword}"`);
    try {
      const result = await fetchPage(keyword, 0);
      if (!result || typeof result !== 'object') {
        logger.error(SOURCE, `Invalid response for "${keyword}"`);
        continue;
      }
      if (result.error || (result.statusCode >= 400)) {
        logger.error(SOURCE, `API error for "${keyword}": ${JSON.stringify(result).slice(0, 100)}`);
        continue;
      }

      const allItems = result.data || [];
      const total    = result.meta?.totalItems || allItems.length;
      logger.info(SOURCE, `  "${keyword}": ${allItems.length}/${total}`);

      // Догружаємо всі сторінки якщо є більше результатів
      const pageSize = 100;
      let offset = pageSize;
      while (allItems.length < total && offset < total) {
        const nextPage = await fetchPage(keyword, offset).catch(() => null);
        if (!nextPage?.data?.length) break;
        allItems.push(...nextPage.data);
        offset += pageSize;
        logger.debug(SOURCE, `  "${keyword}": loaded ${allItems.length}/${total}`);
      }

      let newCount = 0;
      for (const item of allItems) {
        const url = `${BASE_URL}/oferta-pracy/${item.slug}`;
        if (seen.has(url) || !isTitleMatch(item.title, titleKw)) continue;
        seen.add(url);
        newCount++;
        const salary   = extractSalary(item.employmentTypes);
        jobs.push({
          source:        SOURCE,
          title:         item.title,
          url,
          company:       item.companyName || '',
          country:       'Poland',
          location:      extractLocation(item),
          salary:        salary.raw,
          salaryParsed:  parseSalary(salary.raw),
          workType:      normalizeWorkplace(item.workplaceType),
          cooperation:   salary.coop,
          posted:        item.publishedAt ? item.publishedAt.slice(0, 10) : '',
          expires:       item.expiredAt   ? item.expiredAt.slice(0, 10)   : '',
          technologies:  [...(item.requiredSkills || []), ...(item.niceToHaveSkills || [])].slice(0, 8),
          description:   '',
          requirements:  '',
          searchKeyword: keyword,
          scrapedAt:     new Date().toISOString(),
        });
      }
      logger.info(SOURCE, `  +${newCount} new QA for "${keyword}"`);
    } catch (err) {
      logger.error(SOURCE, `Error for "${keyword}": ${err.message}`);
    }
  }

  logger.info(SOURCE, `Total RocketJobs QA jobs: ${jobs.length}`);
  return jobs;
};

function extractSalary(employmentTypes) {
  if (!employmentTypes?.length) return { raw: '', coop: 'Full-time' };
  for (const et of employmentTypes) {
    if (et.salaryFrom || et.salaryTo) {
      const from   = et.salaryFrom ? Math.round(et.salaryFrom) : '';
      const to     = et.salaryTo   ? Math.round(et.salaryTo)   : '';
      const cur    = et.currency || 'PLN';
      const raw    = from && to ? `${from}–${to} ${cur}` : `${from || to} ${cur}`;
      const typeUp = (et.type || '').toUpperCase();
      const coop   = typeUp === 'B2B' ? 'B2B' : typeUp === 'PERMANENT' ? 'UoP' : et.type || 'Full-time';
      return { raw, coop };
    }
  }
  const typeUp = (employmentTypes[0]?.type || '').toUpperCase();
  return { raw: '', coop: typeUp === 'B2B' ? 'B2B' : typeUp === 'PERMANENT' ? 'UoP' : 'Full-time' };
}

function extractLocation(item) {
  if (item.workplaceType === 'REMOTE') return 'Remote / Poland';
  if (item.city) return item.city;
  if (item.locations?.length) return item.locations[0].city || 'Poland';
  return 'Poland';
}

function normalizeWorkplace(type) {
  const t = (type || '').toUpperCase();
  if (t === 'REMOTE')        return 'remote';
  if (t === 'HYBRID')        return 'hybrid';
  if (t === 'PARTLY_REMOTE') return 'hybrid';
  return 'onsite';
}
