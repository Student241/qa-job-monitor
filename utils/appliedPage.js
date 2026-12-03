/**
 * Генератор applied.html — зведений список усіх поданих заявок + менеджмент
 * нелінійної воронки статусів (з будь-якого етапу можна перейти в термінальний),
 * лічильник раундів технічної співбесіди, дедлайн тестового, ghosting-детектор
 * (підказка "давно без відповіді" — не треба пам'ятати самому) і воронка
 * конверсії по джерелах.
 */
const fs   = require('fs');
const path = require('path');
const { getAllApplied, getFunnelStats, STATUSES, TERMINAL_STATUSES } = require('./registry');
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

function fmtDate(iso) {
  const d = (iso || '').slice(0, 10);
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (d || '—');
}

// Лінійний "хребет" воронки — етапи, якими проходить жива заявка одна за одною.
// Термінальні статуси (TERMINAL_STATUSES) не входять сюди: вони можуть настати
// з будь-якого етапу (відмова буває і після скринінгу, і після фіналки), тому
// для них беремо останній PIPELINE-етап зі statusHistory, а не фіксовану позицію.
const PIPELINE = ['applied', 'screening', 'tech_interview', 'test_task', 'final_interview', 'offer'];
const TERMINAL_ICONS = {
  offer_accepted: '✓', offer_declined: '↩', rejected: '✕', withdrawn: '⤬', no_response: '👻',
};

function daysBetween(fromIso, toMs) {
  const from = new Date(fromIso).getTime();
  if (isNaN(from)) return null;
  return Math.max(0, Math.round((toMs - from) / 86400000));
}

// Скільки днів заявка провела в КОЖНОМУ етапі — з statusHistory: тривалість
// етапу = час до наступного запису історії (а для останнього — до "зараз").
// Використовується і в тултіпах степера, і в колонці "Триває".
function buildStageDurations(job) {
  const hist = job.statusHistory || [];
  const now = Date.now();
  const durations = {};
  for (let i = 0; i < hist.length; i++) {
    const next = hist[i + 1];
    const endMs = next ? new Date(next.at).getTime() : now;
    durations[hist[i].status] = daysBetween(hist[i].at, endMs);
  }
  return durations;
}

function buildStepper(job, stageDurations) {
  const status = job.status || 'applied';
  let reachedIdx, terminal = null;
  if (TERMINAL_STATUSES.has(status)) {
    const hist = job.statusHistory || [];
    let lastPipelineStatus = 'applied';
    for (const h of hist) { if (PIPELINE.includes(h.status)) lastPipelineStatus = h.status; }
    reachedIdx = PIPELINE.indexOf(lastPipelineStatus);
    terminal = status;
  } else {
    reachedIdx = PIPELINE.indexOf(status);
    if (reachedIdx === -1) reachedIdx = 0;
  }
  const dots = PIPELINE.map((stage, i) => {
    const color = STATUS_COLORS[stage];
    const filled = i <= reachedIdx;
    const d = stageDurations[stage];
    const tip = filled && d !== undefined ? `${STATUSES[stage]} — ${d}д` : STATUSES[stage];
    const dot = `<span class="step-dot${filled ? ' filled' : ''}" style="--dot-color:${color}" title="${esc(tip)}"></span>`;
    const line = i < PIPELINE.length - 1
      ? `<span class="step-line${i < reachedIdx ? ' filled' : ''}" style="--dot-color:${STATUS_COLORS[PIPELINE[i + 1]]}"></span>`
      : '';
    return dot + line;
  }).join('');
  const terminalBadge = terminal
    ? `<span class="step-end" style="color:${STATUS_COLORS[terminal]}" title="${esc(STATUSES[terminal])}">${TERMINAL_ICONS[terminal]}</span>`
    : '';
  return `<div class="stepper">${dots}${terminalBadge}</div>`;
}

// Триває: загалом днів з моменту подачі + скільки з них на ПОТОЧНОМУ етапі
// (якщо заявка вже просунулась далі за "Подано"). Кольором — щоб візуально
// відсіювати старі заявки: зелений <7д, жовтий 7-14д, червоний 14д+ (ті самі
// пороги, що й у ghosting-детекторі на сервері).
function buildDuration(job) {
  const now = Date.now();
  const totalDays = daysBetween(job.appliedAt, now);
  if (totalDays === null) return '—';
  const stageDays = daysBetween(job.lastActivityAt || job.appliedAt, now);
  const cls = totalDays >= 14 ? 'dur-stale' : totalDays >= 7 ? 'dur-aging' : 'dur-fresh';
  const stagePart = (stageDays !== null && stageDays !== totalDays)
    ? ` <span class="dur-stage">· ${stageDays}д на етапі</span>` : '';
  return `<span class="duration ${cls}">${totalDays}д</span>${stagePart}`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = function generateAppliedPage() {
  const jobs   = getAllApplied();
  const funnel = getFunnelStats();

  const statusOptions = Object.entries(STATUSES)
    .map(([k, label]) => `<option value="${k}" style="color:${STATUS_COLORS[k]}">${label}</option>`).join('');

  const statCards = Object.entries(STATUSES).map(([k, label]) => `
    <div class="stat" style="border-left:3px solid ${STATUS_COLORS[k]}">
      <div class="stat-num">${funnel.byStage[k] || 0}</div>
      <div class="stat-label">${label}</div>
    </div>`).join('');

  const ghostingCard = funnel.ghostingCount > 0 ? `
    <div class="stat stat-ghost" style="border-left:3px solid #f43f5e" title="Заявки без зміни статусу довше звичного терміну — можливо, компанія просто не відповість">
      <div class="stat-num">👻 ${funnel.ghostingCount}</div>
      <div class="stat-label">Ймовірно без відповіді</div>
    </div>` : '';

  const sourceRows = Object.entries(funnel.bySource)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([src, s]) => {
      const pct = s.total ? Math.round(s.reachedInterview / s.total * 100) : 0;
      return `<tr><td><span class="src src-${esc(src)}">${esc(src)}</span></td>
        <td class="num">${s.total}</td><td class="num">${s.reachedInterview}</td>
        <td class="num">${s.offers}</td><td class="num">${pct}%</td></tr>`;
    }).join('');

  const rows = jobs.map((job) => {
    const date    = fmtDate(job.appliedAt);
    const title   = job.title   || '—';
    const company = job.company || '—';
    const source  = job.source  || '—';
    const salary  = job.salary  || '—';
    const url     = job.url     || '#';
    const status  = job.status  || 'applied';
    const comment = job.comment || '';
    const ghostBadge = job.isGhosted ? `<span class="ghost-badge" title="${job.daysIdle} днів без зміни статусу">👻 ${job.daysIdle}д</span>` : '';
    const stageDurations = buildStageDurations(job);
    return `<tr data-url="${esc(url)}" data-status="${status}" class="${job.isGhosted ? 'is-ghosted' : ''}">
      <td>${ghostBadge}<a href="${esc(url)}" target="_blank" class="job-link">${esc(title)}</a></td>
      <td>${esc(company)}</td>
      <td><span class="src src-${esc(source)}">${esc(source)}</span></td>
      <td><input type="text" class="salary-input" placeholder="—" value="${esc(salary === '—' ? '' : salary)}" onblur="updateSalary(this)" onkeydown="if(event.key==='Enter')this.blur()"></td>
      <td>${date}</td>
      <td>${buildDuration(job)}</td>
      <td class="status-cell">
        <select class="status-select" style="color:${STATUS_COLORS[status]}" onchange="updateStatus(this)">
          ${statusOptions}
        </select>
        <span class="round-badge" style="display:${status === 'tech_interview' ? 'inline-flex' : 'none'}">
          раунд <b class="round-num">${job.techRound || 1}</b>
          <button type="button" class="btn-tiny" onclick="incrementRound(this)" title="Ще один раунд">+1</button>
        </span>
        <input type="date" class="deadline-input" style="display:${status === 'test_task' ? 'inline-block' : 'none'}"
          value="${esc(job.testDeadline || '')}" onchange="setDeadline(this)" title="Дедлайн тестового">
      </td>
      <td>${buildStepper(job, stageDurations)}</td>
      <td>
        <textarea class="comment-input" placeholder="Коментар..." rows="2" onblur="updateComment(this)" onkeydown="if(event.key==='Enter' &amp;&amp; !event.shiftKey){event.preventDefault();this.blur();}">${esc(comment)}</textarea>
      </td>
      <td class="save-indicator"></td>
      <td><button type="button" class="btn-tiny" onclick="archiveApplication(this)" title="Перенести в архів (можна буде повернути)">🗄</button></td>
      <td><button type="button" class="btn-tiny btn-delete" onclick="deleteApplication(this)" title="Видалити заявку назавжди">🗑</button></td>
    </tr>`;
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8">
<title>Подані заявки — QA Job Monitor</title>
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
  .stat { background: var(--surface-low); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 10px 16px; min-width: 100px; }
  .stat-num { font-size: 22px; font-weight: 700; font-family: var(--font-mono); letter-spacing:-.02em; }
  .stat-label { font-size: 10.5px; color: var(--text2); text-transform:uppercase; letter-spacing:.04em; font-weight:600; margin-top:2px; }
  .stat-ghost { background: var(--red-container); }
  .toolbar { background:var(--surface-low); border:1px solid var(--border); border-radius:var(--radius-lg); padding:10px; display: flex; gap: 10px; margin-bottom: 16px; align-items: center; flex-wrap: wrap; }
  input[type=text], input[type=date] { background: var(--bg2); border: 1px solid var(--border); border-radius: var(--radius-md);
    color: var(--text); padding: 7px 11px; font-size: 12.5px; outline: none; font-family: var(--font-ui); }
  #searchInput { width: 260px; }
  input[type=text]:focus, input[type=date]:focus, select:focus { border-color: var(--accent); }
  select { background: var(--surface-highest); border: 1px solid transparent; border-radius: var(--radius-md);
    color: var(--text); padding: 6px 9px; font-size: 11.5px; font-family: var(--font-ui); }
  .toggle-label { display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--text2); cursor:pointer; font-family: var(--font-mono); }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; background:var(--bg2); border:1px solid var(--border); border-radius:var(--radius-lg); overflow:hidden; }
  th { background: var(--surface-high); color: var(--text3); font-weight: 600; text-align: left;
    padding: 9px 12px; border-bottom: 1px solid var(--border); white-space: nowrap;
    font-family: var(--font-mono); font-size:10px; text-transform:uppercase; letter-spacing:.04em; }
  td { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,.04); vertical-align: middle; }
  td.num { text-align: right; font-family: var(--font-mono); }
  tr:hover td { background: rgba(56,189,248,.05); }
  tr.is-ghosted td { background: var(--red-container); }
  a.job-link { color: var(--accent); text-decoration: none; font-weight:600; }
  a.job-link:hover { text-decoration: underline; }
  .ghost-badge { display:inline-block; margin-right:6px; font-size:11px; color:#fb7185; cursor:help; }
  .salary { color: var(--green); font-weight: 600; font-family: var(--font-mono); }
  .salary-input { width: 110px; color: var(--green); font-weight: 600; }
  .src { display: inline-block; padding: 2px 8px; border-radius: var(--radius-sm); font-family: var(--font-mono); font-size: 9.5px; font-weight: 700; text-transform:uppercase; letter-spacing:.03em; }
  .src-pracuj    { background:rgba(56,189,248,.14); color:#7dd3fc; }
  .src-justjoin  { background:var(--green-container); color:#6ee7b7; }
  .src-djinni    { background:rgba(168,85,247,.16); color:#d8b4fe; }
  .src-dou       { background:rgba(56,189,248,.14); color:#7dd3fc; }
  .src-olx       { background:var(--amber-container); color:#fbbf24; }
  .src-workua     { background:var(--green-container); color:#86efac; }
  .src-robotaua   { background:var(--green-container); color:#6ee7b7; }
  .src-nofluffjobs{ background:rgba(45,212,191,.14); color:#5eead4; }
  .src-theprotocol{ background:rgba(168,85,247,.16); color:#d8b4fe; }
  .src-solidjobs  { background:rgba(45,212,191,.14); color:#5eead4; }
  .src-rocketjobs { background:rgba(168,85,247,.16); color:#c4b5fd; }
  .src-ministryoftesting { background:var(--red-container); color:#fda4af; }
  .src-manual { background:var(--surface-container); color:var(--text2); }
  .empty { text-align: center; padding: 60px; color: var(--text3); }
  .count-label { color: var(--text3); font-size: 11.5px; margin-left: auto; font-family: var(--font-mono); }
  .status-cell { white-space: nowrap; }
  .status-select { min-width: 150px; font-weight: 600; }
  .round-badge { display:inline-flex; align-items:center; gap:4px; margin-left:6px; font-size:11px; color:var(--text2); }
  .btn-tiny { background:var(--surface-container); border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--text2);
    padding:1px 6px; font-size:11px; cursor:pointer; }
  .btn-tiny:hover { border-color: var(--accent); color: var(--text); }
  .btn-delete { font-size:13px; padding:2px 8px; }
  .btn-delete:hover { border-color: var(--red); background: var(--red-container); }
  .deadline-input { margin-left:6px; padding:3px 6px; font-size:11px; width:130px; }
  .comment-input { width: 320px; min-height: 44px; resize: vertical; line-height: 1.4; font-family: var(--font-ui); }
  .stepper { display:flex; align-items:center; white-space:nowrap; }
  .step-dot { width:8px; height:8px; border-radius:50%; background: var(--border); flex-shrink:0; cursor:help; }
  .step-dot.filled { background: var(--dot-color); }
  .step-line { width:16px; height:2px; background: var(--border); flex-shrink:0; }
  .step-line.filled { background: var(--dot-color); }
  .step-end { margin-left:7px; font-size:12px; font-weight:800; }
  .duration { font-family: var(--font-mono); font-weight:700; padding:2px 7px; border-radius:var(--radius-sm); font-size:11.5px; }
  .dur-fresh { color: var(--green); background: var(--green-container); }
  .dur-aging { color: var(--amber); background: var(--amber-container); }
  .dur-stale { color: var(--red); background: var(--red-container); }
  .dur-stage { color: var(--text3); font-size: 10.5px; font-family: var(--font-mono); white-space:nowrap; }
  .add-form { background:var(--surface-low); border:1px solid var(--accent); border-radius:var(--radius-lg); padding:12px;
    display:flex; gap:8px; margin-bottom:16px; align-items:center; flex-wrap:wrap; }
  .add-form input { background: var(--bg2); border: 1px solid var(--border); border-radius: var(--radius-md);
    color: var(--text); padding: 7px 11px; font-size: 12.5px; outline: none; font-family: var(--font-ui); }
  .add-form input:focus { border-color: var(--accent); }
  #addTitle { width: 220px; }
  #addCompany { width: 140px; }
  #addSource { width: 120px; }
  #addSalary { width: 130px; }
  #addUrl { width: 220px; }
  .add-form-error { color: var(--red); font-size: 11.5px; }
  .save-indicator { font-size: 13px; width: 20px; text-align: center; }
  .funnel-table td, .funnel-table th { padding: 6px 14px; }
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
    <a class="active" href="#">Подані</a>
    <a href="/later.html">Пізніше</a>
    <a href="/archive.html">Архів</a>
  </div>
</nav>
<div class="page-wrap">
<h1>✅ Подані заявки</h1>
<p class="subtitle">Автоматично зібрано з усіх ранів · Оновлено: ${new Date().toLocaleString('uk-UA')}</p>

<div id="serverWarning">⚠️ Сервер менеджменту не запущено — зміни статусу/коментаря не збережуться. Запусти <code>node server.js</code> (або <code>npm run server</code>) у папці проєкту.</div>

<div class="stats">
  ${statCards}
  ${ghostingCard}
</div>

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
  <select id="statusFilter" onchange="filterTable()">
    <option value="">Всі статуси</option>
    ${statusOptions}
  </select>
  <label class="toggle-label"><input type="checkbox" id="ghostFilter" onchange="filterTable()"> 👻 Тільки без відповіді</label>
  <button class="btn" onclick="copyLinks()">📋 Скопіювати посилання</button>
  <button class="btn" onclick="toggleAddForm()">➕ Додати вручну</button>
  <span class="count-label" id="countLabel">${jobs.length} вакансій</span>
</div>

<div id="addForm" class="add-form" style="display:none">
  <input type="text" id="addTitle" placeholder="Назва вакансії *" required>
  <input type="text" id="addCompany" placeholder="Компанія">
  <input type="text" id="addSource" placeholder="Джерело (напр. linkedin, manual)">
  <input type="text" id="addSalary" placeholder="Зарплата (напр. 3500 USD)">
  <input type="url" id="addUrl" placeholder="Посилання на вакансію (необов'язково)">
  <input type="date" id="addDate" title="Дата подачі (за замовчуванням — сьогодні)">
  <button class="btn" onclick="submitAddForm()">Зберегти</button>
  <button class="btn" onclick="toggleAddForm()">Скасувати</button>
  <span id="addFormError" class="add-form-error"></span>
</div>

<table id="appliedTable">
<thead><tr>
  <th>Посада</th>
  <th>Компанія</th>
  <th>Джерело</th>
  <th>Зарплата</th>
  <th>Дата подачі</th>
  <th>Триває</th>
  <th>Статус</th>
  <th>Прогрес</th>
  <th>Коментар</th>
  <th></th>
  <th></th>
  <th></th>
</tr></thead>
<tbody id="tableBody">
${rows || '<tr><td colspan="12" class="empty">Немає поданих заявок. Натисни ✅ в jobs.html і збережи стан.</td></tr>'}
</tbody>
</table>

${funnel.total > 0 ? `
<h2>📊 Воронка конверсії по джерелах</h2>
<table class="funnel-table">
<thead><tr><th>Джерело</th><th class="num">Подано</th><th class="num">Дійшло до співбесіди</th><th class="num">Офери</th><th class="num">% конверсії</th></tr></thead>
<tbody>${sourceRows}</tbody>
</table>` : ''}
</div>

<script>
const STATUS_COLORS = ${JSON.stringify(STATUS_COLORS)};
const API = 'http://localhost:3737';

// виставляємо збережений статус у select-ах після рендеру
document.querySelectorAll('#tableBody tr').forEach(row => {
  const sel = row.querySelector('.status-select');
  if (sel) { sel.value = row.dataset.status; sel.style.color = STATUS_COLORS[row.dataset.status] || ''; }
});

function refreshExtra(row) {
  const status = row.dataset.status;
  const roundEl = row.querySelector('.round-badge');
  const deadlineEl = row.querySelector('.deadline-input');
  if (roundEl) roundEl.style.display = status === 'tech_interview' ? 'inline-flex' : 'none';
  if (deadlineEl) deadlineEl.style.display = status === 'test_task' ? 'inline-block' : 'none';
}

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

function updateStatus(sel) {
  const row = sel.closest('tr');
  const status = sel.value;
  sel.style.color = STATUS_COLORS[status] || '';
  fetch(API + '/update-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url, status })
  })
  .then(r => r.json())
  .then(res => { row.dataset.status = status; refreshExtra(row); showIndicator(row, res.ok); })
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function incrementRound(btn) {
  const row = btn.closest('tr');
  fetch(API + '/tech-round', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) row.querySelector('.round-num').textContent = res.entry.techRound;
    showIndicator(row, res.ok);
  })
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function setDeadline(input) {
  const row = input.closest('tr');
  fetch(API + '/test-deadline', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url, deadline: input.value })
  })
  .then(r => r.json())
  .then(res => showIndicator(row, res.ok))
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function updateComment(input) {
  const row = input.closest('tr');
  fetch(API + '/update-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url, comment: input.value })
  })
  .then(r => r.json())
  .then(res => showIndicator(row, res.ok))
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function updateSalary(input) {
  const row = input.closest('tr');
  fetch(API + '/update-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url, salary: input.value })
  })
  .then(r => r.json())
  .then(res => showIndicator(row, res.ok))
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function toggleAddForm() {
  const form = document.getElementById('addForm');
  const show = form.style.display === 'none';
  form.style.display = show ? 'flex' : 'none';
  if (show) document.getElementById('addTitle').focus();
  document.getElementById('addFormError').textContent = '';
}

function submitAddForm() {
  const title   = document.getElementById('addTitle').value.trim();
  const company = document.getElementById('addCompany').value.trim();
  const source  = document.getElementById('addSource').value.trim();
  const salary  = document.getElementById('addSalary').value.trim();
  const url     = document.getElementById('addUrl').value.trim();
  const dateVal = document.getElementById('addDate').value;
  const errEl   = document.getElementById('addFormError');
  errEl.textContent = '';

  if (!title) { errEl.textContent = 'Вкажи назву вакансії'; return; }

  const appliedAt = dateVal ? new Date(dateVal + 'T12:00:00').toISOString() : undefined;

  fetch(API + '/add-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, company, source, salary, url, appliedAt })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) { location.reload(); }
    else { errEl.textContent = res.error || 'Не вдалось додати'; }
  })
  .catch(() => { serverUnavailable(); errEl.textContent = 'Сервер недоступний'; });
}

function archiveApplication(btn) {
  const row = btn.closest('tr');
  fetch(API + '/archive-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) { row.remove(); filterTable(); }
    else { showIndicator(row, false); alert('Не вдалось архівувати: ' + (res.error || 'помилка')); }
  })
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function deleteApplication(btn) {
  const row = btn.closest('tr');
  const title = row.querySelector('.job-link')?.textContent?.trim() || 'цю заявку';
  if (!confirm('Видалити "' + title + '" з реєстру назавжди? Історію статусів не можна буде відновити.')) return;
  fetch(API + '/delete-applied', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: row.dataset.url })
  })
  .then(r => r.json())
  .then(res => {
    if (res.ok) { row.remove(); filterTable(); }
    else { showIndicator(row, false); alert('Не вдалось видалити: ' + (res.error || 'помилка')); }
  })
  .catch(() => { serverUnavailable(); showIndicator(row, false); });
}

function filterTable() {
  const q      = document.getElementById('searchInput').value.toLowerCase();
  const src    = document.getElementById('srcFilter').value.toLowerCase();
  const status = document.getElementById('statusFilter').value;
  const ghostOnly = document.getElementById('ghostFilter').checked;
  const rows = document.querySelectorAll('#tableBody tr');
  let visible = 0;
  rows.forEach(row => {
    if (!row.dataset.url) return;
    const text    = row.textContent.toLowerCase();
    const rowSrc  = row.cells[2]?.textContent.toLowerCase() || '';
    const rowStatus = row.dataset.status;
    const hide = (q && !text.includes(q)) || (src && !rowSrc.includes(src)) || (status && rowStatus !== status)
      || (ghostOnly && !row.classList.contains('is-ghosted'));
    row.style.display = hide ? 'none' : '';
    if (!hide) visible++;
  });
  document.getElementById('countLabel').textContent = visible + ' вакансій';
}

function copyLinks() {
  const links = Array.from(document.querySelectorAll('#tableBody tr'))
    .filter(r => r.style.display !== 'none')
    .map(r => r.querySelector('a')?.href || '')
    .filter(Boolean)
    .join('\\n');
  navigator.clipboard.writeText(links).then(() => alert('Скопійовано ' + links.split('\\n').length + ' посилань'));
}
</script>
</body>
</html>`;

  const outFile = path.join(OUTPUT_DIR, 'applied.html');
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(outFile, html, 'utf8');
  return outFile;
};
