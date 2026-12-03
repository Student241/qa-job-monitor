'use strict';
/**
 * Генератор later.html — список вакансій, позначених ⭐ "розглянути пізніше"
 * у jobs.html. Легкий аналог appliedPage.js: без воронки статусів, просто
 * персистентний список (накопичується між усіма ранами через registry.json),
 * щоб не загубити вакансію, по якій ще не визначився, серед сотень інших рядків.
 */
const fs   = require('fs');
const path = require('path');
const { getAllLater } = require('./registry');
const { THEME_CSS } = require('./theme');

const OUTPUT_DIR = path.join(__dirname, '..', 'output');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = function generateLaterPage() {
  const jobs = getAllLater();

  const rows = jobs.map((job) => {
    const date    = job.savedAt ? job.savedAt.slice(0, 10) : '—';
    const title   = job.title   || '—';
    const company = job.company || '—';
    const source  = job.source  || '—';
    const salary  = job.salary  || '—';
    const url     = job.url     || '#';
    return `<tr data-url="${esc(url)}">
      <td><a href="${esc(url)}" target="_blank" class="job-link">${esc(title)}</a></td>
      <td>${esc(company)}</td>
      <td><span class="src src-${esc(source)}">${esc(source)}</span></td>
      <td class="salary">${esc(salary)}</td>
      <td>${date}</td>
      <td class="save-indicator"></td>
      <td><button type="button" class="btn-tiny btn-delete" onclick="removeLater(this)" title="Прибрати позначку">🗑</button></td>
    </tr>`;
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8">
<title>Розглянути пізніше — QA Job Monitor</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">
${THEME_CSS}
<style>
  body{padding:0}
  .page-wrap{padding:20px}
  h1 { font-size: 18px; margin-bottom: 2px; color: #f8fafc; font-weight:600; letter-spacing:-.01em; }
  .subtitle { color: var(--text3); font-size: 11.5px; margin-bottom: 20px; font-family: var(--font-mono); }
  #serverWarning { display:none; background:var(--red-container); border:1px solid var(--red); color:#fda4af;
    border-radius:var(--radius-md); padding:10px 16px; margin-bottom:16px; font-size:13px; }
  .toolbar { background:var(--surface-low); border:1px solid var(--border); border-radius:var(--radius-lg); padding:10px; display: flex; gap: 10px; margin-bottom: 16px; align-items: center; flex-wrap: wrap; }
  input[type=text] { background: var(--bg2); border: 1px solid var(--border); border-radius: var(--radius-md);
    color: var(--text); padding: 7px 11px; font-size: 12.5px; outline: none; width: 260px; font-family: var(--font-ui); }
  input[type=text]:focus, select:focus { border-color: var(--amber); }
  select { background: var(--surface-highest); border: 1px solid transparent; border-radius: var(--radius-md);
    color: var(--text); padding: 6px 9px; font-size: 11.5px; font-family: var(--font-ui); }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; background:var(--bg2); border:1px solid var(--border); border-radius:var(--radius-lg); overflow:hidden; }
  th { background: var(--surface-high); color: var(--text3); font-weight: 600; text-align: left;
    padding: 9px 12px; border-bottom: 1px solid var(--border); white-space: nowrap;
    font-family: var(--font-mono); font-size:10px; text-transform:uppercase; letter-spacing:.04em; }
  td { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,.04); vertical-align: middle; }
  tr:hover td { background: rgba(245,158,11,.05); }
  a.job-link { color: var(--amber); text-decoration: none; font-weight:600; }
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
  .empty { text-align: center; padding: 60px; color: var(--text3); }
  .count-label { color: var(--text3); font-size: 11.5px; margin-left: auto; font-family: var(--font-mono); }
  .btn-tiny { background:var(--surface-container); border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--text2);
    padding:1px 6px; font-size:11px; cursor:pointer; }
  .btn-tiny:hover { border-color: var(--amber); color: var(--text); }
  .btn-delete:hover { border-color: var(--red); background: var(--red-container); }
  .save-indicator { font-size: 13px; width: 20px; text-align: center; }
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
    <a class="active" href="#">Пізніше</a>
    <a href="/archive.html">Архів</a>
  </div>
</nav>
<div class="page-wrap">
<h1>⭐ Розглянути пізніше</h1>
<p class="subtitle">Накопичується з усіх ранів · Оновлено: ${new Date().toLocaleString('uk-UA')}</p>

<div id="serverWarning">⚠️ Сервер менеджменту не запущено — видалення позначки не збережеться. Запусти сервер у папці проєкту.</div>

<div class="toolbar">
  <input type="text" id="searchInput" placeholder="Пошук по назві, компанії..." oninput="filterTable()">
  <select id="srcFilter" onchange="filterTable()">
    <option value="">Всі джерела</option>
    <option value="pracuj">Pracuj</option>
    <option value="justjoin">JustJoin</option>
    <option value="djinni">Djinni</option>
    <option value="dou">DOU</option>
    <option value="workua">Work.ua</option>
    <option value="robotaua">Robota.ua</option>
    <option value="nofluffjobs">NoFlufJobs</option>
    <option value="theprotocol">TheProtocol</option>
    <option value="solidjobs">SolidJobs</option>
    <option value="rocketjobs">RocketJobs</option>
    <option value="ministryoftesting">MinistryOfTesting</option>
  </select>
  <span class="count-label" id="countLabel">${jobs.length} вакансій</span>
</div>

<table id="laterTable">
<thead><tr>
  <th>Посада</th>
  <th>Компанія</th>
  <th>Джерело</th>
  <th>Зарплата</th>
  <th>Позначено</th>
  <th></th>
  <th></th>
</tr></thead>
<tbody id="tableBody">
${rows || '<tr><td colspan="7" class="empty">Поки немає позначених вакансій. Натисни ⭐ в jobs.html.</td></tr>'}
</tbody>
</table>
</div>

<script>
const API = 'http://localhost:3737';

function showIndicator(row, ok) {
  const cell = row.querySelector('.save-indicator');
  if (!cell) return;
  cell.textContent = ok ? '✓' : '❌';
  cell.style.color = ok ? '#22c55e' : '#ef4444';
  setTimeout(() => { cell.textContent = ''; }, 2000);
}

function serverUnavailable() {
  document.getElementById('serverWarning').style.display = 'block';
}

function removeLater(btn) {
  const row = btn.closest('tr');
  fetch(API + '/delete-later', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) { row.remove(); filterTable(); }
    else { showIndicator(row, false); alert('Не вдалось прибрати: ' + (res.error || 'помилка')); }
  })
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function filterTable() {
  const q   = document.getElementById('searchInput').value.toLowerCase();
  const src = document.getElementById('srcFilter').value.toLowerCase();
  const rows = document.querySelectorAll('#tableBody tr');
  let visible = 0;
  rows.forEach(row => {
    if (!row.dataset.url) return;
    const text   = row.textContent.toLowerCase();
    const rowSrc = row.cells[2]?.textContent.toLowerCase() || '';
    const hide = (q && !text.includes(q)) || (src && !rowSrc.includes(src));
    row.style.display = hide ? 'none' : '';
    if (!hide) visible++;
  });
  document.getElementById('countLabel').textContent = visible + ' вакансій';
}
</script>
</body>
</html>`;

  const outFile = path.join(OUTPUT_DIR, 'later.html');
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(outFile, html, 'utf8');
  return outFile;
};
