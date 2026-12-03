'use strict';
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page    = await context.newPage();

  // Перехоплюємо ВСІ запити
  page.on('response', async res => {
    const url = res.url();
    const status = res.status();
    // Ігноруємо статику, tiktok, analytics
    if (/\.(js|css|png|svg|woff|ico)/.test(url)) return;
    if (url.includes('tiktok') || url.includes('google') || url.includes('analytics')) return;
    if (status === 200) {
      try {
        const ct = res.headers()['content-type'] || '';
        if (!ct.includes('json')) return;
        const body = await res.json();
        const keys = Object.keys(body);
        console.log(`\n✓ [${status}] ${url.replace('https://rocketjobs.pl','')}`);
        console.log(`  keys: ${keys.join(', ')}`);
        // Шукаємо масив вакансій
        for (const k of keys) {
          if (Array.isArray(body[k]) && body[k].length > 0) {
            console.log(`  ${k}.length: ${body[k].length}`);
            const item = body[k][0];
            if (typeof item === 'object') {
              console.log(`  ${k}[0] keys: ${Object.keys(item).join(', ')}`);
              console.log(`  ${k}[0] title/name: ${item.title || item.name || '?'}`);
            }
          }
        }
        if (typeof body.count !== 'undefined') console.log(`  count: ${body.count}`);
      } catch {}
    }
  });

  console.log('=== Відкриваємо і заповнюємо пошук ===');
  await page.goto('https://rocketjobs.pl/oferty-pracy', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2000);

  // Заповнюємо пошук по placeholder
  const searchSel = 'input[placeholder*="Szukaj"], input[placeholder*="zawód"], input[placeholder*="keyword"]';
  await page.fill(searchSel, 'qa engineer');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  console.log('Натиснули Enter...');
  await page.waitForTimeout(5000);
  
  // Перевіряємо URL після пошуку
  console.log('\nURL після пошуку:', page.url());

  await browser.close();
}

main().catch(e => { console.error(e.message); process.exit(1); });
