'use strict';
/**
 * scripts/inject-extras.js
 * Додає до УЖЕ згенерованих сторінок output/run_*\/jobs.html дві нові можливості панелі
 * (📌 закріплення та діапазон зарплати). Нові рани отримують їх автоматично з output.js.
 *
 * Запуск: node scripts/inject-extras.js
 * Безпечно: ідемпотентно (маркер), перед першою правкою кладе копію jobs.html.pre-extras.bak.
 */
const fs = require('fs');
const path = require('path');
const { fetchRates, getUsdRate } = require('../utils/salary');
const { injectExtras, MARKER, MARKER_PREFIX } = require('../utils/toolbarExtras');

(async () => {
  // Свіжі курси, як і при скані; якщо мережі немає — вбудовані фолбеки (сторінка працює однаково)
  try { await fetchRates(); } catch { /* офлайн */ }
  const fx = getUsdRate();
  const outDir = path.join(__dirname, '..', 'output');
  let patched = 0, skipped = 0;
  for (const dir of fs.readdirSync(outDir)) {
    const file = path.join(outDir, dir, 'jobs.html');
    if (!dir.startsWith('run_') || !fs.existsSync(file)) continue;
    let html = fs.readFileSync(file, 'utf8');
    if (html.includes(MARKER)) { skipped++; continue; }
    const backup = file + '.pre-extras.bak';
    if (html.includes(MARKER_PREFIX) && fs.existsSync(backup)) {
      // стара версія вставки: беремо чисту сторінку з бекапу й вставляємо актуальну версію
      html = fs.readFileSync(backup, 'utf8');
    } else if (!fs.existsSync(backup)) {
      fs.writeFileSync(backup, html, 'utf8');
    }
    fs.writeFileSync(file, injectExtras(html, fx), 'utf8');
    patched++;
    console.log('patched', path.join(dir, 'jobs.html'));
  }
  console.log(`done: patched ${patched}, already up to date ${skipped}`);
})();
