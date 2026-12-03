/**
 * Скрапер OLX.pl
 *
 * Стратегія:
 * - Перебираємо ключові слова EN + PL через URL
 * - Пагінація через ?page=N
 * - Дедуплікація за URL
 */
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');

const SOURCE = 'olx';

// Вакансія обов'язково має містити хоча б одне з цих слів у назві
const QA_TITLE_KEYWORDS = [
  'qa', 'qc', 'quality', 'tester', 'testing',
  'test engineer', 'test specialist', 'test lead',
  'тестувальник', 'тестировщик',
  'tester oprogramowania', 'inżynier testów',
  'kontrola jakości', 'zapewnienie jakości',
];

function isQATitle(title) {
  const t = (title || '').toLowerCase();
  return QA_TITLE_KEYWORDS.some(kw => t.includes(kw));
}

const BASE   = 'https://www.olx.pl';

// ── Ключові слова: EN + PL ───────────────────────────────────────────────────
const KEYWORDS = [
  // EN
  'qa-engineer',
  'qa-tester',
  'quality-assurance',
  'qa-lead',
  'manual-tester',
  'test-engineer',
  'sdet',
  // PL
  'tester-oprogramowania',
  'tester-manualny',
  'inzynier-testow',
  'zapewnienie-jakosci',
  'kontrola-jakosci',
];

module.exports = async function scrapeOlx(page, opts = {}) {
  const jobs     = [];
  const seen     = new Set();
  const maxPages = opts.maxPages || 2; // OLX якість нижча, 2 стор достатньо

  for (const kw of KEYWORDS) {
    for (let p = 1; p <= maxPages; p++) {
      const url = `${BASE}/praca/q-${kw}/?page=${p}`;
      logger.info(SOURCE, `Keyword "${kw}" page ${p}: ${url}`);

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(1000 + Math.random() * 800);

        // Cookie consent — пробуємо кілька варіантів
        try {
          await page.click(
            '[id*="didomi"] button[class*="agree"], ' +
            '#onetrust-accept-btn-handler, ' +
            'button[data-testid="accept-all-button"], ' +
            'button[id="accept-cookies"]',
            { timeout: 3000 }
          );
          await page.waitForTimeout(500);
        } catch {}

        // Перевіряємо чи є результати
        const noResults = await page.$('[data-cy="noResults"], .empty-list, h2.no-results').catch(() => null);
        if (noResults) {
          logger.info(SOURCE, `No results for "${kw}"`);
          break;
        }

        const items = await page.$$eval(
          '[data-cy="l-card"], ' +
          'div[data-testid="listing-grid"] > div, ' +
          'ul[data-testid="listing-grid"] li',
          cards => cards.map(card => {
            const titleEl   = card.querySelector('[data-cy="ad-card-title"], h4, h3, [class*="title"]');
            const linkEl    = card.querySelector('a[href*="/oferta/"], a[href*="/d/praca/"]');
            const priceEl   = card.querySelector('[data-testid="ad-price"], [class*="price"]');
            const locEl     = card.querySelector('[data-testid="location-date"], [class*="location"]');
            const companyEl = card.querySelector('[data-testid="company-name"], [class*="company"]');

            const locText = locEl?.textContent?.trim() || '';
            const parts   = locText.split('-').map(s => s.trim());

            const url = linkEl?.href || '';
            return {
              title:   titleEl?.textContent?.trim() || '',
              url,
              salary:  priceEl?.textContent?.trim() || '',
              company: companyEl?.textContent?.trim() || '',
              date:    parts[parts.length - 1] || '',
              city:    parts[0] || '',
            };
          })
        );

        if (items.length === 0) {
          logger.info(SOURCE, `No cards on page ${p} for "${kw}", stopping`);
          break;
        }

        logger.info(SOURCE, `Found ${items.length} cards for "${kw}" page ${p}`);

        let newCount = 0;
        for (const item of items) {
          if (!item.title || !item.url) continue;
          const fullUrl = item.url.startsWith('http') ? item.url : BASE + item.url;
          if (seen.has(fullUrl)) continue;

          // Фільтр — тільки QA вакансії по назві
          if (!isQATitle(item.title)) {
            logger.debug(SOURCE, `SKIP (not QA): "${item.title}"`);
            continue;
          }

          seen.add(fullUrl);
          newCount++;

          jobs.push({
            source:        SOURCE,
            title:         item.title,
            url:           fullUrl,
            company:       item.company,
            country:       'Poland',
            location:      item.city || 'Poland',
            salary:        item.salary,
            salaryParsed:  parseSalary(item.salary),
            workType:      detectWorkType(item.title),
            cooperation:   detectCoop(item.salary),
            posted:        item.date,
            expires:       '',
            technologies:  [],
            description:   '',
            requirements:  '',
            searchKeyword: kw.replace(/-/g, ' '),
            scrapedAt:     new Date().toISOString(),
          });
        }

        logger.info(SOURCE, `+${newCount} new unique for "${kw}" page ${p}`);

      } catch (err) {
        logger.error(SOURCE, `Error for "${kw}" page ${p}`, { error: err.message });
        break;
      }
    }
  }

  logger.info(SOURCE, `Total OLX jobs: ${jobs.length}`);
  return jobs;
};

function detectWorkType(title) {
  const t = (title || '').toLowerCase();
  if (t.includes('remote') || t.includes('zdalna') || t.includes('zdalnie')) return 'remote';
  if (t.includes('hybrid') || t.includes('hybrydow')) return 'hybrid';
  return 'unknown';
}

function detectCoop(salary) {
  const s = (salary || '').toLowerCase();
  if (s.includes('b2b')) return 'B2B';
  return 'Full-time';
}