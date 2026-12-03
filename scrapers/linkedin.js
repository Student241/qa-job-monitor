'use strict';
/**
 * Скрапер LinkedIn Jobs
 * Playwright-скрапінг з cookie-persistence між запусками.
 * Логін: login/credentials.json → linkedin.email / linkedin.password
 * Cookies: login/linkedin-cookies.json (auto-save після логіну)
 *
 * Обмеження LinkedIn:
 *  - ~1000 переглядів сторінок/добу для безкоштовного акаунту
 *  - При підозрілій активності — challenge/captcha
 */
const fs     = require('fs');
const path   = require('path');
const logger = require('../utils/logger');
const { parseSalary }    = require('../utils/salary');
const { loadCredentials} = require('../utils/credentials');
const { isTitleMatch }   = require('../utils/qaFilter');

const SOURCE       = 'linkedin';
const BASE         = 'https://www.linkedin.com';
const COOKIES_FILE = path.join(__dirname, '..', 'login', 'linkedin-cookies.json');

// LinkedIn URL filter params:
// f_WT=2   → Remote only
// f_E=4    → Mid-Senior level (1=Intern, 2=Entry, 3=Associate, 4=Mid-Senior, 5=Director)
// f_TPR=   → Date posted (empty = any time)
// sortBy=DD → Sort by date descending

const DEFAULT_QUERIES = [
  { keywords: 'qa engineer manual',     remote: true },
  { keywords: 'manual qa',              remote: true },
  { keywords: 'quality assurance',      remote: true },
  { keywords: 'qa lead',                remote: true },
  { keywords: 'test manager',           remote: true },
];

function buildQueries(opts) {
  if (opts.sourceOverrides?.linkedin) return opts.sourceOverrides.linkedin;
  if (opts.keywords?.length) {
    return opts.keywords.slice(0, 5).map(kw => ({ keywords: kw, remote: true }));
  }
  return DEFAULT_QUERIES;
}

function buildUrl(q, start = 0) {
  const encoded = encodeURIComponent(q.keywords);
  const remote  = q.remote ? '&f_WT=2' : '';
  // f_E=4 = Mid-Senior level; no f_TPR = any time
  return `${BASE}/jobs/search/?keywords=${encoded}${remote}&f_E=4&sortBy=DD&start=${start}`;
}

// ── Cookie helpers ────────────────────────────────────────────────────────────

async function loadCookies(page) {
  if (!fs.existsSync(COOKIES_FILE)) return false;
  try {
    const cookies = JSON.parse(fs.readFileSync(COOKIES_FILE, 'utf8'));
    if (!Array.isArray(cookies) || cookies.length === 0) return false;
    await page.context().addCookies(cookies);
    logger.info(SOURCE, 'Cookies loaded from file');
    return true;
  } catch { return false; }
}

async function saveCookies(page) {
  try {
    const cookies = await page.context().cookies();
    fs.writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2), 'utf8');
    logger.info(SOURCE, 'Cookies saved');
  } catch (e) { logger.warn(SOURCE, `Could not save cookies: ${e.message}`); }
}

async function isLoggedIn(page) {
  try {
    const url = page.url();
    if (!url || url === 'about:blank') return false;
    if (url.includes('/login') || url.includes('/authwall') ||
        url.includes('/checkpoint') || url.includes('/uas/login')) return false;

    // Check for elements that ONLY exist when logged in
    const loggedIn = await page.evaluate(() => {
      return !!(
        document.querySelector('#global-nav') ||
        document.querySelector('[class*="global-nav__me"]') ||
        document.querySelector('[class*="global-nav__content"]') ||
        document.querySelector('[class*="feed-identity-module"]') ||
        document.querySelector('.authentication-outlet')
      );
    }).catch(() => false);

    return loggedIn;
  } catch { return false; }
}

async function loginLinkedIn(page, creds) {
  logger.info(SOURCE, 'Navigating to LinkedIn login...');
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000 + Math.random() * 1000);

  // Log page state for diagnosis
  const loginTitle = await page.title().catch(() => '');
  const loginUrl   = page.url();
  logger.info(SOURCE, `Login page: "${loginTitle}" @ ${loginUrl}`);

  const emailSel = '#username, input[name="session_key"], input[autocomplete="username"], input[type="email"]';
  const passSel  = '#password, input[name="session_password"], input[autocomplete="current-password"], input[type="password"]';

  // Wait up to 20s for the form — stealth should help LinkedIn render it
  try {
    await page.waitForSelector(emailSel, { timeout: 20000 });
  } catch {
    const title   = await page.title().catch(() => '');
    const bodySnip = await page.evaluate(() => document.body?.innerText?.slice(0, 150) || '').catch(() => '');
    logger.error(SOURCE, `Login form not found. Title="${title}" body="${bodySnip}"`);
    return false;
  }

  logger.info(SOURCE, 'Login form found — filling credentials...');

  // Human-like typing
  await page.click(emailSel);
  await page.waitForTimeout(400);
  await page.fill(emailSel, creds.email);
  await page.waitForTimeout(600 + Math.random() * 500);
  await page.click(passSel);
  await page.waitForTimeout(300);
  await page.fill(passSel, creds.password);
  await page.waitForTimeout(500 + Math.random() * 400);

  // Move mouse to button before clicking (more human-like)
  const submitBtn = await page.$('button[type="submit"], button[data-litms-control-urn*="login"]');
  if (submitBtn) {
    await submitBtn.hover();
    await page.waitForTimeout(200 + Math.random() * 200);
    await submitBtn.click();
  } else {
    await page.keyboard.press('Enter');
  }

  // Wait for redirect after login
  await page.waitForTimeout(6000 + Math.random() * 2000);

  const url = page.url();
  logger.info(SOURCE, `Post-login URL: ${url}`);

  if (url.includes('/checkpoint') || url.includes('/challenge')) {
    logger.warn(SOURCE, `LinkedIn security challenge — waiting 25s for resolution...`);
    // Try clicking any verification button
    await page.click('button[type="submit"], button[aria-label*="verify"], [data-test-id*="submit"]', { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(25000);
  }

  await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2000);

  if (await isLoggedIn(page)) {
    logger.info(SOURCE, 'Login successful!');
    await saveCookies(page);
    return true;
  }

  const finalUrl   = page.url();
  const finalTitle = await page.title().catch(() => '');
  logger.error(SOURCE, `Login failed — URL: ${finalUrl} title: "${finalTitle}"`);
  return false;
}

// ── Main scraper ──────────────────────────────────────────────────────────────

module.exports = async function scrapeLinkedIn(page, opts = {}) {
  const jobs     = [];
  const seen     = new Set();
  const maxPages = Math.min(opts.maxPages || 3, 4);
  const titleKw  = opts.titleMustMatch || null;

  // ── Auth ──────────────────────────────────────────────────────────────────
  const creds = loadCredentials().linkedin;
  if (!creds) {
    logger.error(SOURCE, 'No LinkedIn credentials in login/credentials.json');
    return jobs;
  }

  // Try saved cookies first
  const hasCookies = await loadCookies(page);
  if (hasCookies) {
    logger.info(SOURCE, 'Checking saved cookies...');
    await page.goto(`${BASE}/feed`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2500);
  }

  if (!(await isLoggedIn(page))) {
    const ok = await loginLinkedIn(page, creds);
    if (!ok) {
      logger.error(SOURCE, 'Could not log in to LinkedIn — skipping');
      return jobs;
    }
  } else {
    logger.info(SOURCE, 'Already logged in (cookies valid)');
  }

  // ── Search ────────────────────────────────────────────────────────────────
  for (const query of buildQueries(opts)) {
    for (let p = 0; p < maxPages; p++) {
      const start = p * 25;
      const url   = buildUrl(query, start);
      opts.onProgress?.(`"${query.keywords.slice(0, 20)}" стор ${p + 1}`);
      logger.info(SOURCE, `Query "${query.keywords}" page ${p + 1} start=${start}`);

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(2500 + Math.random() * 1500);

        // Re-check auth after navigation (LinkedIn may redirect to /authwall)
        const currentUrl = page.url();
        if (currentUrl.includes('/authwall') || currentUrl.includes('/login')) {
          logger.warn(SOURCE, `Session expired mid-search — re-logging in`);
          const ok = await loginLinkedIn(page, creds);
          if (!ok) break;
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
          await page.waitForTimeout(2500);
        }

        // Wait for job list to render
        await page.waitForSelector(
          'li[data-occludable-job-id], ' +
          'li[class*="jobs-search-results__list-item"], ' +
          '[class*="job-card-container"], ' +
          'a[href*="/jobs/view/"]',
          { timeout: 12000 }
        ).catch(() => {});

        // Scroll to load lazy-rendered cards
        for (let s = 0; s < 5; s++) {
          await page.evaluate(() => window.scrollBy(0, 500));
          await page.waitForTimeout(600 + Math.random() * 300);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(500);

        const items = await page.evaluate(() => {
          const BASE_URL = 'https://www.linkedin.com';

          // Primary: data attribute selector (most stable across LinkedIn layout changes)
          let cards = Array.from(document.querySelectorAll('li[data-occludable-job-id]'));

          // Fallback selectors
          if (cards.length === 0) {
            const sels = [
              'li[class*="jobs-search-results__list-item"]',
              '[class*="job-card-container"]',
              'li[class*="scaffold-layout__list-item"]',
            ];
            for (const sel of sels) {
              const found = Array.from(document.querySelectorAll(sel))
                .filter(el => el.querySelector('a[href*="/jobs/view/"]'));
              if (found.length > 0) { cards = found; break; }
            }
          }

          // Final fallback: direct job links
          if (cards.length === 0) {
            const seenIds = new Set();
            return Array.from(document.querySelectorAll('a[href*="/jobs/view/"]'))
              .filter(a => {
                const m = (a.getAttribute('href') || '').match(/\/jobs\/view\/(\d+)/);
                return m && !seenIds.has(m[1]) && seenIds.add(m[1]);
              })
              .map(a => ({
                title:    a.querySelector('strong')?.textContent?.trim() ||
                          a.getAttribute('aria-label') ||
                          a.textContent?.trim() || '',
                url:      (a.href || '').split('?')[0],
                company:  '',
                location: '',
                salary:   '',
                posted:   '',
                techs:    [],
              }))
              .filter(i => i.title && i.url);
          }

          const seenIds = new Set();
          return cards.map(card => {
            const linkEl = card.querySelector('a[href*="/jobs/view/"]');
            if (!linkEl) return null;

            const href    = linkEl.getAttribute('href') || '';
            const url     = href.startsWith('http') ? href.split('?')[0] : (BASE_URL + href).split('?')[0];
            const idMatch = url.match(/\/jobs\/view\/(\d+)/);
            if (!idMatch || seenIds.has(idMatch[1])) return null;
            seenIds.add(idMatch[1]);

            const titleEl = card.querySelector(
              '[class*="job-card-list__title"], [class*="job-card__title"], ' +
              'a[class*="job-card-list__title"], h3, h2'
            );
            const companyEl = card.querySelector(
              '[class*="job-card-container__company-name"], ' +
              '[class*="artdeco-entity-lockup__subtitle"], ' +
              '[class*="job-card__company-name"]'
            );
            const locationEl = card.querySelector(
              'li[class*="job-card-container__metadata-item"], ' +
              '[class*="job-card-container__metadata-wrapper"] li, ' +
              '[class*="artdeco-entity-lockup__caption"] li'
            );
            const salaryEl = card.querySelector('[class*="salary"], [class*="compensation"]');
            const dateEl   = card.querySelector('time, [class*="listdate"]');

            const title = titleEl?.querySelector('strong')?.textContent?.trim() ||
                          titleEl?.getAttribute('aria-label') ||
                          titleEl?.textContent?.trim() ||
                          linkEl.querySelector('strong')?.textContent?.trim() ||
                          linkEl.getAttribute('aria-label') ||
                          linkEl.textContent?.trim() || '';

            return {
              title,
              url,
              company:  companyEl?.textContent?.trim() || '',
              location: locationEl?.textContent?.trim() || '',
              salary:   salaryEl?.textContent?.trim() || '',
              posted:   dateEl?.getAttribute('datetime') || dateEl?.textContent?.trim() || '',
              techs:    [],
            };
          }).filter(i => i && i.title && i.url);
        });

        logger.info(SOURCE, `  "${query.keywords}" p${p+1}: ${items.length} cards`);

        if (items.length === 0) {
          logger.info(SOURCE, `  No cards on page ${p + 1} — stopping query`);
          break;
        }

        let newCount = 0;
        for (const item of items) {
          if (seen.has(item.url)) continue;
          if (!isTitleMatch(item.title, titleKw)) {
            logger.debug(SOURCE, `SKIP: "${item.title}"`);
            continue;
          }
          seen.add(item.url);
          newCount++;
          jobs.push({
            source:        SOURCE,
            title:         item.title,
            url:           item.url,
            company:       item.company,
            country:       detectCountry(item.location),
            location:      item.location || 'Remote',
            salary:        item.salary,
            salaryParsed:  parseSalary(item.salary),
            workType:      detectWorkType(item.location + ' ' + query.keywords),
            cooperation:   'Full-time',
            posted:        normalizeDate(item.posted),
            expires:       '',
            technologies:  item.techs,
            description:   '',
            requirements:  '',
            searchKeyword: query.keywords,
            scrapedAt:     new Date().toISOString(),
          });
        }

        logger.info(SOURCE, `  +${newCount} new QA`);
        if (newCount === 0 && p > 0) break;
        if (p < maxPages - 1) await page.waitForTimeout(2000 + Math.random() * 2000);
      } catch (err) {
        logger.error(SOURCE, `Error "${query.keywords}" p${p+1}: ${err.message}`);
        break;
      }
    }

    // Pause between queries to avoid rate limiting
    await page.waitForTimeout(2000 + Math.random() * 1500);
  }

  logger.info(SOURCE, `Total LinkedIn QA jobs: ${jobs.length}`);
  return jobs;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function detectWorkType(text) {
  const t = (text || '').toLowerCase();
  if (t.includes('remote'))  return 'remote';
  if (t.includes('hybrid'))  return 'hybrid';
  if (t.includes('on-site') || t.includes('onsite')) return 'onsite';
  return 'remote'; // f_WT=2 filter means all results are remote
}

function detectCountry(location) {
  const l = (location || '').toLowerCase();
  if (l.includes('poland') || l.includes('warszawa') || l.includes('kraków') || l.includes('wrocław')) return 'Poland';
  if (l.includes('ukraine') || l.includes('київ') || l.includes('kyiv')) return 'Ukraine';
  if (l.includes('germany') || l.includes('deutschland')) return 'Germany';
  if (l.includes('netherlands') || l.includes('amsterdam')) return 'Netherlands';
  if (l.includes('united kingdom') || l.includes('london')) return 'UK';
  return 'EU';
}

function normalizeDate(raw) {
  if (!raw) return '';
  const now = new Date();
  const r   = (raw || '').toLowerCase();
  if (r.includes('hour') || r.includes('just now') || r.includes('minute')) {
    return now.toISOString().slice(0, 10);
  }
  const dayM  = r.match(/(\d+)\s*day/);
  const weekM = r.match(/(\d+)\s*week/);
  const monM  = r.match(/(\d+)\s*month/);
  if (dayM)  { now.setDate(now.getDate() - parseInt(dayM[1]));    return now.toISOString().slice(0, 10); }
  if (weekM) { now.setDate(now.getDate() - parseInt(weekM[1])*7); return now.toISOString().slice(0, 10); }
  if (monM)  { now.setMonth(now.getMonth() - parseInt(monM[1]));  return now.toISOString().slice(0, 10); }
  const d = new Date(raw);
  if (!isNaN(d)) return d.toISOString().slice(0, 10);
  return raw.slice(0, 10);
}
