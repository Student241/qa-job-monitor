'use strict';
/**
 * Скрапер theprotocol.it
 * Польський IT-борд. Playwright-скрапінг.
 * URL: https://theprotocol.it/filtry/wyniki;specialization=testing
 */
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE = 'theprotocol';
const BASE   = 'https://theprotocol.it';

const DEFAULT_URLS = [
  `${BASE}/filtry/wyniki;specialization=testing`,
  `${BASE}/filtry/wyniki;keyword=qa%20engineer`,
  `${BASE}/filtry/wyniki;keyword=tester%20manualny`,
  `${BASE}/filtry/wyniki;keyword=quality%20assurance`,
];

function buildUrls(opts) {
  if (opts.sourceOverrides?.theprotocol) return opts.sourceOverrides.theprotocol;
  return DEFAULT_URLS;
}

module.exports = async function scrapeTheProtocol(page, opts = {}) {
  const jobs     = [];
  const seen     = new Set();
  const maxPages = opts.maxPages || 3;
  const titleKw  = opts.titleMustMatch || null;

  for (const baseUrl of buildUrls(opts)) {
    for (let p = 1; p <= maxPages; p++) {
      const url = p === 1 ? baseUrl : `${baseUrl};page=${p}`;
      logger.info(SOURCE, `Page ${p}: ${url}`);

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(2000);

        // Wait for Cloudflare challenge to pass — try clicking Turnstile checkbox
        for (let w = 0; w < 20; w++) {
          const title = await page.title().catch(() => '');
          if (!/зачекайте|just a moment|checking|challenge|please wait|performing security/i.test(title)) break;

          // Every 2 iterations: try clicking the CF Turnstile iframe checkbox
          if (w % 2 === 1) {
            try {
              // CF Turnstile renders inside an iframe
              const cfFrame = page.frames().find(f => f.url().includes('challenges.cloudflare.com'));
              if (cfFrame) {
                await cfFrame.click('input[type="checkbox"]', { timeout: 1500 }).catch(() => {});
                logger.debug(SOURCE, `CF Turnstile checkbox click attempt (w=${w})`);
              } else {
                await page.frameLocator('iframe[src*="challenges.cloudflare"]')
                  .locator('input[type="checkbox"]')
                  .click({ timeout: 1500 }).catch(() => {});
              }
            } catch {}
          }

          logger.debug(SOURCE, `CF challenge "${title}" — wait ${w + 1}/20...`);
          await page.waitForTimeout(1500);
        }
        await page.waitForTimeout(2000);

        // Cookie consent
        try {
          await page.click('[data-testid="accept-all"], #accept-all, button[id*="accept"], [class*="cookie"] button', { timeout: 3000 });
          await page.waitForTimeout(600);
        } catch {}

        // Scroll to trigger React/Next.js lazy loading
        for (let s = 0; s < 4; s++) {
          await page.evaluate(() => window.scrollBy(0, 700));
          await page.waitForTimeout(500);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(500);

        // Wait for any job offer link to appear
        await page.waitForSelector(
          'a[href*="/oferta/"], a[href*="/szczegoly/"], [data-testid*="offer"], [data-testid*="job"]',
          { timeout: 12000 }
        ).catch(() => {});

        const items = await page.evaluate(() => {
          const BASE_URL = 'https://theprotocol.it';
          const jobLinkPattern = /\/oferta\/|\/szczegoly\/|\/praca\/|\/job\//;

          // Strategy 1: find card containers with job links inside
          const cardSels = [
            '[data-testid="offerCard"]',
            '[data-testid*="offer-card"]',
            '[data-testid*="offerListItem"]',
            'article[class*="offer"]',
            'article[class*="Offer"]',
            '[class*="OfferCard"]',
            '[class*="offer-card"]',
            '[class*="JobCard"]',
            '[class*="job-card"]',
            'li[class*="offer"]',
            'li[class*="job"]',
            'article',
          ];

          let cards = [];
          for (const sel of cardSels) {
            const found = Array.from(document.querySelectorAll(sel));
            const withLinks = found.filter(c => {
              const a = c.querySelector('a');
              return a && jobLinkPattern.test(a.getAttribute('href') || '');
            });
            if (withLinks.length >= 2) { cards = withLinks; break; }
            if (found.length >= 2 && sel === 'article') { cards = found; break; }
          }

          // Strategy 2: link-based fallback
          if (cards.length === 0) {
            const seenHrefs = new Set();
            return Array.from(document.querySelectorAll('a'))
              .filter(a => {
                const h = a.getAttribute('href') || '';
                return jobLinkPattern.test(h) && !seenHrefs.has(h) && seenHrefs.add(h);
              })
              .map(a => {
                let card = a;
                for (let i = 0; i < 8; i++) {
                  if (!card.parentElement) break;
                  card = card.parentElement;
                  if (card.querySelectorAll('span, p').length >= 2) break;
                }
                const href  = a.getAttribute('href') || '';
                const title = a.querySelector('h2, h3, h4, [class*="title"]')?.textContent?.trim() ||
                              a.textContent?.trim() || '';
                if (!title || title.length < 3) return null;
                return {
                  title,
                  url:      href.startsWith('http') ? href : BASE_URL + href,
                  company:  card.querySelector('[class*="company"], [class*="employer"]')?.textContent?.trim() || '',
                  salary:   card.querySelector('[class*="salary"], [class*="pay"]')?.textContent?.trim() || '',
                  location: card.querySelector('[class*="location"], [class*="city"]')?.textContent?.trim() || '',
                  techs:    [],
                  posted:   card.querySelector('time')?.getAttribute('datetime') || '',
                };
              })
              .filter(Boolean);
          }

          return cards.map(card => {
            const linkEl    = card.querySelector('a[href*="/oferta/"], a[href*="/szczegoly/"], a[href*="/praca/"], a');
            const titleEl   = card.querySelector(
              '[data-testid*="title"], h2, h3, h4, ' +
              '[class*="Title"], [class*="title"], [class*="offerTitle"]'
            );
            const companyEl = card.querySelector(
              '[data-testid*="company"], [class*="company"], [class*="Company"], [class*="employer"]'
            );
            const salaryEl  = card.querySelector(
              '[data-testid*="salary"], [class*="salary"], [class*="Salary"], [class*="pay"], [class*="rate"]'
            );
            const locationEl= card.querySelector(
              '[data-testid*="location"], [class*="location"], [class*="city"], [class*="City"]'
            );
            const tagEls    = card.querySelectorAll('[class*="skill"], [class*="tag"], [class*="tech"], [class*="Tag"]');
            const dateEl    = card.querySelector('time, [class*="date"], [data-testid*="date"]');

            const href  = linkEl?.getAttribute('href') || '';
            const title = titleEl?.textContent?.trim() || linkEl?.textContent?.trim() || '';
            if (!title || !href) return null;

            return {
              title,
              url:      href.startsWith('http') ? href : href ? BASE_URL + href : '',
              company:  companyEl?.textContent?.trim() || '',
              salary:   salaryEl?.textContent?.trim() || '',
              location: locationEl?.textContent?.trim() || '',
              techs:    Array.from(tagEls).map(t => t.textContent.trim()).filter(Boolean).slice(0, 8),
              posted:   dateEl?.getAttribute('datetime') || dateEl?.textContent?.trim() || '',
            };
          }).filter(Boolean);
        });

        const pageTitle = await page.title().catch(() => '');
        logger.debug(SOURCE, `"${pageTitle}" — ${items.length} items`);

        if (items.length === 0) {
          logger.info(SOURCE, `No cards on page ${p} for ${baseUrl}`);
          break;
        }

        let newCount = 0;
        for (const item of items) {
          if (!item?.url || seen.has(item.url)) continue;
          if (!isTitleMatch(item.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${item.title}"`); continue; }
          seen.add(item.url);
          newCount++;
          jobs.push({
            source:        SOURCE,
            title:         item.title,
            url:           item.url,
            company:       item.company,
            country:       'Poland',
            location:      item.location || 'Poland',
            salary:        item.salary,
            salaryParsed:  parseSalary(item.salary),
            workType:      detectWorkType(item.title + item.location),
            cooperation:   detectCoop(item.salary + item.title),
            posted:        item.posted,
            expires:       '',
            technologies:  item.techs,
            description:   '',
            requirements:  '',
            searchKeyword: new URL(url).pathname.split(';').slice(1).join(' ') || 'testing',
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

  logger.info(SOURCE, `Total TheProtocol QA jobs: ${jobs.length}`);
  return jobs;
};

function detectWorkType(text) {
  const t = (text || '').toLowerCase();
  if (t.includes('remote') || t.includes('zdalna') || t.includes('zdalnie')) return 'remote';
  if (t.includes('hybrid') || t.includes('hybryd')) return 'hybrid';
  return 'onsite';
}

function detectCoop(text) {
  const t = (text || '').toLowerCase();
  if (t.includes('b2b'))                              return 'B2B';
  if (t.includes('umowa o prac') || t.includes('uop')) return 'UoP';
  return 'Full-time';
}
