'use strict';
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  // === SOLID.JOBS RSS ===
  console.log('\n=== SOLID.JOBS RSS ===');
  await page.goto('https://solid.jobs/rss/job-offers', { waitUntil: 'domcontentloaded', timeout: 20000 });
  const content = await page.content();
  
  // Рахуємо items
  const itemCount = (content.match(/<item>/g) || []).length;
  console.log(`Items у RSS: ${itemCount}`);
  
  // Перші 500 символів
  const bodyText = await page.evaluate(() => document.body.innerText || document.documentElement.innerText);
  console.log('Перші 300 символів:');
  console.log(bodyText.slice(0, 300));

  // === ROCKETJOBS ===
  console.log('\n=== ROCKETJOBS ===');
  await page.goto('https://rocketjobs.pl/oferty-pracy?search=qa+engineer&remote=true', { 
    waitUntil: 'networkidle', timeout: 40000 
  });
  await page.waitForTimeout(3000);
  
  console.log(`Title: ${await page.title()}`);
  console.log(`URL: ${page.url()}`);
  
  // Шукаємо посилання на вакансії
  const links = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('a[href]'));
    return all
      .filter(a => a.href.includes('/oferta-pracy/'))
      .slice(0, 5)
      .map(a => ({ href: a.href, text: a.textContent.trim().slice(0, 60) }));
  });
  console.log('Посилання /oferta-pracy/:');
  links.forEach(l => console.log(` ${l.href}`));
  console.log(` text: ${links[0]?.text || 'n/a'}`);

  console.log('\nБраузер відкритий 30 сек...');
  await page.waitForTimeout(30000);
  await browser.close();
}

main().catch(e => { console.error(e.message); process.exit(1); });
