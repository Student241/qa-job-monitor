'use strict';
/**
 * Скрапер DOU.ua (jobs.dou.ua)
 * Категорія QA + keyword search. SDET/automation keywords видалені навмисно.
 */
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE = 'dou';
const BASE   = 'https://jobs.dou.ua';

const DEFAULT_URLS = [
  `${BASE}/vacancies/?category=QA&remote`,
  `${BASE}/vacancies/?category=QA&exp=3-5&remote`,
  `${BASE}/vacancies/?category=QA&exp=5plus&remote`,
  `${BASE}/vacancies/?search=QA+Engineer&remote`,
  `${BASE}/vacancies/?search=Manual+QA&remote`,
  `${BASE}/vacancies/?search=тестувальник&remote`,
  `${BASE}/vacancies/?search=тестировщик&remote`,
  `${BASE}/vacancies/?search=QA+Lead&remote`,
  `${BASE}/vacancies/?search=Test+Engineer&remote`,
];

function buildUrls(opts) {
  if (opts.sourceOverrides?.dou) return opts.sourceOverrides.dou;
  if (opts.keywords?.length) return opts.keywords.map(kw => `${BASE}/vacancies/?search=${encodeURIComponent(kw)}&remote`);
  return DEFAULT_URLS;
}

module.exports = async function scrapeDou(page, opts = {}) {
  const jobs      = [];
  const seen      = new Set();
  const maxClicks = opts.maxPages || 5;
  const titleKw   = opts.titleMustMatch || null;

  for (const url of buildUrls(opts)) {
    logger.info(SOURCE, `Navigating to ${url}`);
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 35000 });
      await page.waitForTimeout(1500);

      const empty = await page.$('.b-message-default, .no-results').catch(() => null);
      if (empty) { logger.info(SOURCE, `No results for ${url}`); continue; }

      for (let i = 0; i < maxClicks; i++) {
        const btn = await page.$('a.more-btn');
        if (!btn) break;
        logger.debug(SOURCE, `Clicking "more" button #${i + 1}`);
        await btn.click();
        await page.waitForTimeout(1200 + Math.random() * 800);
      }

      const items = await page.$$eval('ul.lt > li.l-vacancy', (cards) =>
        cards.map(card => {
          const titleEl   = card.querySelector('a.vt');
          const companyEl = card.querySelector('a.company');
          const salaryEl  = card.querySelector('.salary');
          const dateEl    = card.querySelector('.date');
          const cityEl    = card.querySelector('.cities');
          const descEl    = card.querySelector('.sh-info');
          return {
            title:   titleEl?.textContent?.trim() || '',
            url:     titleEl?.getAttribute('href') || '',
            company: companyEl?.textContent?.trim() || '',
            salary:  salaryEl?.textContent?.trim() || '',
            date:    dateEl?.textContent?.trim() || '',
            city:    cityEl?.textContent?.trim() || '',
            snippet: descEl?.textContent?.trim().slice(0, 400) || '',
          };
        })
      );

      logger.info(SOURCE, `Parsed ${items.length} items from ${url}`);

      const kwMatch = url.match(/(?:search=|category=)([^&]+)/);
      const kw = kwMatch ? decodeURIComponent(kwMatch[1]).replace(/\+/g, ' ') : '';

      let newCount = 0;
      for (const item of items) {
        if (!item.url) continue;
        const fullUrl = item.url.startsWith('http') ? item.url : BASE + item.url;
        if (seen.has(fullUrl)) continue;
        if (!isTitleMatch(item.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${item.title}"`); continue; }
        seen.add(fullUrl);
        newCount++;
        const isRemote = item.city.toLowerCase().includes('віддален') || url.includes('remote');
        jobs.push({
          source:        SOURCE,
          title:         item.title,
          url:           fullUrl,
          company:       item.company,
          country:       'Ukraine',
          location:      item.city || 'Remote',
          salary:        item.salary,
          salaryParsed:  parseSalary(item.salary),
          workType:      isRemote ? 'remote' : 'onsite',
          cooperation:   'Full-time',
          posted:        item.date,
          expires:       '',
          technologies:  [],
          description:   item.snippet,
          requirements:  '',
          searchKeyword: kw,
          scrapedAt:     new Date().toISOString(),
        });
      }

      logger.info(SOURCE, `+${newCount} new unique from ${url}`);
    } catch (err) {
      logger.error(SOURCE, `Error scraping ${url}`, { error: err.message });
    }
  }

  logger.info(SOURCE, `Total DOU jobs: ${jobs.length}`);
  return jobs;
};
