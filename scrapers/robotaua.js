'use strict';
/**
 * Скрапер Robota.ua — другий за розміром портал вакансій в Україні.
 * Angular SPA — потрібен Playwright + networkidle wait.
 * URL: https://robota.ua/zapros/qa/ukraine
 *
 * Примітки:
 *  - CF Turnstile "Verification failed" — контент все одно в DOM, ігноруємо
 *  - Angular рендерить <a href> лише після hydration — потрібен тривалий wait
 *  - Vacancy URL pattern: /company/name/vacancy/ID або /vacancy/ID
 */
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE = 'robotaua';
const BASE   = 'https://robota.ua';

const DEFAULT_URLS = [
  `${BASE}/zapros/qa/ukraine`,
  `${BASE}/zapros/manual-qa/ukraine`,
];

function buildUrls(opts) {
  if (opts.sourceOverrides?.robotaua) return opts.sourceOverrides.robotaua;
  return DEFAULT_URLS;
}

module.exports = async function scrapeRobotaUa(page, opts = {}) {
  const jobs     = [];
  const seen     = new Set();
  const maxPages = Math.min(opts.maxPages || 3, 3);
  const titleKw  = opts.titleMustMatch || null;

  for (const baseUrl of buildUrls(opts)) {
    for (let p = 1; p <= maxPages; p++) {
      const url = p === 1 ? baseUrl : `${baseUrl}?page=${p}`;
      logger.info(SOURCE, `Page ${p}: ${url}`);

      try {
        // domcontentloaded first (faster), then wait for Angular data fetch
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(1500);

        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {
          logger.debug(SOURCE, `networkidle timeout on page ${p} — continuing`);
        });

        // Angular needs extra time for change detection + rendering after data arrives
        await page.waitForTimeout(4000 + Math.random() * 1000);

        // Scroll to trigger lazy-loading
        for (let s = 0; s < 4; s++) {
          await page.evaluate(() => window.scrollBy(0, 700));
          await page.waitForTimeout(500);
        }
        await page.evaluate(() => window.scrollTo(0, 0));

        // Wait for any vacancy link to appear in DOM
        const vacancyPatterns = [
          'a[href*="/vacancy/"]',
          'a[href*="/rabota/"]',
          'a[href*="vacancy"]',
        ];
        for (const sel of vacancyPatterns) {
          const found = await page.waitForSelector(sel, { timeout: 5000 }).catch(() => null);
          if (found) break;
        }
        await page.waitForTimeout(800);

        // Detect real bot protection text (не "Robota.ua" — бренд-слово)
        const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 500) || '').catch(() => '');
        if (/captcha|access denied|перевірка браузера|checking your browser|виникла помилка доступу/i.test(bodyText)) {
          logger.warn(SOURCE, `Bot protection text detected on page ${p}, stopping`);
          break;
        }

        const items = await page.evaluate(() => {
          const BASE_URL = 'https://robota.ua';

          // --- Diagnostic: log what link patterns exist ---
          const allLinks = Array.from(document.querySelectorAll('a[href]'));
          const patterns = [...new Set(
            allLinks.map(a => (a.getAttribute('href') || '').slice(0, 30)).filter(Boolean)
          )].slice(0, 15);
          // Expose for logger (returned as special field)
          const _debugPatterns = patterns;

          // --- Primary: vacancy URL patterns ---
          // Реальний формат: /company<ID>/vacancy<ID> — БЕЗ слеша між "vacancy" і цифрами,
          // тому старий h.includes('/vacancy/') не спрацьовував і сторінка завжди давала 0.
          const isVacancyHref = h =>
            /\/vacancy\d/.test(h) ||
            h.includes('/vacancy/') ||
            h.includes('/rabota/') ||
            h.match(/\/\d{6,}/) !== null; // 6+ digit ID in path

          const vacancyLinks = allLinks.filter(a => {
            const h = a.getAttribute('href') || '';
            return isVacancyHref(h);
          });

          const seenHrefs = new Set();
          const results = [];

          for (const a of vacancyLinks) {
            const rawHref = a.getAttribute('href') || '';
            const href    = rawHref.startsWith('http') ? rawHref : BASE_URL + rawHref;
            if (seenHrefs.has(href)) continue;
            seenHrefs.add(href);

            // Walk up to card container
            let card = a;
            for (let i = 0; i < 12; i++) {
              if (!card.parentElement) break;
              card = card.parentElement;
              if (card.querySelectorAll('span, div').length >= 4) break;
            }

            const titleEl   = card.querySelector('h2, h3, h1, [class*="title"], [class*="vacancy-name"], [class*="VacancyTitle"]');
            const companyEl = card.querySelector('[class*="company"], [class*="Company"], [class*="employer"]');
            const salaryEl  = card.querySelector('[class*="salary"], [class*="pay"]');
            const cityEl    = card.querySelector('[class*="location"], [class*="city"]');
            const dateEl    = card.querySelector('time, [class*="date"]');

            const title = titleEl?.textContent?.trim() || a.textContent?.trim() || '';
            if (!title || title.length < 3) continue;

            results.push({
              title,
              href,
              company: companyEl?.textContent?.trim() || '',
              salary:  salaryEl?.textContent?.trim() || '',
              city:    cityEl?.textContent?.trim() || '',
              posted:  dateEl?.getAttribute('datetime') || dateEl?.textContent?.trim() || '',
              _debug:  _debugPatterns,
            });
          }

          // --- Fallback: Angular custom elements ---
          if (results.length === 0) {
            const cardSels = [
              'alliance-vacancy-card', 'app-vacancy-card',
              '[class*="VacancyCard"]', '[class*="vacancy-card"]',
              'article[class*="vacancy"]', 'li[class*="vacancy"]',
            ];
            for (const sel of cardSels) {
              const cards = Array.from(document.querySelectorAll(sel));
              for (const card of cards) {
                const linkEl  = card.querySelector('a[href]');
                const titleEl = card.querySelector('h2, h3, [class*="title"]');
                const rawHref = linkEl?.getAttribute('href') || '';
                if (!rawHref) continue;
                const href  = rawHref.startsWith('http') ? rawHref : BASE_URL + rawHref;
                const title = titleEl?.textContent?.trim() || linkEl?.textContent?.trim() || '';
                if (!title || seenHrefs.has(href)) continue;
                seenHrefs.add(href);
                results.push({
                  title, href,
                  company: card.querySelector('[class*="company"]')?.textContent?.trim() || '',
                  salary:  card.querySelector('[class*="salary"]')?.textContent?.trim() || '',
                  city:    card.querySelector('[class*="location"], [class*="city"]')?.textContent?.trim() || '',
                  posted:  card.querySelector('time')?.getAttribute('datetime') || '',
                  _debug:  _debugPatterns,
                });
              }
              if (results.length > 0) break;
            }
          }

          return results;
        });

        const pageTitle = await page.title().catch(() => '');

        // Log link patterns from first item's debug field for diagnosis
        if (items.length > 0 && items[0]._debug?.length > 0) {
          logger.debug(SOURCE, `Link patterns on page: ${items[0]._debug.join(' | ')}`);
        } else if (items.length === 0) {
          // Log what patterns DO exist when we find nothing
          const debugPatterns = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('a[href]'));
            return [...new Set(links.map(a => (a.getAttribute('href') || '').slice(0, 40)).filter(Boolean))].slice(0, 10);
          }).catch(() => []);
          logger.warn(SOURCE, `0 items. Existing hrefs: ${debugPatterns.join(' | ')}`);
        }

        logger.debug(SOURCE, `"${pageTitle}" — ${items.length} items`);

        if (items.length === 0) {
          if (p > 1) break;
          continue;
        }

        let newCount = 0;
        for (const item of items) {
          if (seen.has(item.href)) continue;
          if (!isTitleMatch(item.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${item.title}"`); continue; }
          seen.add(item.href);
          newCount++;

          const isRemote = (item.city + item.salary).toLowerCase().includes('remote') ||
                           item.city.toLowerCase().includes('дистан');
          jobs.push({
            source:        SOURCE,
            title:         item.title,
            url:           item.href,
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
            description:   '',
            requirements:  '',
            searchKeyword: decodeURIComponent(new URL(url).pathname.split('/').pop() || 'qa'),
            scrapedAt:     new Date().toISOString(),
          });
        }

        logger.info(SOURCE, `+${newCount} new QA (${items.length} total)`);
        if (newCount === 0 && p > 1) break;
        if (p < maxPages) await page.waitForTimeout(2000 + Math.random() * 1000);
      } catch (err) {
        logger.error(SOURCE, `Error page ${p}: ${err.message}`);
        break;
      }
    }
  }

  logger.info(SOURCE, `Total Robota.ua QA jobs: ${jobs.length}`);
  return jobs;
};
