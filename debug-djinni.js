/**
 * Діагностика Djinni — запускай окремо:
 * node debug-djinni.js
 *
 * Відкриє браузер (видимий), зайде на Djinni і покаже
 * що реально є на сторінці — назви класів, кількість елементів.
 */
'use strict';

const { chromium } = require('playwright');

async function main() {
  console.log('Відкриваю браузер...');

  const browser = await chromium.launch({
    headless: false, // видимий браузер
    args: ['--no-sandbox'],
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    viewport: { width: 1440, height: 900 },
  });

  const page = await context.newPage();

  const url = 'https://djinni.co/jobs/?primary_keyword=QA+Engineer&employment=remote';
  console.log(`\nЙду на: ${url}`);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);

  console.log('\n=== ДІАГНОСТИКА DJINNI ===\n');

  // Перевіряємо різні селектори
  const selectors = [
    'ul.list-jobs > li.list-jobs__item',
    'li.list-jobs__item',
    '[class*="job-list-item"]',
    '[class*="JobItem"]',
    '[class*="vacancy"]',
    'article',
    'li[class*="job"]',
    'div[class*="job"]',
    'a[href*="/jobs/"]',
  ];

  for (const sel of selectors) {
    const count = await page.$$(sel).then(els => els.length).catch(() => 0);
    const icon  = count > 0 ? '✓' : '✗';
    console.log(`${icon} "${sel}" → ${count} елементів`);
  }

  // Виводимо HTML першого li або div що схожий на вакансію
  const bodySnippet = await page.evaluate(() => {
    // Шукаємо будь-який список з вакансіями
    const candidates = [
      document.querySelector('ul.list-jobs'),
      document.querySelector('[class*="jobs-list"]'),
      document.querySelector('main'),
    ].filter(Boolean);

    if (candidates[0]) {
      return candidates[0].innerHTML.slice(0, 2000);
    }
    return document.body.innerHTML.slice(0, 2000);
  });

  console.log('\n=== HTML SNIPPET (перші 2000 символів) ===');
  console.log(bodySnippet);

  console.log('\n\nБраузер залишається відкритим 30 секунд — подивись на сторінку.');
  console.log('Натисни Ctrl+C щоб закрити раніше.\n');

  await page.waitForTimeout(30000);
  await browser.close();
}

main().catch(err => {
  console.error('Помилка:', err.message);
  process.exit(1);
});
