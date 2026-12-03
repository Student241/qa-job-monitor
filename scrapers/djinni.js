'use strict';
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { loadCredentials } = require('../utils/credentials');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE = 'djinni';
const BASE   = 'https://djinni.co';

const DEFAULT_SEARCH_URL = `${BASE}/jobs/?search_type=basic-search&primary_keyword=QA`;

// Перемикач стратегії пошуку — лишений як явний флаг, щоб повернутись на
// старий all_keywords-підхід одним рядком, якщо з region-пошуком щось піде
// не так (нічого не видалено, buildSearchUrlsLegacy нижче лишилась робочою).
const USE_REGION_SEARCH = true;

// Djinni показує на кожній картці, кого компанія розглядає як кандидата
// (.location-text): "Україна" / "Україна (Львів)" — тільки кандидати з України;
// "Країни Європи та Україна", "Весь світ", "Польща" — це вже підходить для
// Warsaw/Remote EU профілю. Виключаємо тільки "Україна"-варіант (з містом чи без).
const EXCLUDED_LOCATIONS = ['Україна'];
const KNOWN_WORKTYPES = ['Тільки віддалено', 'Тільки офіс', 'Гібридний формат роботи', 'Часткова віддалена робота'];

function isLocationExcluded(locationText) {
  const base = (locationText || '').split('(')[0].trim();
  return EXCLUDED_LOCATIONS.includes(base);
}

/**
 * Більшість вакансій на Djinni НЕ показують зарплату на сторінці списку
 * результатів (`.public-salary-item` порожній) — але якщо залогінений
 * кандидат має заповнений профіль із зарплатними очікуваннями, сторінка
 * КОНКРЕТНОЇ вакансії часто показує реальну вилку роботодавця у вигляді
 * порівняння "<вилка> | Ваші очікування: $N" — підтверджено живим прогоном:
 * 6 з 15 випадкових вакансій показали вилку саме так (а не на картці списку).
 * Текстовий пошук (а не CSS-клас) — стійкіше до змін верстки Bootstrap-класів.
 */
async function extractDetailSalary(page) {
  try {
    const text = await page.$eval('body', el => el.innerText).catch(() => '');
    const idx = text.indexOf('Ваші очікування');
    if (idx === -1) return '';
    const before = text.slice(Math.max(0, idx - 60), idx);
    const matches = before.match(/\$[\d,]+(?:\s*[-–]\s*\$?[\d,]+)?/g);
    return matches && matches.length ? matches[matches.length - 1] : '';
  } catch {
    return '';
  }
}

/**
 * Перетворює sourceOverrides з профілю на реальні URL пошуку Djinni.
 *
 * ВАЖЛИВО (знайдено при дослідженні — перевірено живим браузером, не вгадано):
 * `primary_keyword` — це НЕ довільний текст, а закритий список категорій
 * Djinni (обирається зі спадного списку "Select category" на сайті). Значення
 * "QA" — справжня категорія й працює. Але "QA+Engineer", "QA+Lead",
 * "Quality+Assurance" (те, що зараз прописано в профілях) — НЕ валідні
 * категорії: Djinni мовчки ігнорує невідомий primary_keyword і повертає
 * дефолтний нефільтрований список вакансій (без помилки — тому це роками
 * лишалось непоміченим).
 *
 * Реальні поля повнотекстового пошуку — `all_keywords` (усі слова, AND) і
 * окреме `exclude_keywords` (виключити) — обидва підтверджено робочими.
 * Тому тут кожен override (і "category", і "text") конвертується в
 * all_keywords/exclude_keywords, а не в primary_keyword.
 */
function buildSearchUrlsLegacy(overrides) {
  if (!overrides || !overrides.length) return [DEFAULT_SEARCH_URL];

  return overrides.map(o => {
    const raw = o.type === 'category' ? (o.primary_keyword || '') : (o.keywords || '');
    const tokens = raw.replace(/\+/g, ' ').split(/\s+/).filter(Boolean);
    const positive = tokens.filter(t => !t.startsWith('-'));
    const negative = tokens.filter(t => t.startsWith('-')).map(t => t.slice(1)).filter(Boolean);
    if (!positive.length) return null; // override без реального ключового слова — нема що шукати

    let url = `${BASE}/jobs/?search_type=basic-search&all_keywords=${encodeURIComponent(positive.join(' '))}`;
    if (negative.length) url += `&exclude_keywords=${encodeURIComponent(negative.join(' '))}`;
    return url;
  }).filter(Boolean);
}

// Справжні категорії Djinni в групі "QA" (знайдено живим запитом до
// /jobs/ — дерево категорій у <script class="tms-data"> на сторінці):
// "QA" (мітка "QA Manual"), "QA Automation", "QA Hardware / Embedded".
// Профілі зараз шлють невалідний primary_keyword ("QA+Engineer" тощо, той
// самий баг, що й у старому підході) — тому дефолт тут завжди справжня
// категорія "QA" (Manual), якщо override явно не каже інше через новий тип
// override {type:'djinniCategory', value:'QA Automation'}.
const DJINNI_QA_CATEGORIES = ['QA', 'QA Automation', 'QA Hardware / Embedded'];
const DEFAULT_CATEGORY = 'QA';

// Три реальні значення параметра "Регіон" на Djinni (region_worldwide /
// region_eu / region_other radio-кнопки — region_ukr свідомо НЕ береться,
// бо нам не треба вакансії "тільки для кандидатів з України"). Це той самий
// набір, що раніше вручну імітувався пост-фільтром по .location-text —
// тепер Djinni фільтрує сам, на своєму боці (менше зайвих запитів).
const SEARCH_REGIONS = ['worldwide', 'eu', 'other'];

// Очевидне сміття для рівня Manual/Middle/Senior — не рівень профілю
// (той фільтрується через wrongRoles/scorer в 'all'-режимі свідомо НЕ
// застосовується, це окреме рішення), а рівень позиції, який ніколи не
// підходить для досвідченого QA. Надсилається в exclude_keywords Djinni —
// фільтрація на їхньому боці, а не прихований пост-фільтр на нашому (щоб
// не повторити баг з activeMinusWords, який мовчки різав 'all'-режим —
// див. коментар у core/scan.js).
const JUNIOR_LEVEL_EXCLUDE = ['junior', 'trainee', 'intern', 'стажист', 'стажер', 'студент'];

function buildSearchUrlsByRegion(overrides) {
  const categoryOverride = (overrides || []).find(o => o.type === 'djinniCategory');
  const category = DJINNI_QA_CATEGORIES.includes(categoryOverride?.value)
    ? categoryOverride.value
    : DEFAULT_CATEGORY;

  const extraExclude = (overrides || []).find(o => o.type === 'djinniExclude')?.words || [];
  const excludeWords = [...new Set([...JUNIOR_LEVEL_EXCLUDE, ...extraExclude])];
  const excludeParam = excludeWords.length ? `&exclude_keywords=${encodeURIComponent(excludeWords.join(' '))}` : '';

  return SEARCH_REGIONS.map(region =>
    `${BASE}/jobs/?primary_keyword=${encodeURIComponent(category)}&region=${region}${excludeParam}`
  );
}

module.exports = async function scrapeDjinni(page, opts = {}) {
  const jobs      = [];
  const seen      = new Set();
  const maxPages  = opts.maxPages || 1;
  const titleKw   = opts.titleMustMatch || null;
  const searchUrls = USE_REGION_SEARCH
    ? buildSearchUrlsByRegion(opts.sourceOverrides?.djinni)
    : buildSearchUrlsLegacy(opts.sourceOverrides?.djinni);

  const creds = loadCredentials();
  let loggedIn = false;
  if (creds.djinni) loggedIn = await loginDjinni(page, creds.djinni);

  logger.info(SOURCE, `${searchUrls.length} запит(и) · max ${maxPages === 999 ? '∞' : maxPages} стор кожен`);

  for (const baseUrl of searchUrls) {
  for (let p = 1; p <= maxPages; p++) {
    const url = p === 1 ? baseUrl : `${baseUrl}&page=${p}`;
    opts.onProgress?.(`Djinni стор ${p}`);
    logger.info(SOURCE, `Page ${p}: ${url}`);

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(800 + Math.random() * 600);

      const cardCount = await page.$$eval('div[id^="job-item-"]', els => els.length).catch(() => 0);
      if (cardCount === 0) {
        logger.info(SOURCE, `No cards on page ${p} — stopping`);
        break;
      }

      const items = await page.$$eval('div[id^="job-item-"]', (cards, knownWorkTypes) => cards.map(card => {
        const linkEl      = card.querySelector('a.job_item__header-link, a[class*="header-link"]');
        const titleEl     = card.querySelector('h2.job-item__position, h2[class*="position"]');
        const companyEl   = card.querySelector('span.text-gray-800');
        const salaryNumEl = card.querySelector('.public-salary-item, [class*="public-salary"]');
        const salarySymEl = card.querySelector('span.text-body-tertiary');
        const locationEl  = card.querySelector('.location-text');
        const workTypeEls = Array.from(card.querySelectorAll('span.text-nowrap'));
        const workTypeText = workTypeEls
          .map(e => e.textContent.trim())
          .find(t => knownWorkTypes.some(k => t.includes(k))) || '';
        const tagEls      = card.querySelectorAll('a[class*="job-tag"], span[class*="job-tag"]');
        const tags        = Array.from(tagEls).map(t => t.textContent.trim()).filter(t => t && t.length < 30);
        const dateEl      = card.querySelector('span[title], time');
        const href        = linkEl?.getAttribute('href') || '';
        // Картка вже містить (обрізаний) опис вакансії — не треба відкривати сторінку вакансії окремо.
        const descEl      = card.querySelector('.js-truncated-text, [id^="job-description-"]');
        return {
          title:        titleEl?.textContent?.trim() || linkEl?.textContent?.trim() || '',
          url:          href ? (href.startsWith('http') ? href : 'https://djinni.co' + href) : '',
          company:      companyEl?.textContent?.trim() || '',
          salary:       salaryNumEl?.textContent?.trim() || '',
          salarySymbol: salarySymEl?.textContent?.trim() || '',
          location:     locationEl ? locationEl.textContent.replace(/\s+/g, ' ').trim() : '',
          workType:     workTypeText,
          tags,
          posted:       dateEl?.getAttribute('title') || dateEl?.textContent?.trim() || '',
          description:  descEl ? descEl.textContent.replace(/\s+/g, ' ').trim() : '',
        };
      }), KNOWN_WORKTYPES);

      let newOnPage = 0;
      let skippedByLocation = 0;
      let detailVisited = false;
      // Зарплату з deталі-сторінки дістаємо лише коли залогінені (без цього
      // Djinni взагалі не показує вилку роботодавця) і коли картка списку
      // вже НЕ дала публічної зарплати — щоб не дублювати зайвий запит там,
      // де число вже й так є.
      const canVisitDetail = loggedIn;
      for (const item of items) {
        if (!item.title || !item.url || seen.has(item.url)) continue;
        if (!isTitleMatch(item.title, titleKw)) { logger.debug(SOURCE, `SKIP: "${item.title}"`); continue; }
        if (isLocationExcluded(item.location)) {
          logger.debug(SOURCE, `SKIP (location): "${item.title}" — ${item.location}`);
          skippedByLocation++;
          continue;
        }
        seen.add(item.url);
        newOnPage++;

        let salaryRaw = item.salary || item.salarySymbol;
        if (!item.salary && canVisitDetail) {
          opts.onProgress?.(`Djinni зарплата: "${item.title.slice(0, 40)}"`);
          try {
            await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
            await page.waitForTimeout(500 + Math.random() * 400);
            const detailSalary = await extractDetailSalary(page);
            if (detailSalary) salaryRaw = detailSalary;
            detailVisited = true;
          } catch (err) {
            logger.debug(SOURCE, `Не вдалось дістати зарплату з деталі-сторінки ${item.url}: ${err.message}`);
          }
        }

        jobs.push({
          source:        SOURCE,
          title:         item.title,
          url:           item.url,
          company:       item.company,
          country:       item.location,
          location:      item.location || 'Remote',
          salary:        salaryRaw,
          salaryParsed:  parseSalary(salaryRaw),
          workType:      normalizeWorkType(item.workType),
          cooperation:   detectCoop(item.tags),
          posted:        item.posted,
          expires:       '',
          technologies:  extractTech(item.tags),
          description:   item.description || '',
          requirements:  '',
          searchKeyword: decodeURIComponent(new URL(baseUrl).searchParams.get('all_keywords') || 'QA'),
          scrapedAt:     new Date().toISOString(),
        });
      }

      logger.info(SOURCE, `+${newOnPage} new QA, -${skippedByLocation} виключено по локації (${items.length} total on page)`);

      // Якщо заходили на сторінки вакансій за зарплатою — браузер зараз НЕ на
      // сторінці списку, повертаємось перед перевіркою кнопки "наступна".
      if (detailVisited) {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(400);
      }

      // Перевіряємо чи є наступна сторінка
      const hasNext = await page.$(
        'a[aria-label="next"], li.page-item:last-child:not(.disabled) a'
      ).catch(() => null);

      if (!hasNext) {
        logger.info(SOURCE, `No next page — end of results (${p} pages total)`);
        break;
      }

      if (newOnPage === 0 && items.length > 0) {
        logger.info(SOURCE, `All items already seen — stopping`);
        break;
      }

      await page.waitForTimeout(1500 + Math.random() * 1000);
    } catch (err) {
      logger.error(SOURCE, `Error page ${p}: ${err.message}`);
      break;
    }
  }
  }

  logger.info(SOURCE, `Total Djinni QA jobs: ${jobs.length}`);
  return jobs;
};

/**
 * Повертає true/false — чи дійсно залогінились (а не просто "спробували").
 * Важливо знати напевне: якщо логін мовчки не спрацював (капча/антибот),
 * сторінка вакансії рендериться як для анонімного відвідувача — без
 * персоналізованого порівняння зарплати, і відвідувати деталі-сторінки
 * заради зарплати тоді безглуздо (зайвий час, нуль користі).
 */
async function loginDjinni(page, creds) {
  logger.info(SOURCE, 'Logging in...');
  try {
    await page.goto('https://djinni.co/login', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1000);
    await page.fill('input[name="email"], input[type="email"]', creds.email);
    await page.fill('input[name="password"], input[type="password"]', creds.password);
    await page.click('button[type="submit"]');
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const ok = await page.$('a[href*="/my/dashboard"], a[href*="/logout"]').catch(() => null);
    logger.info(SOURCE, ok ? 'Login OK' : 'Login may have failed');
    return !!ok;
  } catch (err) {
    logger.error(SOURCE, 'Login error', { error: err.message });
    return false;
  }
}

function normalizeWorkType(text) {
  const t = (text || '').toLowerCase();
  if (t.includes('віддалено') || t.includes('remote')) return 'remote';
  if (t.includes('гібрид')    || t.includes('hybrid')) return 'hybrid';
  if (t.includes('офіс')      || t.includes('office')) return 'onsite';
  return ''; // невідомо — краще порожньо, ніж хибне значення за замовчуванням
}

function detectCoop(tags) {
  const text = tags.join(' ').toLowerCase();
  if (text.includes('b2b'))       return 'B2B';
  if (text.includes('full-time')) return 'Full-time';
  if (text.includes('part-time')) return 'Part-time';
  return 'Full-time';
}

function extractTech(tags) {
  const knownTech = [
    'selenium','cypress','playwright','postman','jira','confluence',
    'testrail','testlink','sql','python','javascript','typescript',
    'java','rest api','graphql','mobile','ios','android','k6','allure',
    'appium','charles','swagger','jenkins','docker','git','zephyr','xray',
  ];
  return tags.filter(t => {
    const tl = t.toLowerCase();
    return knownTech.some(k => tl.includes(k)) || /^[A-Z]/.test(t);
  }).slice(0, 10);
}
