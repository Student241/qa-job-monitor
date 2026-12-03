#!/usr/bin/env node
'use strict';
/**
 * scripts/smoke-test.js
 * Перевіряє, чи кожне джерело реально повертає вакансії на простий,
 * стабільний запит (maxPages:1, загальні QA-ключові слова).
 *
 * Захист від "0 вакансій і ніхто не помітив" — саме так одного разу
 * місяцями непомітно ламались robotaua (зміна формату посилань) і
 * nofluffjobs (CloudFront почав блокувати Playwright). Див. docs/ROADMAP.md,
 * Фаза 0.
 *
 * Запуск: node scripts/smoke-test.js  (або npm run smoke-test)
 * Exit code: 0 — усі "суворі" джерела ОК; 1 — хоч одне повернуло 0/впало з помилкою.
 */
const { chromium } = require('playwright-extra');
const stealthPlugin = require('puppeteer-extra-plugin-stealth');
chromium.use(stealthPlugin());

const { SOURCES } = require('../core/constants');
const logger = require('../utils/logger');

const TIMEOUT_MS = 60000;
const GENERIC_KEYWORDS = ['qa', 'qc', 'quality', 'tester', 'testing'];

// Ці джерела вимагають ручної дії (Cloudflare-виклик, логін) — 0/помилка тут
// не рахуємо як провал усього smoke-тесту, лише повідомляємо статус окремо.
const MANUAL_SOURCES = new Set(['linkedin', 'theprotocol']);

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout після ${ms / 1000}s`)), ms)),
  ]);
}

async function testSource(src, page) {
  const t0 = Date.now();
  try {
    const jobs = await withTimeout(
      src.fn(page, { maxPages: 1, titleMustMatch: GENERIC_KEYWORDS }),
      TIMEOUT_MS,
    );
    return { ok: Array.isArray(jobs) && jobs.length > 0, count: jobs?.length ?? 0, elapsed: Date.now() - t0, error: null };
  } catch (err) {
    return { ok: false, count: 0, elapsed: Date.now() - t0, error: err.message };
  }
}

async function main() {
  logger.clearLog();
  console.log('🔍 Smoke-test джерел QA Job Monitor');
  console.log(`   ${SOURCES.length} джерел · перевірка "чи повертає > 0 вакансій на простий запит"\n`);

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
  });
  const results = [];

  for (const src of SOURCES) {
    process.stdout.write(`  ${src.value.padEnd(20)} ... `);
    const page = await browser.newPage({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      viewport: { width: 1440, height: 900 },
    });
    const r = await testSource(src, page);
    await page.close().catch(() => {});
    results.push({ ...r, source: src.value, manual: MANUAL_SOURCES.has(src.value) });

    const secs = (r.elapsed / 1000).toFixed(1) + 's';
    if (r.ok) {
      console.log(`✅ ${r.count} вакансій (${secs})`);
    } else if (MANUAL_SOURCES.has(src.value)) {
      console.log(`⚠️  ${r.error ? r.error : '0 вакансій'} — потребує ручної верифікації, не критично (${secs})`);
    } else {
      console.log(`❌ ${r.error ? 'ПОМИЛКА: ' + r.error : '0 вакансій'} (${secs})`);
    }
  }

  await browser.close();

  const strict = results.filter(r => !r.manual);
  const failed = strict.filter(r => !r.ok);
  const manualIssues = results.filter(r => r.manual && !r.ok);

  console.log('\n' + '─'.repeat(60));
  console.log(`Підсумок: ${strict.length - failed.length}/${strict.length} джерел ОК` +
    (manualIssues.length ? ` (+ ${manualIssues.length} ручних, не враховано в підсумку)` : ''));

  if (failed.length > 0) {
    console.log('\n❌ Проблемні джерела (потребують уваги):');
    failed.forEach(r => console.log(`   - ${r.source}: ${r.error || '0 вакансій'}`));
    process.exitCode = 1;
  } else {
    console.log('✅ Усі "суворі" джерела здорові.');
  }
}

main().catch(err => {
  console.error('Критична помилка smoke-тесту:', err.message);
  process.exit(1);
});
