'use strict';
/**
 * Скрапер Pracuj.pl
 * SDET / automation tester keywords видалені — не відповідають профілю.
 */
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE = 'pracuj';
const BASE   = 'https://www.pracuj.pl';

const DEFAULT_KEYWORDS = [
  'qa%20engineer', 'qa%20tester', 'quality%20assurance', 'manual%20tester',
  'qa%20lead', 'qa%20manager', 'test%20engineer',
  'tester%20oprogramowania', 'tester%20manualny',
  'in%C5%BCynier%20test%C3%B3w', 'zapewnienie%20jako%C5%9Bci',
];

function buildKeywords(opts) {
  if (opts.sourceOverrides?.pracuj) return opts.sourceOverrides.pracuj;
  if (opts.keywords?.length) return opts.keywords.map(kw => encodeURIComponent(kw));
  return DEFAULT_KEYWORDS;
}

module.exports = async function scrapePracuj(page, opts = {}) {
  const jobs     = [];
  const seen     = new Set();
  const maxPages = opts.maxPages || 3;
  const titleKw  = opts.titleMustMatch || null;

  for (const kw of buildKeywords(opts)) {
    for (let p = 1; p <= maxPages; p++) {
      const url = `${BASE}/praca/${kw};kw?pn=${p}`;
      const kwLabel = decodeURIComponent(kw).replace(/%20/g, ' ').slice(0, 20);
      opts.onProgress?.(`"${kwLabel}" стор ${p}`);
      logger.info(SOURCE, `"${kwLabel}" page ${p}`);

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(1200 + Math.random() * 800);

        try {
          await page.click(
            '[data-test="button-accept-all"], #onetrust-accept-btn-handler, button[id*="accept"]',
            { timeout: 3000 }
          );
          await page.waitForTimeout(600);
        } catch {}

        const title = await page.title();
        if (title.toLowerCase().includes('robot') || title.toLowerCase().includes('captcha')) {
          logger.warn(SOURCE, 'Anti-bot page!', { url });
          break;
        }

        const noResults = await page.$('[data-test="no-results"], .no-offers, h2[class*="noResults"]').catch(() => null);
        if (noResults) { logger.info(SOURCE, `No results for "${decodeURIComponent(kw)}"`); break; }

        const items = await page.$$eval(
          'div[data-test="default-offer"], div[data-test="offer-wrapper"], article[data-test*="offer"]',
          cards => cards.map(card => {
            const titleEl    = card.querySelector('[data-test="offer-title"], h2, h3');
            const linkEl     = card.querySelector('a[href*="/praca/"], a[href*="pracuj.pl"]');
            const companyEl  = card.querySelector('[data-test="text-company-name"], [class*="company"]');
            const salaryEl   = card.querySelector('[data-test="offer-salary"], [class*="salary"]');
            const locationEl = card.querySelector('[data-test="text-region"], [class*="location"]');
            const tagEls     = card.querySelectorAll('[data-test="technologies-item"], [class*="tech"]');
            const dateEl     = card.querySelector('[data-test="text-added"], time, [class*="date"]');
            const typeEls    = card.querySelectorAll('[data-test="offer-type-name"], [class*="type"]');
            return {
              title:    titleEl?.textContent?.trim() || '',
              url:      linkEl?.href || linkEl?.getAttribute('href') || '',
              company:  companyEl?.textContent?.trim() || '',
              salary:   salaryEl?.textContent?.trim() || '',
              location: locationEl?.textContent?.trim() || '',
              techs:    Array.from(tagEls).map(t => t.textContent.trim()).filter(Boolean),
              date:     dateEl?.textContent?.trim() || '',
              types:    Array.from(typeEls).map(t => t.textContent.trim()),
            };
          })
        );

        if (items.length === 0) {
          logger.info(SOURCE, `No cards on page ${p} for "${decodeURIComponent(kw)}", stopping`);
          break;
        }

        let newCount = 0;
        for (const item of items) {
          if (!item.title) continue;
          const rawUrl  = item.url.startsWith('http') ? item.url : BASE + item.url;
          const fullUrl = rawUrl.split('?')[0];
          if (seen.has(fullUrl)) continue;
          if (!isTitleMatch(item.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${item.title}"`); continue; }
          seen.add(fullUrl);
          newCount++;
          jobs.push({
            source:        SOURCE,
            title:         item.title,
            url:           fullUrl,
            company:       item.company,
            country:       'Poland',
            location:      item.location || 'Poland',
            salary:        item.salary,
            salaryParsed:  parseSalary(item.salary),
            workType:      detectWorkType(item.types, item.location),
            cooperation:   detectCoop(item.types),
            posted:        item.date,
            expires:       '',
            technologies:  item.techs.slice(0, 10),
            description:   '',
            requirements:  '',
            searchKeyword: decodeURIComponent(kw).replace(/%20/g, ' '),
            scrapedAt:     new Date().toISOString(),
          });
        }

        logger.info(SOURCE, `+${newCount} new for "${decodeURIComponent(kw)}" page ${p}`);
      } catch (err) {
        logger.error(SOURCE, `Error for "${decodeURIComponent(kw)}" page ${p}`, { error: err.message });
        break;
      }
    }
  }

  logger.info(SOURCE, `Total Pracuj jobs: ${jobs.length}`);
  return jobs;
};

function detectWorkType(types, location) {
  const all = [...types, location].join(' ').toLowerCase();
  if (all.includes('zdaln') || all.includes('remote')) return 'remote';
  if (all.includes('hybrid') || all.includes('hybrydow')) return 'hybrid';
  return 'onsite';
}

function detectCoop(types) {
  const all = types.join(' ').toLowerCase();
  if (all.includes('b2b'))           return 'B2B';
  if (all.includes('umowa o prac'))  return 'UoP';
  if (all.includes('zlecenie'))      return 'Contract';
  return 'Full-time';
}
