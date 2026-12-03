/**
 * Генератор archive.html — історична аналітика "за весь час" (активні +
 * архівовані заявки разом) і сам список архівованих вакансій із можливістю
 * відновити ("Повернути") чи стерти назавжди.
 */
const fs   = require('fs');
const path = require('path');
const { getAllArchived, getHistoryStats, STATUSES } = require('./registry');
const { THEME_CSS } = require('./theme');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');

const STATUS_COLORS = {
  applied:         '#38bdf8',
  screening:       '#a855f7',
  tech_interview:  '#f59e0b',
  test_task:       '#fb923c',
  final_interview: '#0ea5e9',
  offer:           '#10b981',
  offer_accepted:  '#16a34a',
  offer_declined:  '#87929a',
  rejected:        '#f43f5e',
  withdrawn:       '#64748b',
  no_response:     '#a78bfa',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtDate(iso) {
  const d = (iso || '').slice(0, 10);
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (d || '—');
}

// Проста inline-SVG бар-діаграма щомісячної динаміки подач — без зовнішніх
// бібліотек (сторінка має лишатись самодостатньою, як jobs.html/applied.html).
function buildMonthlyChart(byMonth) {
  const months = Object.keys(byMonth).sort();
  if (!months.length) return '<p class="empty-chart">Ще немає даних для графіка.</p>';
  const max = Math.max(...months.map(m => byMonth[m]), 1);
  const W = 720, H = 140, barW = Math.min(44, (W - 20) / months.length - 8);
  const gap = (W - barW * months.length) / (months.length + 1);
  const bars = months.map((m, i) => {
    const val = byMonth[m];
    const h = Math.round((val / max) * (H - 30));
    const x = gap + i * (barW + gap);
    const y = H - 20 - h;
    const label = m.slice(2).replace('-', '.');
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="3" fill="var(--accent)" opacity="0.85"/>
      <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="10" fill="var(--text2)" font-family="var(--font-mono)">${val}</text>
      <text x="${x + barW / 2}" y="${H - 6}" text-anchor="middle" font-size="9.5" fill="var(--text3)" font-family="var(--font-mono)">${label}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg">${bars}</svg>`;
}

module.exports = function generateArchivePage() {
  const archived = getAllArchived();
  const stats    = getHistoryStats();

  const statusOptions = Object.entries(STATUSES)
    .map(([k, label]) => `<option value="${k}" style="color:${STATUS_COLORS[k]}">${label}</option>`).join('');

  const sourceRows = Object.entries(stats.bySource)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([src, s]) => {
      const interviewPct = s.total ? Math.round(s.reachedInterview / s.total * 100) : 0;
      const offerPct     = s.total ? Math.round(s.offers / s.total * 100) : 0;
      return `<tr><td><span class="src src-${esc(src)}">${esc(src)}</span></td>
        <td class="num">${s.total}</td><td class="num">${s.reachedInterview}</td>
        <td class="num">${interviewPct}%</td><td class="num">${s.offers}</td>
        <td class="num">${offerPct}%</td><td class="num">${s.rejected}</td></tr>`;
    }).join('');

  const rows = archived.map((job) => {
    const title   = job.title   || '—';
    const company = job.company || '—';
    const source  = job.source  || '—';
    const salary  = job.salary  || '—';
    const url     = job.url     || '#';
    const status  = job.status  || 'applied';
    const appliedAt = fmtDate(job.appliedAt);
    const archivedAt = fmtDate(job.archivedAt);
    return `<tr data-url="${esc(url)}">
      <td><a href="${esc(url)}" target="_blank" class="job-link">${esc(title)}</a></td>
      <td>${esc(company)}</td>
      <td><span class="src src-${esc(source)}">${esc(source)}</span></td>
      <td class="salary">${esc(salary)}</td>
      <td>${appliedAt}</td>
      <td>${archivedAt}</td>
      <td><span class="status-pill" style="color:${STATUS_COLORS[status]};border-color:${STATUS_COLORS[status]}">${esc(STATUSES[status] || status)}</span></td>
      <td><button type="button" class="btn-tiny" onclick="unarchiveJob(this)" title="Повернути в активний список Подані">↩ Повернути</button></td>
      <td><button type="button" class="btn-tiny btn-delete" onclick="deleteArchivedJob(this)" title="Видалити назавжди">🗑</button></td>
    </tr>`;
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8">
<title>Архів — QA Job Monitor</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">
${THEME_CSS}
<style>
  body{padding:0}
  .page-wrap{padding:20px}
  h1 { font-size: 18px; margin-bottom: 2px; color: #f8fafc; font-weight: 600; letter-spacing:-.01em; }
  h2 { font-size: 14px; margin: 28px 0 10px; color: #f1f5f9; font-weight: 600; }
  .subtitle { color: var(--text3); font-size: 11.5px; margin-bottom: 20px; font-family: var(--font-mono); }
  #serverWarning { display:none; background:var(--red-container); border:1px solid var(--red); color:#fda4af;
    border-radius:var(--radius-md); padding:10px 16px; margin-bottom:16px; font-size:13px; }
  .stats { display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; }
  .stat { background: var(--surface-low); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 10px 16px; min-width: 110px; }
  .stat-num { font-size: 22px; font-weight: 700; font-family: var(--font-mono); letter-spacing:-.02em; }
  .stat-label { font-size: 10.5px; color: var(--text2); text-transform:uppercase; letter-spacing:.04em; font-weight:600; margin-top:2px; }
  .stat.sc-offer .stat-num { color: var(--green); }
  .stat.sc-reject .stat-num { color: var(--red); }
  .stat.sc-active .stat-num { color: var(--accent); }
  .stat.sc-amber .stat-num { color: var(--amber); }
  .chart-card { background: var(--surface-low); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 16px; margin-bottom: 24px; }
  .chart-svg { width: 100%; height: auto; display:block; }
  .empty-chart { color: var(--text3); font-size: 12.5px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; background:var(--bg2); border:1px solid var(--border); border-radius:var(--radius-lg); overflow:hidden; }
  th { background: var(--surface-high); color: var(--text3); font-weight: 600; text-align: left;
    padding: 9px 12px; border-bottom: 1px solid var(--border); white-space: nowrap;
    font-family: var(--font-mono); font-size:10px; text-transform:uppercase; letter-spacing:.04em; }
  td { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,.04); vertical-align: middle; }
  td.num { text-align: right; font-family: var(--font-mono); }
  tr:hover td { background: rgba(56,189,248,.05); }
  a.job-link { color: var(--accent); text-decoration: none; font-weight:600; }
  a.job-link:hover { text-decoration: underline; }
  .salary { color: var(--green); font-weight: 600; font-family: var(--font-mono); }
  .src { display: inline-block; padding: 2px 8px; border-radius: var(--radius-sm); font-family: var(--font-mono); font-size: 9.5px; font-weight: 700; text-transform:uppercase; letter-spacing:.03em; }
  .src-pracuj    { background:rgba(56,189,248,.14); color:#7dd3fc; }
  .src-justjoin  { background:var(--green-container); color:#6ee7b7; }
  .src-djinni    { background:rgba(168,85,247,.16); color:#d8b4fe; }
  .src-dou       { background:rgba(56,189,248,.14); color:#7dd3fc; }
  .src-workua     { background:var(--green-container); color:#86efac; }
  .src-robotaua   { background:var(--green-container); color:#6ee7b7; }
  .src-nofluffjobs{ background:rgba(45,212,191,.14); color:#5eead4; }
  .src-theprotocol{ background:rgba(168,85,247,.16); color:#d8b4fe; }
  .src-solidjobs  { background:rgba(45,212,191,.14); color:#5eead4; }
  .src-rocketjobs { background:rgba(168,85,247,.16); color:#c4b5fd; }
  .src-ministryoftesting { background:var(--red-container); color:#fda4af; }
  .status-pill { display:inline-block; padding:2px 9px; border-radius:999px; border:1px solid; font-size:11px; font-weight:600; }
  .empty { text-align: center; padding: 60px; color: var(--text3); }
  .count-label { color: var(--text3); font-size: 11.5px; margin-left: auto; font-family: var(--font-mono); }
  .btn-tiny { background:var(--surface-container); border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--text2);
    padding:3px 8px; font-size:11px; cursor:pointer; }
  .btn-tiny:hover { border-color: var(--accent); color: var(--text); }
  .btn-delete:hover { border-color: var(--red); background: var(--red-container); }
  .toolbar { background:var(--surface-low); border:1px solid var(--border); border-radius:var(--radius-lg); padding:10px; display: flex; gap: 10px; margin-bottom: 16px; align-items: center; flex-wrap: wrap; }
</style>
</head>
<body>
<nav class="topnav">
  <div class="topnav-brand">
    <span class="topnav-dot"></span>
    <span class="topnav-title">🔍 QA Jobs Monitor</span>
  </div>
  <div class="topnav-links">
    <a href="/">Вакансії (Таблиця)</a>
    <a href="/">Налаштування сканера (Профілі)</a>
    <a href="/applied.html">Подані</a>
    <a href="/later.html">Пізніше</a>
    <a class="active" href="#">Архів</a>
  </div>
</nav>
<div class="page-wrap">
<h1>🗄 Архів і статистика за весь час</h1>
<p class="subtitle">Активні + архівовані заявки разом · ${stats.total} заявок усього</p>

<div id="serverWarning">⚠️ Сервер менеджменту не запущено — відновлення/видалення не збережуться. Запусти <code>node server.js</code> (або <code>npm run server</code>) у папці проєкту.</div>

<div class="stats">
  <div class="stat"><div class="stat-num">${stats.total}</div><div class="stat-label">Подано за весь час</div></div>
  <div class="stat sc-active"><div class="stat-num">${stats.activeCount}</div><div class="stat-label">Ще в роботі</div></div>
  <div class="stat"><div class="stat-num">${stats.archivedCount}</div><div class="stat-label">В архіві</div></div>
  <div class="stat sc-offer"><div class="stat-num">${stats.offersCount}</div><div class="stat-label">Оферів (${stats.offerRate}%)</div></div>
  <div class="stat sc-reject"><div class="stat-num">${stats.rejectedCount}</div><div class="stat-label">Відмов (${stats.rejectionRate}%)</div></div>
  <div class="stat sc-amber"><div class="stat-num">${stats.noResponseCount}</div><div class="stat-label">Без відповіді</div></div>
  <div class="stat"><div class="stat-num">${stats.avgFirstResponseDays ?? '—'}</div><div class="stat-label">Днів до 1-ї відповіді</div></div>
  <div class="stat"><div class="stat-num">${stats.avgOutcomeDays ?? '—'}</div><div class="stat-label">Днів до результату</div></div>
</div>

<h2>📈 Динаміка подач за місяцями</h2>
<div class="chart-card">${buildMonthlyChart(stats.byMonth)}</div>

<h2>📊 Конверсія по джерелах (за весь час)</h2>
<table>
<thead><tr><th>Джерело</th><th class="num">Подано</th><th class="num">До співбесіди</th><th class="num">% конверсії</th><th class="num">Оферів</th><th class="num">% оферів</th><th class="num">Відмов</th></tr></thead>
<tbody>${sourceRows || '<tr><td colspan="7" class="empty">Ще немає даних.</td></tr>'}</tbody>
</table>

<h2>🗄 Архівовані вакансії</h2>
<div class="toolbar">
  <span class="count-label" id="countLabel">${archived.length} вакансій в архіві</span>
</div>
<table id="archiveTable">
<thead><tr>
  <th>Посада</th><th>Компанія</th><th>Джерело</th><th>Зарплата</th>
  <th>Дата подачі</th><th>Дата архівації</th><th>Статус</th><th></th><th></th>
</tr></thead>
<tbody id="tableBody">
${rows || '<tr><td colspan="9" class="empty">Архів порожній. Заявки архівуються кнопкою 🗄 на сторінці "Подані".</td></tr>'}
</tbody>
</table>
</div>

<script>
const API = 'http://localhost:3737';

function showIndicator(ok) { /* проста заглушка — на цій сторінці немає окремих індикаторів по рядку */ }

function serverUnavailable() {
  document.getElementById('serverWarning').style.display = 'block';
}

function unarchiveJob(btn) {
  const row = btn.closest('tr');
  fetch(API + '/unarchive-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) { row.remove(); }
    else alert('Не вдалось відновити: ' + (res.error || 'помилка'));
  })
  .catch(() => serverUnavailable());
}

function deleteArchivedJob(btn) {
  const row = btn.closest('tr');
  const title = row.querySelector('.job-link')?.textContent?.trim() || 'цю заявку';
  if (!confirm('Видалити "' + title + '" з архіву назавжди? Відновити буде неможливо.')) return;
  fetch(API + '/delete-archived', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) row.remove();
    else alert('Не вдалось видалити: ' + (res.error || 'помилка'));
  })
  .catch(() => serverUnavailable());
}
</script>
</body>
</html>`;

  const outFile = path.join(OUTPUT_DIR, 'archive.html');
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(outFile, html, 'utf8');
  return outFile;
};
