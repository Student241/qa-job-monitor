'use strict';
/**
 * utils/notifyMessage.js
 * Формує текст сповіщення про завершений (щоденний, запланований) скан:
 * підсумок + список Perfect-match вакансій.
 */
const fs   = require('fs');
const path = require('path');
const { formatSalary } = require('./salary');

const MAX_LISTED = 10;

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildScanNotification(summary) {
  const runDir = summary?.runDir;
  let jobs = [];
  if (runDir) {
    try { jobs = JSON.parse(fs.readFileSync(path.join(runDir, 'jobs.json'), 'utf8')); } catch { /* ignore */ }
  }
  const perfectJobs = jobs.filter(j => j.match === 'perfect').slice(0, MAX_LISTED);
  const dateStr = new Date().toLocaleString('uk-UA');

  const subject = perfectJobs.length > 0
    ? `🎯 ${perfectJobs.length} Perfect-match — щоденний скан ${dateStr}`
    : `📋 Щоденний скан завершено — ${summary?.total ?? 0} вакансій`;

  const textLines = [];
  textLines.push('🔍 <b>QA Job Monitor — щоденний скан</b>');
  textLines.push(dateStr);
  textLines.push('');
  textLines.push(`Всього: <b>${summary?.total ?? 0}</b> · ⭐ Perfect: <b>${summary?.perfect ?? 0}</b> · ✓ Good: <b>${summary?.good ?? 0}</b>`);
  if (summary?.errorsCount > 0) textLines.push(`⚠️ Помилок джерел: ${summary.errorsCount}`);
  textLines.push('');

  if (perfectJobs.length > 0) {
    textLines.push('⭐ <b>Perfect-match вакансії:</b>');
    perfectJobs.forEach(j => {
      const sal = formatSalary(j.salaryParsed) || j.salary || '';
      textLines.push(`• <a href="${j.url}">${escapeHtml(j.title)}</a> — ${escapeHtml(j.company || '')}${sal ? ' · ' + escapeHtml(sal) : ''}`);
    });
  } else {
    textLines.push('Сьогодні без нових Perfect-match вакансій.');
  }

  const text = textLines.join('\n');
  const html = `<div style="font-family:-apple-system,sans-serif;font-size:14px;line-height:1.7">${textLines.map(l => l || '<br>').join('<br>')}</div>`;

  return { subject, text, html };
}

module.exports = { buildScanNotification };
