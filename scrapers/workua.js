'use strict';
/**
 * Скрапер Work.ua — Найбільший портал вакансій в Україні.
 * Важливо для пошуку UA компаній що наймають закордон / remote.
 * URL: https://www.work.ua/jobs-qa/
 */
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE = 'workua';
const BASE   = 'https://www.work.ua';

const DEFAULT_URLS = [
  `${BASE}/jobs-qa/`,
  `${BASE}/jobs-qa+lead/`,
  `${BASE}/jobs/?q=manual+qa&sm=1`,
  `${BASE}/jobs/?q=%D1%82%D0%B5%D1%81%D1%82%D1%83%D0%B2%D0%B0%D0%BB%D1%8C%D0%BD%D0%B8%D0%BA`,
];

function buildUrls(opts) {
  if (opts.sourceOverrides?.workua) return opts.sourceOverrides.workua;
  // Work.ua category pages work reliably; keyword search (?q=...&sm=1) returns unrelated results
  return DEFAULT_URLS;
}

module.exports = async function scrapeWorkUa(page, opts = {}) {
  const jobs     = [];
  const seen     = new Set();
  const maxPages = opts.maxPages || 3;
  const titleKw  = opts.titleMustMatch || null;

  for (const baseUrl of buildUrls(opts)) {
    for (let p = 1; p <= maxPages; p++) {
      const url = p === 1 ? baseUrl : baseUrl + (baseUrl.includes('?') ? `&page=${p}` : `?page=${p}`);
      logger.info(SOURCE, `Page ${p}: ${url}`);

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(1500 + Math.random() * 500);

        const noResults = await page.$('.no-results, .b-vacancy-empty').catch(() => null);
        if (noResults) { logger.info(SOURCE, `No results for ${url}`); break; }

        const items = await page.$$eval('#pjax-job-list article.card, #pjax-job-list div.card, .vacancy-list article', cards =>
          cards.map(card => {
            const titleEl   = card.querySelector('h2 a, .vacancy-title a, h2.cut-single-line a');
            const companyEl = card.querySelector('.company-name a, .company span');
            // Стара селекторна спроба `span[class*="salary"]` ловила НЕ суму, а
            // сусідній "Після всіх відрахувань" (клас .js-salary-deduction-text
            // теж містить підрядок "salary") — сама сума лежить у span.strong-600
            // одразу ПІСЛЯ іконки з title="Зарплата" (live-перевірено на HTML
            // work.ua: <span class="glyphicon-hryvnia-fill" title="Зарплата">
            // <span class="strong-600">40 000 – 55 000 грн</span>...). Якщо іконки
            // немає — зарплата на картці справді не показана.
            const salaryIcon = card.querySelector('span.glyphicon-hryvnia-fill[title="Зарплата"]');
            const salaryAmountEl = salaryIcon?.nextElementSibling?.classList?.contains('strong-600')
              ? salaryIcon.nextElementSibling : null;
            const cityEl    = card.querySelector('.add-info span, .cities-label');
            const dateEl    = card.querySelector('.date-pub-item, time');
            const snippetEl = card.querySelector('.cut-text, .vacancy-description');

            const href = titleEl?.getAttribute('href') || '';
            return {
              title:   titleEl?.textContent?.trim() || '',
              url:     href.startsWith('http') ? href : href ? 'https://www.work.ua' + href : '',
              company: companyEl?.textContent?.trim() || '',
              salary:  salaryAmountEl?.textContent?.trim() || '',
              city:    cityEl?.textContent?.trim() || '',
              posted:  dateEl?.getAttribute('datetime') || dateEl?.textContent?.trim() || '',
              snippet: snippetEl?.textContent?.trim().slice(0, 300) || '',
            };
          }).filter(i => i.title && i.url)
        );

        if (items.length === 0) {
          logger.info(SOURCE, `No cards on page ${p}, stopping`);
          break;
        }

        let newCount = 0;
        for (const item of items) {
          const fullUrl = item.url;
          if (seen.has(fullUrl)) continue;
          if (!isTitleMatch(item.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${item.title}"`); continue; }
          seen.add(fullUrl);
          newCount++;

          const isRemote = (item.city + item.snippet).toLowerCase().includes('remote') ||
                           (item.city + item.snippet).toLowerCase().includes('дистан') ||
                           (item.city + item.snippet).toLowerCase().includes('віддален');
          jobs.push({
            source:        SOURCE,
            title:         item.title,
            url:           fullUrl,
            company:       item.company,
            country:       'Ukraine',
            location:      item.city || 'Ukraine',
            salary:        item.salary,
            salaryParsed:  parseSalary(item.salary),
            workType:      isRemote ? 'remote' : 'hybrid',
            cooperation:   'Full-time',
            posted:        item.posted,
            expires:       '',
            technologies:  [],
            description:   item.snippet,
            requirements:  '',
            searchKeyword: new URL(url).pathname.replace(/\//g, '') || 'qa',
            scrapedAt:     new Date().toISOString(),
          });
        }

        logger.info(SOURCE, `+${newCount} new QA (${items.length} total)`);
        if (newCount === 0 && p > 1) break;
      } catch (err) {
        logger.error(SOURCE, `Error page ${p}: ${err.message}`);
        break;
      }
    }
  }

  logger.info(SOURCE, `Total Work.ua QA jobs: ${jobs.length}`);
  return jobs;
};
