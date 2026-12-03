/**
 * Діагностика JustJoin — запускай: node debug-justjoin.js
 * Показує реальну структуру DOM карток вакансій
 */
'use strict';
const { chromium } = require('playwright');
 
async function main() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
 
  const url = 'https://justjoin.it/job-offers?keyword=qa+engineer&workplaceType=remote&orderBy=newest';
  console.log(`\nЙду на: ${url}`);
  await page.goto(url, { waitUntil: 'networkidle', timeout: 40000 });
  await page.waitForTimeout(4000);
 
  // Cookie
  try {
    await page.click('button[id*="accept"], #onetrust-accept-btn-handler', { timeout: 3000 });
    await page.waitForTimeout(1000);
  } catch {}
 
  // Скролимо трохи
  await page.evaluate(() => window.scrollTo(0, 1000));
  await page.waitForTimeout(2000);
 
  console.log('\n=== СЕЛЕКТОРИ ===');
  const selectors = [
    'a[href*="/job-offer/"]',
    'a[href*="/job-offers/"]',
    '[data-testid*="offer"]',
    '[data-testid*="job"]',
    'div[class*="JobOffer"]',
    'div[class*="offer-card"]',
    'li[class*="offer"]',
    'article',
    '[class*="OfferCard"]',
    '[class*="ListItem"]',
  ];
 
  for (const sel of selectors) {
    const count = await page.$$(sel).then(e => e.length).catch(() => 0);
    console.log(`${count > 0 ? '✓' : '✗'} "${sel}" → ${count}`);
  }
 
  // Знаходимо всі посилання з href /job-offer/ і виводимо перші 5
  const links = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('a[href*="/job-offer"]'));
    return all.slice(0, 5).map(a => ({
      href: a.href,
      text: a.textContent.trim().slice(0, 80),
      parentClass: a.parentElement?.className?.slice(0, 100),
      grandClass: a.parentElement?.parentElement?.className?.slice(0, 100),
    }));
  });
 
  console.log('\n=== ПЕРШІ 5 ПОСИЛАНЬ /job-offer/ ===');
  links.forEach((l, i) => console.log(`${i+1}. href: ${l.href}\n   text: ${l.text}\n   parent: ${l.parentClass}\n`));
 
  // HTML шматок списку вакансій
  const snippet = await page.evaluate(() => {
    // Шукаємо список з вакансіями
    const candidates = [
      document.querySelector('[data-testid="virtuoso-item-list"]'),
      document.querySelector('ul[class*="offers"]'),
      document.querySelector('div[class*="offers-list"]'),
      document.querySelector('main'),
    ].filter(Boolean);
    return candidates[0]?.innerHTML?.slice(0, 3000) || document.body.innerHTML.slice(0, 3000);
  });
 
  console.log('\n=== HTML SNIPPET ===');
  console.log(snippet);
 
  console.log('\nБраузер відкритий 30 сек...');
  await page.waitForTimeout(30000);
  await browser.close();
}
 
main().catch(e => { console.error(e.message); process.exit(1); });
 