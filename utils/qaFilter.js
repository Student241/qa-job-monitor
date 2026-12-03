'use strict';
/**
 * utils/qaFilter.js
 * Shared QA title filter used by all scrapers.
 * Single source of truth — edit here, applies everywhere.
 */

const QA_TITLE_KEYWORDS = [
  // EN generic
  'qa', 'qc', 'quality assurance', 'quality control', 'quality engineer',
  // EN roles
  'tester', 'testing', 'test engineer', 'test specialist', 'test lead',
  'test manager', 'test analyst', 'test architect', 'verification engineer',
  // UA
  'тестувальник', 'тестировщик', 'контроль якості', 'забезпечення якості',
  // PL
  'tester oprogramowania', 'inżynier testów', 'kontrola jakości',
  'zapewnienie jakości', 'tester manualny', 'tester automatyzujący',
  // Abbreviations (standalone to avoid false positives)
];

function isQATitle(title) {
  const t = (title || '').toLowerCase();
  return QA_TITLE_KEYWORDS.some(kw => t.includes(kw));
}

/**
 * Перевіряє title проти довільного списку ключових слів (для профілів).
 * Якщо keywords не передано — fallback на isQATitle.
 */
function isTitleMatch(title, keywords) {
  if (!keywords || keywords.length === 0) return isQATitle(title);
  const t = (title || '').toLowerCase();
  return keywords.some(kw => t.includes(kw.toLowerCase()));
}

module.exports = { QA_TITLE_KEYWORDS, isQATitle, isTitleMatch };
