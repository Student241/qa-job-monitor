'use strict';
/**
 * utils/output.js
 * Збереження результатів: JSON, XLSX, HTML.
 * HTML — повний редизайн: темна тема, pre-mark visited, фільтр по даті.
 */
const fs      = require('fs');
const path    = require('path');
const ExcelJS = require('exceljs');
const { formatSalary, estimateB2BNetPln, PL_B2B_DEFAULTS, getUsdRate } = require('./salary');
const { injectExtras } = require('./toolbarExtras');
const { THEME_CSS } = require('./theme');

const OUTPUT_BASE = path.join(__dirname, '..', 'output');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function dateStr() {
  return new Date().toISOString().slice(0, 16).replace('T', '_').replace(/:/g, '-');
}

function createRunDir(jobCount, viewMode) {
  ensureDir(OUTPUT_BASE);
  const suffix = viewMode === 'match_only' ? 'match' : viewMode === 'all_with_match' ? 'scored' : 'all';
  const name   = `run_${dateStr()}_${String(jobCount).padStart(3, '0')}-jobs_${suffix}`;
  const dir    = path.join(OUTPUT_BASE, name);
  ensureDir(dir);
  return dir;
}

// ── JSON ───────────────────────────────────────────────────────────────────────
function saveJson(jobs, runDir) {
  const file = path.join(runDir, 'jobs.json');
  fs.writeFileSync(file, JSON.stringify(jobs, null, 2), 'utf8');
  return file;
}

// ── XLSX ───────────────────────────────────────────────────────────────────────
async function saveXlsx(jobs, runDir, viewMode) {
  const file   = path.join(runDir, 'jobs.xlsx');
  const wb     = new ExcelJS.Workbook();
  const ws     = wb.addWorksheet('QA Jobs', { views: [{ state: 'frozen', ySplit: 1 }] });
  const scored = viewMode !== 'all';

  const cols = [
    { header: '№',            key: 'num',          width: 5  },
    { header: 'Подався',      key: 'applied',       width: 10 },
    { header: 'Не підходить', key: 'rejected',      width: 12 },
    ...(scored ? [
      { header: 'Match',      key: 'match',         width: 12 },
      { header: 'Score',      key: 'score',         width: 8  },
    ] : []),
    { header: 'Джерело',      key: 'source',        width: 14 },
    { header: 'Посада',       key: 'title',         width: 38 },
    { header: 'Компанія',     key: 'company',       width: 25 },
    { header: 'Зарплата',     key: 'salary',        width: 22 },
    { header: 'USD (mid)',    key: 'usdMid',        width: 12 },
    { header: 'Тип роботи',   key: 'workType',      width: 12 },
    { header: 'Зайнятість',   key: 'cooperation',   width: 12 },
    { header: 'Локація',      key: 'location',      width: 18 },
    { header: 'Опубліковано', key: 'posted',        width: 15 },
    { header: 'Технології',   key: 'technologies',  width: 35 },
    { header: 'Посилання',    key: 'url',           width: 55 },
  ];
  ws.columns = cols;
  ws.getRow(1).font      = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  ws.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };

  const matchColors = { perfect: 'FF16A34A', good: 'FF2563EB', partial: 'FFCA8A04', poor: 'FF94A3B8' };
  const matchLabels = { perfect: '⭐ Perfect', good: '✓ Good', partial: '~ Partial', poor: '✗ Poor' };

  jobs.forEach((job, i) => {
    const sal    = job.salaryParsed || {};
    const usdMid = sal.usdMin && sal.usdMax ? Math.round((sal.usdMin + sal.usdMax) / 2) : (sal.usdMin || 0);
    const rowData = {
      num:         i + 1, applied: '', rejected: '',
      ...(scored ? { match: matchLabels[job.match] || '', score: job.score || 0 } : {}),
      source:      job.source || '', title: job.title || '', company: job.company || '',
      salary:      formatSalary(sal), usdMid: usdMid || '', workType: job.workType || '',
      cooperation: job.cooperation || '', location: job.location || '', posted: job.posted || '',
      technologies: (job.technologies || []).join(', '), url: job.url || '',
    };
    const row = ws.addRow(rowData);
    if (scored && job.match) {
      const c = matchColors[job.match] || 'FF94A3B8';
      row.getCell('match').font = { color: { argb: c }, bold: true };
      row.getCell('score').font = { color: { argb: c } };
    }
    if (job.url) {
      row.getCell('url').value = { text: job.url, hyperlink: job.url };
      row.getCell('url').font  = { color: { argb: 'FF2563EB' }, underline: true };
    }
    if (i % 2 === 1) row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  });

  const lastCol = String.fromCharCode(64 + cols.length);
  ws.autoFilter = { from: 'A1', to: `${lastCol}1` };
  await wb.xlsx.writeFile(file);
  return file;
}

// ── HTML ───────────────────────────────────────────────────────────────────────
// Розбирає "posted" у Date — незалежно від того, звідки прийшла дата
// (ISO, українські/польські назви місяців, скорочений RSS-формат).
// Винесено окремо від renderAge(), щоб те саме значення можна було
// покласти в data-атрибут рядка для сортування по стовпцю "Дата".
function parsePostedDateFlexible(posted) {
  if (!posted) return null;
  const s = String(posted).trim();
  let date = null;

  const iso = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) date = new Date(iso[1]);

  if (!date) {
    const months = {
      'січня':1,'лютого':2,'березня':3,'квітня':4,'травня':5,'червня':6,
      'липня':7,'серпня':8,'вересня':9,'жовтня':10,'листопада':11,'грудня':12,
      'stycznia':1,'lutego':2,'marca':3,'kwietnia':4,'maja':5,'czerwca':6,
      'lipca':7,'sierpnia':8,'września':9,'października':10,'listopada':11,'grudnia':12,
      'jan':1,'feb':2,'mar':3,'apr':4,'may':5,'jun':6,'jul':7,'aug':8,'sep':9,'oct':10,'nov':11,'dec':12,
    };
    const m = s.toLowerCase().match(/(\d{1,2})\s+([a-zа-яёąćęłńóśźż]+)\s*(\d{4})?/u);
    if (m) {
      const mon = months[m[2]] || months[m[2].slice(0, 3)];
      const yr  = m[3] ? parseInt(m[3]) : new Date().getFullYear();
      if (mon) date = new Date(yr, mon - 1, parseInt(m[1]));
    }
  }

  // RSS short format "Tue, 05 Dec 2026"
  if (!date) {
    const shortMonths = { jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12 };
    const m = s.toLowerCase().match(/(\d{1,2})\s+([a-z]{3})\s+(\d{2,4})/);
    if (m) {
      const mon = shortMonths[m[2]];
      const yr  = parseInt(m[3]) < 100 ? 2000 + parseInt(m[3]) : parseInt(m[3]);
      if (mon) date = new Date(yr, mon - 1, parseInt(m[1]));
    }
  }

  return (date && !isNaN(date.getTime())) ? date : null;
}

function renderAge(posted) {
  if (!posted) return '<span class="age-na">—</span>';
  const s = String(posted).trim();
  const date = parsePostedDateFlexible(posted);

  if (!date) {
    return `<span class="age-na" title="${s}">${s.slice(0, 12)}</span>`;
  }

  const days  = Math.round((Date.now() - date.getTime()) / 86400000);
  const MAX   = 30;
  const ratio = Math.min(Math.max(days, 0) / MAX, 1);
  const r     = Math.round(ratio < 0.5 ? ratio * 2 * 220 : 220);
  const g     = Math.round(ratio < 0.5 ? 180 : (1 - (ratio - 0.5) * 2) * 180);
  const color = `rgb(${r},${g},40)`;
  const barW  = Math.max(3, Math.round((1 - ratio) * 46));
  const label = days === 0 ? 'сьогодні' : days === 1 ? 'вчора'
              : days < 7  ? `${days}d`  : days < 30 ? `${Math.round(days / 7)}тиж` : '30+d';

  return `<div class="age-wrap" title="${s} (${days} дн. тому)">` +
    `<div class="age-bar" style="width:${barW}px;background:${color}"></div>` +
    `<span class="age-lbl" style="color:${color}">${label}</span></div>`;
}

// Перевіряється не лише title (раніше тільки він — пропускало вакансії з
// нейтральною назвою типу "QA Architect", але технологіями Selenium/Playwright/
// CI-CD в описі чи тегах), а title+опис+вимоги+технології разом.
const AUTO_KW = ['automation','automated','automat','automatyzuj','selenium','cypress',
  'playwright','robot framework','test automation','automatyczny','webdriverio','appium',
  'katalon','testcomplete','ranorex'];

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

const CUR_FMT = { PLN: 'zł', USD: '$', EUR: '€', UAH: '₴' };
function fmtCur(n, cur) {
  return (n || 0).toLocaleString('uk-UA') + ' ' + (CUR_FMT[cur] || cur);
}

/**
 * Підказка з розкладкою зарплати (ℹ поряд із sal-cell, окремо від самої
 * клітинки — щоб не зіпсувати sal-cell.textContent, який читає extractJobMeta
 * для автозбереження/дедуп-звірки). Показує gross/міс і gross/рік у
 * PLN/USD/EUR/UAH через parseSalary().multi, і — лише для B2B-вакансій у
 * злотих — приблизний дохід "на руки" (ZUS + ryczałt), з явним застереженням,
 * що це оцінка за дефолтними ставками, а не точний розрахунок.
 */
function buildSalaryTooltip(job, sal) {
  if (!sal?.multi) return '';
  const { min, max } = sal.multi;
  const isB2B = /b2b/i.test(job.cooperation || '') || /b2b/i.test(job.title || '') || /b2b/i.test(job.description || '');
  const curRow = (cur) => {
    const lo = min[cur], hi = max[cur];
    const monthly = lo === hi ? fmtCur(lo, cur) : `${fmtCur(lo, cur)}–${fmtCur(hi, cur)}`;
    const yearly   = lo === hi ? fmtCur(lo * 12, cur) : `${fmtCur(lo * 12, cur)}–${fmtCur(hi * 12, cur)}`;
    return `<div class="row"><span class="lbl">${cur}</span><span>${monthly} /міс · ${yearly} /рік</span></div>`;
  };
  let netBlock = '';
  if (isB2B && sal.currency === 'PLN') {
    const netLo = estimateB2BNetPln(min.PLN);
    const netHi = estimateB2BNetPln(max.PLN);
    const netStr = netLo.net === netHi.net ? fmtCur(netLo.net, 'PLN') : `${fmtCur(netLo.net, 'PLN')}–${fmtCur(netHi.net, 'PLN')}`;
    netBlock = `<hr>
      <div class="row"><span class="lbl">На руки (B2B, оцінка)</span><span style="color:#4ade80;font-weight:700">${netStr} /міс</span></div>
      <div class="row" style="font-size:10px;color:var(--text3)"><span>ZUS ~${fmtCur(PL_B2B_DEFAULTS.zusMonthlyPln, 'PLN')} + ryczałt ${PL_B2B_DEFAULTS.ryczaltPct}%</span><span>не точний розрахунок</span></div>`;
  }
  return `<span class="sal-info" tabindex="0">ℹ<span class="sal-tooltip">
    <div class="row" style="font-weight:600;margin-bottom:4px"><span>Gross / місяць і рік</span></div>
    ${curRow('PLN')}${curRow('USD')}${curRow('EUR')}${curRow('UAH')}
    ${netBlock}
  </span></span>`;
}

function saveHtml(jobs, runDir, viewMode, opts = {}) {
  const file        = path.join(runDir, 'jobs.html');
  const scored      = viewMode !== 'all';
  const visitedUrls = opts.visitedUrls || new Set();
  const laterUrls   = opts.laterUrls   || new Set();
  const runKey      = path.basename(runDir);

  const matchColors  = { perfect: '#22c55e', good: '#3b82f6', partial: '#eab308', poor: '#64748b' };
  const matchLabels  = { perfect: '⭐ Perfect', good: '✓ Good', partial: '~ Partial', poor: '✗ Poor' };
  const sourceColors = {
    djinni: '#7c3aed', dou: '#0369a1', workua: '#15803d', robotaua: '#166534',
    justjoin: '#16a34a', pracuj: '#2563eb', nofluffjobs: '#0f766e',
    theprotocol: '#6d28d9', solidjobs: '#0e7490', rocketjobs: '#9333ea',
    ministryoftesting: '#be123c',
  };
  // Країна виводиться з джерела (кожен сайт — конкретний ринок), не з тексту
  // вакансії: justjoin/pracuj/nofluffjobs/theprotocol/solidjobs/rocketjobs —
  // польські дошки, djinni/dou/workua/robotaua — українські, linkedin/
  // ministryoftesting — глобальні/інше.
  const SOURCE_COUNTRY = {
    djinni: 'ua', dou: 'ua', workua: 'ua', robotaua: 'ua',
    justjoin: 'pl', pracuj: 'pl', nofluffjobs: 'pl', theprotocol: 'pl',
    solidjobs: 'pl', rocketjobs: 'pl',
    linkedin: 'other', ministryoftesting: 'other',
  };

  const perfect = scored ? jobs.filter(j => j.match === 'perfect').length : 0;
  const good    = scored ? jobs.filter(j => j.match === 'good').length    : 0;

  const srcCol   = scored ? 6 : 4;
  const titleCol = scored ? 7 : 5;
  const salCol   = scored ? 9 : 7;
  const midCol   = scored ? 10 : 8;

  // Нормалізований URL для перевірки visited
  const normUrl = u => (u || '').split('?')[0].replace(/-[0-9a-f]{8}$/, '').replace(/\/$/, '');

  const chartData = [];
  const rows = jobs.map((job, i) => {
    const sal        = job.salaryParsed || {};
    // Djinni (і час від часу інші джерела) замість реальної вилки іноді дає лише
    // грубий тір "$".."$$$$" — не число, а порівняння прихованої роботодавцем
    // вилки з очікуванням кандидата, вказаним у ЙОГО профілі (підтверджено
    // живим прикладом: сторінка вакансії з "Компанія вирішила не показувати
    // зарплатну вилку" показує тір поруч із "Ваше очікування: $X"). Тобто
    // це відносний індикатор для конкретного юзера, а не абсолютна шкала
    // "дешево/дорого на ринку". Текстом тір виглядає як справжні дані (й
    // раніше так і рендерилось — підтверджено на реальних даних: "$$" у
    // клітинці з порожньою підказкою, наче суму просто забули підписати).
    // Трактуємо як "зарплата невідома", але показуємо сам тір у клітинці.
    const isTierOnly = /^\$+$/.test((job.salary || '').trim());
    const salDisplay = isTierOnly ? '' : sal?.isHourly ? (sal.raw || job.salary || '') : (formatSalary(sal) || job.salary || '');
    const salTooltip = sal?.isHourly && sal
      ? `≈${(sal.monthlyFrom || 0).toLocaleString('uk-UA')}${sal.monthlyTo && sal.monthlyTo !== sal.monthlyFrom ? '–' + sal.monthlyTo.toLocaleString('uk-UA') : ''} ${sal.currency || 'PLN'}/міс`
      : '';
    const mid     = sal?.usdMin && sal?.usdMax ? Math.round((sal.usdMin + sal.usdMax) / 2) : (sal?.usdMin || 0);
    const ageDate = parsePostedDateFlexible(job.posted || '');
    const ageDays = ageDate ? Math.round((Date.now() - ageDate.getTime()) / 86400000) : '';
    const srcC    = sourceColors[job.source] || '#475569';
    const matchC  = scored ? (matchColors[job.match] || '#64748b') : '';
    const matchL  = scored ? (matchLabels[job.match] || '') : '';
    const techs   = (job.technologies || []).slice(0, 12);
    const kw      = job.searchKeyword ? `<span class="kw">[${esc(job.searchKeyword)}]</span>` : '';
    const jobId   = encodeURIComponent(normUrl(job.url) || String(i));
    const autoText = [job.title, job.description, job.requirements, (job.technologies || []).join(' ')]
      .filter(Boolean).join(' ').toLowerCase();
    const isAuto     = AUTO_KW.some(k => autoText.includes(k));
    const isVisit    = visitedUrls.has(normUrl(job.url));
    const isLater    = laterUrls.has(normUrl(job.url));
    const profColor  = job.profileColor || '';
    const profName   = job.profileName  || '';
    const profBadge  = profColor && profName
      ? `<span class="prof-badge" style="background:${esc(profColor)}20;border:1px solid ${esc(profColor)}60;color:${esc(profColor)}">${esc(profName.replace(/^.+?\s/, ''))}</span>`
      : '';

    // Розбивка по вимірах — показується в tooltip
    const dims = job.matchReasons?.dims || job.dims || {};
    const dimsTooltip = scored && dims ? [
      dims.role   ? `Role:   ${dims.role}`   : '',
      dims.salary ? `Salary: ${dims.salary}` : '',
      dims.work   ? `Work:   ${dims.work}`   : '',
      dims.skills ? `Skills: ${dims.skills}` : '',
    ].filter(Boolean).join('\n') : '';

    const matchCols = scored ? `
      <td title="${esc(dimsTooltip)}" style="cursor:help">
        <span style="color:${matchC};font-weight:700">${matchL}</span>
        ${dimsTooltip ? '<span style="font-size:10px;color:#64748b;margin-left:3px">ⓘ</span>' : ''}
      </td>
      <td class="num" style="color:${matchC};font-weight:700" title="${esc(dimsTooltip)}">${job.score || 0}</td>` : '';

    // Компактний зріз для діаграм (📊 Статистика) — перевикористовує вже
    // пораховані тут mid/ageDays/isAuto, щоб не дублювати логіку другий раз.
    chartData.push({
      id: jobId,
      s: job.source || '?',
      c: SOURCE_COUNTRY[job.source] || 'other',
      m: mid || 0,
      t: (job.technologies || []).slice(0, 6),
      w: (job.workType || '').toLowerCase(),
      d: ageDays === '' ? null : ageDays,
      match: scored ? (job.match || '') : '',
      a: isAuto,
    });

    return `<tr class="${i % 2 === 0 ? 'even' : 'odd'}${isAuto ? ' is-auto' : ''}${isVisit ? ' was-visited' : ''}${isLater ? ' is-later' : ''}"
  data-match="${job.match || ''}" data-score="${job.score || 0}" data-id="${jobId}"
  data-role="${isAuto ? 'auto' : 'manual'}" data-src="${esc(job.source || '')}" data-country="${SOURCE_COUNTRY[job.source] || 'other'}"
  data-posted="${esc(job.posted || '')}" data-profile="${esc(job.profileId || '')}" data-profile-name="${esc(job.profileName || '')}" data-days="${ageDays}"
  data-mid="${mid}" data-usd-min="${sal?.usdMin || 0}" data-usd-max="${sal?.usdMax || sal?.usdMin || 0}">
  <td class="num">${i + 1}</td>
  <td class="chk-cell"><input type="checkbox" class="chk-applied"  data-id="${jobId}" onchange="onCheck(this,'applied')"  title="Подався"></td>
  <td class="chk-cell"><input type="checkbox" class="chk-rejected" data-id="${jobId}" onchange="onCheck(this,'rejected')" title="Не підходить"></td>
  <td class="chk-cell"><input type="checkbox" class="chk-later"    data-id="${jobId}" onchange="onCheck(this,'later')"    title="Розглянути пізніше"></td>
  ${matchCols}
  <td><span class="badge" style="background:${srcC}">${esc(job.source || '')}</span></td>
  <td class="title-cell"><a href="${esc(job.url || '#')}" target="_blank" class="job-link" data-id="${jobId}">${esc(job.title || '')}${kw}</a>${profBadge}</td>
  <td class="company-cell">${esc(job.company || '')}</td>
  <td>${salDisplay
    ? `<span class="sal-cell${sal?.isHourly ? ' hourly' : ''}" title="${esc(salTooltip)}">${esc(salDisplay)}${sal?.isHourly && salTooltip ? '<span class="h-hint"> ⏱</span>' : ''}</span>${buildSalaryTooltip(job, sal)}`
    : isTierOnly
      ? `<span class="sal-unknown" title="Компанія не показує суму — Djinni дає лише тір, порівнюючи приховану вилку з твоїм очікуванням у профілі (без реальних чисел)">${esc((job.salary || '').trim())} тір</span>`
      : `<span class="sal-unknown" title="Зарплата не вказана на сторінці списку">$ · · ·</span>`}</td>
  <td class="num">${mid ? '$' + mid.toLocaleString() : ''}</td>
  <td>${esc(job.workType || '')}</td>
  <td class="loc-cell">${esc(job.location || '')}</td>
  <td class="age-cell">${renderAge(job.posted || '')}</td>
  <td class="tech-cell">${techs.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</td>
</tr>`;
  }).join('\n');

  const matchFilterUI = scored ? `
    <div class="seg" id="matchSeg">
      <button class="seg-btn active" data-match="">Всі</button>
      <button class="seg-btn" data-match="perfect" style="--ac:#22c55e">⭐ Perfect</button>
      <button class="seg-btn" data-match="good"    style="--ac:#3b82f6">✓ Good</button>
      <button class="seg-btn" data-match="partial" style="--ac:#eab308">~ Partial</button>
      <button class="seg-btn" data-match="poor"    style="--ac:#64748b">✗ Poor</button>
    </div>` : '';

  const matchThCols = scored
    ? `<th onclick="sortTable(4)" title="Match">Match</th><th onclick="sortTable(5)" title="Score">Score</th>` : '';

  const html = `<!DOCTYPE html>
<html lang="uk"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QA Jobs — ${new Date().toLocaleDateString('uk-UA')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">
${THEME_CSS}
<style>
/* ── Компактна "cockpit"-панель лише для сторінки результатів (UI/b_compact_pro_cockpit_qa_monitor) —
   не чіпає спільну тему theme.js, щоб не вплинути на applied.html/later.html/SPA. ── */
.topnav{min-height:44px;padding:6px 16px;gap:14px}
.topnav-brand{padding:3px 0}
.topnav-dot{width:7px;height:7px}
.topnav-title{font-size:13px}
.topnav-meta{font-size:9.5px}
.topnav-links{padding:2px}
.topnav-links a{padding:5px 10px;font-size:11px}
.topnav-right{padding:3px 0}
.topnav-pill{padding:3px 8px;font-size:9.5px}
.btn{padding:5px 11px;font-size:11px;border-radius:7px}

/* grid, не flex, із фіксованою пропорцією 7:5 — як у макеті, щоб обидва блоки
   завжди заповнювали всю ширину рядка без "мертвого" простору праворуч, і без
   бага grid-auto-fit-у-flex-дитині (без явної ширини він часто схлопується в
   одну колонку, а не лягає в декілька рядів, бо не знає "скільки є місця"). */
/* Джерела — ОКРЕМИМ повноширинним рядком під статистикою, а не вузькою 5/12
   колонкою поряд: з довгими іменами (nofluffjobs/ministryoftesting/robotaua)
   5 колонок в 5fr-колонці physically не влазять без обрізання тексту. */
.stats-bar{display:flex;flex-direction:column;gap:8px;padding:8px 16px 6px}
.stats-main{display:flex;flex-wrap:wrap;gap:6px}
.stat-card{flex:1 1 92px;min-width:88px;padding:6px 9px;border-radius:7px}
.stat-card .sc-lbl{display:flex;align-items:center;justify-content:space-between;font-size:9.5px;margin-top:0}
.stat-card .sc-lbl::after{content:'';width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.75;flex-shrink:0}
.stat-card .sc-num{font-size:17px;margin-top:2px}
.stat-card .sc-sub{font-size:8.5px;color:var(--text3);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.src-bars{width:100%;min-width:0;max-width:none;padding:8px 11px;display:block}
.src-bars-head{display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--text2);
  text-transform:uppercase;letter-spacing:.04em;font-weight:600;margin-bottom:6px}
.src-bars-head .dim{color:var(--text3);font-family:var(--font-mono);text-transform:none;font-weight:400;letter-spacing:0}
.src-stack{display:flex;height:5px;border-radius:3px;overflow:hidden;background:var(--surface-highest);margin-bottom:6px}
.src-stack div{height:100%}
.src-chips{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:5px}
.src-chip{display:flex;justify-content:space-between;gap:6px;padding:4px 9px;background:var(--bg2);
  border:1px solid var(--border);border-radius:5px;font-family:var(--font-mono);font-size:10.5px;color:var(--text2);min-width:0}
.src-chip span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.src-chip span:last-child{flex-shrink:0}

.toolbar{padding:8px 10px;display:block}
.toolbar-row1{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.toolbar-row2{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;
  padding-top:7px;margin-top:7px;border-top:1px solid var(--border)}
.tb-toggles{display:flex;gap:6px;flex-wrap:wrap}
.tb-right{display:flex;align-items:center;gap:8px}
.tb-label{padding:4px 9px;background:var(--bg2);border:1px solid var(--border);border-radius:6px}
.tb-label-danger{color:#fda4af}
.seg-btn.active{box-shadow:0 0 0 1px rgba(56,189,248,.4)}
#statsToggleBtn.active{border-color:var(--accent);background:var(--accent-container);color:var(--accent)}

/* ── 📊 Статистика ── */
.stats-panel{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:10px;margin:0 20px 12px}
.chart-card{background:var(--surface-low);border:1px solid var(--border);border-radius:var(--radius-lg);padding:12px 14px}
.chart-card-sm{grid-column:span 1}
.chart-title{font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:.04em;font-weight:600;margin-bottom:8px}
.chart-body{min-height:40px}
.chart-empty{color:var(--text3);font-size:12px;padding:10px 0;text-align:center}
.chart-svg{overflow:visible}
.chart-axis-lbl{font-family:var(--font-mono);font-size:10px;fill:var(--text2)}
.chart-val-lbl{font-family:var(--font-mono);font-size:10px;fill:var(--text2);font-weight:600}
.chart-track{fill:var(--surface-highest)}
.chart-donut-wrap{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.chart-donut-total{font-family:var(--font-mono);font-size:19px;font-weight:700;fill:var(--text)}
.chart-legend{display:flex;flex-direction:column;gap:5px;flex:1;min-width:110px}
.chart-legend-row{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--text2)}
.chart-legend-row b{margin-left:auto;color:var(--text);font-family:var(--font-mono)}
.chart-legend-dot{width:9px;height:9px;border-radius:50%;flex-shrink:0}
</style>
</head><body>

<nav class="topnav">
  <div class="topnav-brand">
    <span class="topnav-dot"></span>
    <span class="topnav-title">🔍 QA Jobs Monitor</span>
  </div>
  <div class="topnav-meta">
    <b>Petro Antonov</b><span class="dim">·</span><span>${new Date().toLocaleString('uk-UA')}</span>
    <span class="dim">·</span><span>${jobs.length} вакансій</span>${scored ? '<span class="dim">· Match-scoring</span>' : ''}
    ${(opts.dupCount || opts.contentDupCount) ? `<span class="dim">· вилучено дублів: ${(opts.dupCount || 0) + (opts.contentDupCount || 0)} (${opts.dupCount || 0} URL + ${opts.contentDupCount || 0} за змістом)</span>` : ''}
  </div>
  <div class="topnav-links">
    <a class="active" href="#">Вакансії (Таблиця)</a>
    <a href="/">Налаштування сканера (Профілі)</a>
    <a href="../../applied.html">Подані</a>
    <a href="../../later.html">Пізніше</a>
    <a href="../../archive.html">Архів</a>
  </div>
  <div class="topnav-right">
    <span class="topnav-pill n">👁 Переглянуті: ${visitedUrls.size}</span>
    <a class="topnav-pill g" href="../../applied.html">✅ Подані</a>
    <a class="topnav-pill a" href="../../later.html">⭐ Пізніше (${laterUrls.size})</a>
    <button class="btn btn-primary" id="saveStateBtn" title="✅/❌/⭐ вже зберігаються автоматично. Ця кнопка — резервна масова синхронізація (напр. якщо сервер був вимкнений)">🔄 Синхронізувати все</button>
    <button class="btn" id="clearVisited" title="Забути позначки 'переглянуто' для цього рану">🗑 Переглянуті</button>
  </div>
</nav>

<div class="stats-bar" id="statsBar">
  <div class="stats-main">
    ${scored ? `
    <div class="stat-card sc-perfect"><div class="sc-lbl">⭐ Perfect</div><div class="sc-num">${perfect}</div><div class="sc-sub">найкращий match</div></div>
    <div class="stat-card sc-good"><div class="sc-lbl">✓ Good</div><div class="sc-num">${good}</div><div class="sc-sub">гідний match</div></div>` : ''}
    <div class="stat-card sc-total"><div class="sc-lbl">Всього</div><div class="sc-num">${jobs.length}</div><div class="sc-sub">база вакансій</div></div>
    <div class="stat-card sc-filtered" id="sc-filtered"><div class="sc-lbl" id="sc-filtered-lbl">🔍 Показано</div><div class="sc-num" id="sc-filtered-num">${jobs.length}</div><div class="sc-sub">активні фільтри</div></div>
    <div class="stat-card sc-applied"  id="sc-applied"><div class="sc-lbl">✅ Подано</div><div class="sc-num">0</div><div class="sc-sub">відправлено резюме</div></div>
    <div class="stat-card sc-rejected" id="sc-rejected"><div class="sc-lbl">❌ Відхилено</div><div class="sc-num">0</div><div class="sc-sub">архівовані / скіп</div></div>
    <div class="stat-card sc-later"    id="sc-later"><div class="sc-lbl">⭐ Пізніше</div><div class="sc-num">0</div><div class="sc-sub">в закладках</div></div>
  </div>
  <div class="src-bars" id="srcBars">
    <div class="src-bars-head"><span>Розподіл за джерелами</span><span id="srcBarsCount" class="dim"></span></div>
    <div class="src-stack" id="srcStack"></div>
    <div class="src-chips" id="srcChips"></div>
  </div>
</div>

<div class="toolbar">
 <div class="toolbar-row1">
  <input type="text" class="tb-search" id="search" placeholder="🔍 Пошук за назвою, компанією, технологіями...">
  ${matchFilterUI}
  <div class="seg role-seg" id="roleSeg">
    <button class="seg-btn active" data-role="all"    onclick="setRole(this)">Всі</button>
    <button class="seg-btn"        data-role="manual" onclick="setRole(this)">✋ Manual</button>
    <button class="seg-btn"        data-role="auto"   onclick="setRole(this)">🤖 Auto</button>
  </div>
  <select class="tb-select" id="srcFilter"  onchange="applyFilters()">
    <option value="">Всі джерела</option>
    <option value="djinni">Djinni</option><option value="dou">DOU</option>
    <option value="workua">Work.ua</option><option value="robotaua">Robota.ua</option>
    <option value="justjoin">JustJoin</option><option value="pracuj">Pracuj</option>
    <option value="nofluffjobs">NoFlufJobs</option><option value="theprotocol">TheProtocol</option>
    <option value="solidjobs">SolidJobs</option><option value="rocketjobs">RocketJobs</option>
    <option value="ministryoftesting">MinistryOfTesting</option>
  </select>
  <select class="tb-select" id="countryFilter" onchange="applyFilters()">
    <option value="">Будь-яка країна</option>
    <option value="ua">🇺🇦 Україна</option>
    <option value="pl">🇵🇱 Польща</option>
    <option value="other">🌍 Інше / світ</option>
  </select>
  <select class="tb-select" id="profileFilter" onchange="applyFilters()">
    <option value="">Всі профілі</option>
    ${[...new Set(jobs.map(j => j.profileId).filter(Boolean))].map(pid => {
      const p = jobs.find(j => j.profileId === pid);
      return `<option value="${esc(pid)}">${esc(p?.profileName || pid)}</option>`;
    }).join('')}
  </select>
  <select class="tb-select" id="ageFilter" onchange="applyFilters()">
    <option value="0">Будь-яка дата</option>
    <option value="1">Сьогодні</option>
    <option value="7">Останні 7 днів</option>
    <option value="14">Останні 14 днів</option>
    <option value="30">Останні 30 днів</option>
  </select>
  <select class="tb-select" id="salFilter" onchange="applyFilters()">
    <option value="0">Будь-яка зарплата</option>
    <option value="2000">Від $2 000</option>
    <option value="3000">Від $3 000</option>
    <option value="4000">Від $4 000</option>
    <option value="5000">Від $5 000</option>
  </select>
 </div>
 <div class="toolbar-row2">
  <div class="tb-toggles">
   <label class="tb-label"><input type="checkbox" id="remoteOnly"    onchange="applyFilters()"> Remote</label>
   <label class="tb-label"><input type="checkbox" id="hideVisited"   onchange="applyFilters()"> Сховати переглянуті</label>
   <label class="tb-label"><input type="checkbox" id="showApplied"   onchange="applyFilters()"> Тільки подані</label>
   <label class="tb-label tb-label-danger"><input type="checkbox" id="hideRejected"  onchange="applyFilters()" checked> Сховати ❌</label>
  </div>
  <div class="tb-right">
   <button class="tb-btn" id="statsToggleBtn" onclick="toggleStatsPanel()">📊 Статистика</button>
   <button class="tb-btn" id="checkRejectedBtn" onclick="checkRejectedDuplicates()" title="Порівняти цей скан із раніше відхиленими вакансіями (за назвою+компанією+зарплатою) і одразу позначити збіги як ❌">🔁 Перевірити з відхиленими</button>
   <span class="count-lbl" id="countLbl"></span>
  </div>
 </div>
</div>

<div class="stats-panel" id="statsPanel" style="display:none">
  <label class="stats-follow-toggle" style="grid-column:1/-1;display:flex;align-items:center;gap:7px;font-size:12px;color:var(--text2,#9aa5b1);cursor:pointer">
    <input type="checkbox" id="statsFollowFilter" onchange="renderAllCharts()">
    Рахувати лише відфільтровані/видимі вакансії (а не всі ${jobs.length})
  </label>
  <div class="chart-card"><div class="chart-title">Вакансій по джерелах</div><div id="chartSources" class="chart-body"></div></div>
  <div class="chart-card"><div class="chart-title">Розподіл зарплат (USD, медіана вилки)</div><div id="chartSalaryHist" class="chart-body"></div></div>
  <div class="chart-card"><div class="chart-title">Топ технологій</div><div id="chartTopTech" class="chart-body"></div></div>
  <div class="chart-card chart-card-sm"><div class="chart-title">Формат роботи</div><div id="chartWorkType" class="chart-body"></div></div>
  <div class="chart-card chart-card-sm"><div class="chart-title">Manual / Auto</div><div id="chartAutoManual" class="chart-body"></div></div>
  <div class="chart-card"><div class="chart-title">Активність публікацій (днів тому)</div><div id="chartActivity" class="chart-body"></div></div>
  ${scored ? '<div class="chart-card chart-card-sm"><div class="chart-title">Match-score</div><div id="chartMatchScore" class="chart-body"></div></div>' : ''}
  <div class="chart-card"><div class="chart-title">Зарплата по джерелах (медіана USD)</div><div id="chartSalaryBySource" class="chart-body"></div></div>
</div>

<div class="tbl-wrap">
<table id="jobsTable">
<thead><tr>
  <th onclick="sortTable(0)" style="width:36px">#</th>
  <th class="no-sort" style="width:30px" title="Подався">✅</th>
  <th class="no-sort" style="width:30px" title="Не підходить">❌</th>
  <th class="no-sort" style="width:30px" title="Розглянути пізніше">⭐</th>
  ${matchThCols}
  <th onclick="sortTable(${srcCol})">Джерело</th>
  <th onclick="sortTable(${titleCol})">Посада</th>
  <th>Компанія</th>
  <th onclick="sortTable(${salCol})">Зарплата</th>
  <th onclick="sortTable(${midCol})">USD mid</th>
  <th onclick="sortTable(${midCol + 1})">Тип</th>
  <th onclick="sortTable(${midCol + 2})">Локація</th>
  <th onclick="sortTable(${midCol + 3})">Дата</th>
  <th>Технології</th>
</tr></thead>
<tbody id="tbody">${rows}</tbody>
</table>
</div>

<script>
const RUN_KEY = '${runKey}';
const VKEY = 'qa_v_' + RUN_KEY;
const AKEY = 'qa_a_' + RUN_KEY;
const RKEY = 'qa_r_' + RUN_KEY;
const LKEY = 'qa_l_' + RUN_KEY;
const SCORED = ${scored};
// Компактний зріз полів для 📊 Статистика (s=джерело, c=країна, m=USD mid,
// t=технології, w=workType, d=днів з публікації, match, a=automation-роль).
// Безпечно вставляти напряму (не як рядок для JSON.parse) — усі поля тут
// контрольовані enum/числа (джерело/країна/технології з детектора/match-тег),
// без сирого тексту вакансій, де міг би трапитись backtick чи \${.
const CHART_DATA = ${JSON.stringify(chartData)};

function loadSet(k){ try{ return new Set(JSON.parse(localStorage.getItem(k)||'[]')); } catch{ return new Set(); } }
function saveSet(k,s){ try{ localStorage.setItem(k,JSON.stringify([...s])); } catch{} }

function applyAllStates(){
  const V=loadSet(VKEY), A=loadSet(AKEY), R=loadSet(RKEY), L=loadSet(LKEY);
  document.querySelectorAll('#tbody tr').forEach(row=>{
    const id=row.dataset.id;
    row.classList.toggle('was-visited', V.has(id));
    row.classList.toggle('is-applied',  A.has(id));
    row.classList.toggle('is-rejected', R.has(id));
    row.classList.toggle('is-later',    L.has(id));
    const ca=row.querySelector('.chk-applied'),  cr=row.querySelector('.chk-rejected'), cl=row.querySelector('.chk-later');
    if(ca) ca.checked=A.has(id);
    if(cr) cr.checked=R.has(id);
    if(cl) cl.checked=L.has(id);
  });
  updateCounters();
  updateCount();
}

function flashRow(row, ok){
  row.classList.remove('sync-ok','sync-fail');
  void row.offsetWidth; // reflow — щоб анімація перезапустилась при повторних кліках
  row.classList.add(ok ? 'sync-ok' : 'sync-fail');
  setTimeout(()=>row.classList.remove('sync-ok','sync-fail'), 900);
}

function extractJobMeta(row){
  const a = row.querySelector('.job-link');
  return {
    url:         a?.href || '',
    title:       (a?.textContent || '').trim(),
    company:     row.querySelector('.company-cell')?.textContent?.trim() || '',
    source:      row.dataset.src || '',
    salary:      row.querySelector('.sal-cell')?.textContent?.trim() || '',
    profileId:   row.dataset.profile || '',
    profileName: row.dataset.profileName || '',
  };
}

// Автозбереження — жодної окремої кнопки: кожна зміна чекбоксу одразу
// летить у registry.json через /mark-job. localStorage лишається миттєвим
// UI-станом і фолбеком, якщо сервер (node server.js) не запущено.
function syncJobStatus(row, status){
  fetch('http://localhost:3737/mark-job', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ runKey: RUN_KEY, job: extractJobMeta(row), status })
  })
  .then(r=>r.json())
  .then(res=>flashRow(row, !!res.ok))
  .catch(()=>flashRow(row, false));
}

// Три взаємовиключні позначки: подався / не підходить / розглянути пізніше.
// Увімкнення однієї знімає дві інші — і в класах рядка, і в чекбоксах, і в localStorage.
const STATUS_META = {
  applied:  { key:AKEY, cls:'is-applied',  chk:'.chk-applied'  },
  rejected: { key:RKEY, cls:'is-rejected', chk:'.chk-rejected' },
  later:    { key:LKEY, cls:'is-later',    chk:'.chk-later'    },
};

function onCheck(chk, type){
  const id=chk.dataset.id, row=chk.closest('tr');
  const me = STATUS_META[type];
  let finalStatus='none';

  const s=loadSet(me.key);
  if(chk.checked){ s.add(id); row.classList.add(me.cls); finalStatus=type; }
  else { s.delete(id); row.classList.remove(me.cls); }
  saveSet(me.key,s);

  if(chk.checked){
    for(const [otherType,other] of Object.entries(STATUS_META)){
      if(otherType===type) continue;
      const os=loadSet(other.key); os.delete(id); saveSet(other.key,os);
      const oc=row.querySelector(other.chk); if(oc) oc.checked=false;
      row.classList.remove(other.cls);
    }
  }
  updateCounters();
  applyFilters();
  syncJobStatus(row, finalStatus);
}

// Порівняння з раніше відхиленими (утиль/registry.json, накопичується між усіма
// ранами) — окрема кнопка, а не автоматична дія при завантаженні сторінки, бо
// запит зачіпає ВЕСЬ реєстр відхилених і його краще виконати один раз за сесію
// перегляду, а не при кожній зміні фільтра. Перший клік іде на сервер і кешує
// результат у changedRejectedIds; повторні кліки на цій же сторінці — миттєві.
let rejectedCheckIds = null;
async function checkRejectedDuplicates(){
  const btn = document.getElementById('checkRejectedBtn');
  if (rejectedCheckIds) { applyRejectedMatches(rejectedCheckIds); return; }

  const prevLabel = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ Перевіряю...';
  try {
    const rows = [...document.querySelectorAll('#tbody tr')]
      .filter(r => !r.classList.contains('is-rejected') && !r.classList.contains('is-applied'));
    const jobs = rows.map(row => ({ id: row.dataset.id, ...extractJobMeta(row) }));
    const res  = await fetch('http://localhost:3737/check-rejected', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs }),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || (res.status + ' ' + res.statusText));
    rejectedCheckIds = data.matchedIds || [];
    applyRejectedMatches(rejectedCheckIds);
    btn.textContent = rejectedCheckIds.length
      ? ('🔁 Позначено ' + rejectedCheckIds.length + ' як ❌')
      : '🔁 Повторів не знайдено';
  } catch (err) {
    btn.textContent = '⚠ Помилка: ' + err.message;
    setTimeout(() => { btn.textContent = prevLabel; }, 3000);
  } finally {
    btn.disabled = false;
  }
}

function applyRejectedMatches(ids){
  ids.forEach(id => {
    const row = document.querySelector('tr[data-id="' + CSS.escape(id) + '"]');
    const cr  = row?.querySelector('.chk-rejected');
    if (cr && !cr.checked) { cr.checked = true; onCheck(cr, 'rejected'); }
  });
}

document.getElementById('tbody').addEventListener('click', e=>{
  const a=e.target.closest('.job-link');
  if(!a) return;
  const id=a.dataset.id, s=loadSet(VKEY);
  s.add(id); saveSet(VKEY,s);
  a.closest('tr').classList.add('was-visited');
  updateCount();
});

document.getElementById('clearVisited').addEventListener('click', ()=>{
  if(!confirm('Очистити список переглянутих?')) return;
  saveSet(VKEY, new Set());
  document.querySelectorAll('#tbody tr').forEach(r=>r.classList.remove('was-visited'));
  updateCount();
});

function updateCounters(){
  const ac=loadSet(AKEY).size, rc=loadSet(RKEY).size, lc=loadSet(LKEY).size;
  const ae=document.querySelector('#sc-applied .sc-num'), re=document.querySelector('#sc-rejected .sc-num'), le=document.querySelector('#sc-later .sc-num');
  if(ae) ae.textContent=ac;
  if(re) re.textContent=rc;
  if(le) le.textContent=lc;
}

// ── Sort ──────────────────────────────────────────────────────────────────────
let sortCol=${midCol}, sortDir=-1;
const SAL_COL=${salCol}, MID_COL=${midCol}, DATE_COL=${midCol + 3};
function sortTable(col){
  const tbody=document.getElementById('tbody');
  const rows=Array.from(tbody.querySelectorAll('tr:not(.hidden)'));
  if(sortCol===col) sortDir*=-1; else { sortCol=col; sortDir=-1; }
  document.querySelectorAll('th').forEach((th,i)=>{
    th.className=th.classList.contains('no-sort')?'no-sort':(i===col?(sortDir===1?'asc':'desc'):'');
  });
  const mO={'⭐ Perfect':0,'✓ Good':1,'~ Partial':2,'✗ Poor':3};
  rows.sort((a,b)=>{
    // Зарплата й USD mid сортуємо по вже порахованому data-mid (а не по тексту клітинки) —
    // текст типу "30 200–35 300 PLN" при простому парсингу цифр склеївся б в одне число.
    if(col===SAL_COL || col===MID_COL){
      const an=parseFloat(a.dataset.mid)||0, bn=parseFloat(b.dataset.mid)||0;
      return (an-bn)*sortDir;
    }
    // Дата — по data-days (кількість днів тому). Невідома дата завжди в кінці, незалежно від напрямку.
    if(col===DATE_COL){
      const ar=a.dataset.days, br=b.dataset.days;
      const an=ar===''?null:parseInt(ar,10), bn=br===''?null:parseInt(br,10);
      if(an===null && bn===null) return 0;
      if(an===null) return 1;
      if(bn===null) return -1;
      return (an-bn)*sortDir;
    }
    const av=a.cells[col]?.textContent?.trim()||'';
    const bv=b.cells[col]?.textContent?.trim()||'';
    if(col===3 && ${scored}){ const am=mO[av]??9,bm=mO[bv]??9; if(am!==bm) return (am-bm)*sortDir; }
    const an=parseFloat(av.replace(/[^0-9.]/g,'')), bn=parseFloat(bv.replace(/[^0-9.]/g,''));
    if(!isNaN(an)&&!isNaN(bn)) return (an-bn)*sortDir;
    return av.localeCompare(bv,'uk')*sortDir;
  });
  rows.forEach(r=>tbody.appendChild(r));
  updateCount();
}

// ── Filters ───────────────────────────────────────────────────────────────────
let currentRole='all', currentMatch='';
function setRole(btn){
  document.querySelectorAll('#roleSeg .seg-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active'); currentRole=btn.dataset.role; applyFilters();
}

// Match segment
document.querySelectorAll('#matchSeg .seg-btn')?.forEach(btn=>{
  btn.addEventListener('click',()=>{
    document.querySelectorAll('#matchSeg .seg-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    currentMatch=btn.dataset.match||'';
    applyFilters();
  });
});

function parseDate(s){
  if(!s) return null;
  const m=String(s).match(/(\\d{4}-\\d{2}-\\d{2})/);
  return m ? new Date(m[1]) : null;
}

function applyFilters(){
  const q      = document.getElementById('search').value.toLowerCase();
  const src    = document.getElementById('srcFilter').value;
  const country= document.getElementById('countryFilter')?.value || '';
  const profF  = document.getElementById('profileFilter')?.value || '';
  const rem = document.getElementById('remoteOnly').checked;
  const hv  = document.getElementById('hideVisited').checked;
  const sa  = document.getElementById('showApplied').checked;
  const hr  = document.getElementById('hideRejected').checked;
  const maxAge= parseInt(document.getElementById('ageFilter').value)||0;
  const minSal= parseInt(document.getElementById('salFilter').value)||0;
  const now = Date.now();
  const cutoff = maxAge > 0 ? now - maxAge*86400000 : 0;

  document.querySelectorAll('#tbody tr').forEach(row=>{
    const text     = row.textContent.toLowerCase();
    const rowSrc   = row.dataset.src || '';
    const rowCountry=row.dataset.country || '';
    const rowMatch = row.dataset.match || '';
    const rowRole  = row.dataset.role || 'manual';
    const rowPosted= row.dataset.posted || '';
    const isVisited= row.classList.contains('was-visited');
    const isApplied= row.classList.contains('is-applied');
    const isRejected=row.classList.contains('is-rejected');

    // USD mid from last num cell
    const midCell = row.cells[${midCol}];
    const midVal  = midCell ? parseFloat(midCell.textContent.replace(/[^0-9]/g,''))||0 : 0;

    let ageOk = true;
    if(cutoff > 0){
      const d = parseDate(rowPosted);
      ageOk = !d || d.getTime() >= cutoff;
    }

    const rowProfile = row.dataset.profile || '';
    const hide =
      (q  && !text.includes(q))                  ||
      (src && rowSrc !== src)                     ||
      (country && rowCountry !== country)         ||
      (profF && rowProfile !== profF)             ||
      (currentMatch && rowMatch !== currentMatch) ||
      (currentRole==='manual' && rowRole==='auto')||
      (currentRole==='auto'   && rowRole==='manual')||
      (rem && !text.includes('remote'))            ||
      (hv  && isVisited)                           ||
      (sa  && !isApplied)                          ||
      (hr  && isRejected)                          ||
      (!ageOk)                                     ||
      (minSal > 0 && midVal < minSal);

    row.classList.toggle('hidden', hide);
  });
  updateCount();
  // Перемальовуємо діаграми лише якщо панель хоч раз відкривали (statsRendered)
  // і увімкнено "лише відфільтровані" — щоб не рахувати 8 графіків по 1000+
  // рядків на кожне натискання клавіші в пошуку, коли панель взагалі закрита
  // або чекбокс вимкнено (тоді графіки й так не змінюються).
  if (typeof statsRendered !== 'undefined' && statsRendered && document.getElementById('statsFollowFilter')?.checked) {
    renderAllCharts();
  }
}

document.getElementById('search').addEventListener('input', applyFilters);

function updateCount(){
  const total   = document.querySelectorAll('#tbody tr').length;
  const visible = document.querySelectorAll('#tbody tr:not(.hidden)').length;
  document.getElementById('countLbl').textContent =
    visible === total ? total + ' вакансій' : visible + ' / ' + total + ' вакансій';

  const numEl = document.getElementById('sc-filtered-num');
  const lblEl = document.getElementById('sc-filtered-lbl');
  const card  = document.getElementById('sc-filtered');
  if (numEl) numEl.textContent = visible;
  if (card) {
    if (visible < total) {
      card.style.borderColor = '#3b82f6';
      card.style.background  = 'rgba(59,130,246,0.08)';
      if (lblEl) lblEl.textContent = '🔍 Показано';
    } else {
      card.style.borderColor = '';
      card.style.background  = '';
      if (lblEl) lblEl.textContent = '🔍 Показано';
    }
  }
}

// ── Source distribution: stacked bar + chip grid ────────────────────────────
(function(){
  const by={};
  document.querySelectorAll('#tbody tr').forEach(r=>{ const s=r.dataset.src||'?'; by[s]=(by[s]||0)+1; });
  const total=Object.values(by).reduce((a,b)=>a+b,0)||1;
  const srcC={pracuj:'#38bdf8',justjoin:'#10b981',djinni:'#a855f7',dou:'#0ea5e9',
               workua:'#22c55e',robotaua:'#84cc16',nofluffjobs:'#2dd4bf',
               theprotocol:'#c084fc',solidjobs:'#14b8a6',rocketjobs:'#f472b6',
               ministryoftesting:'#fb7185'};
  const sorted=Object.entries(by).sort((a,b)=>b[1]-a[1]);
  document.getElementById('srcBarsCount').textContent = sorted.length + ' портал' + (sorted.length===1?'':sorted.length<5?'и':'ів');
  document.getElementById('srcStack').innerHTML = sorted.map(([s,n])=>{
    const pct=(n/total*100).toFixed(1), c=srcC[s]||'#475569';
    return '<div style="width:'+pct+'%;background:'+c+'" title="'+s+': '+n+'"></div>';
  }).join('');
  document.getElementById('srcChips').innerHTML = sorted.map(([s,n])=>{
    const c=srcC[s]||'#475569';
    return '<div class="src-chip"><span>'+s+'</span><span style="color:'+c+';font-weight:700">'+n+'</span></div>';
  }).join('');
})();

// ── Save state ────────────────────────────────────────────────────────────────
function exportState(){
  const data={ applied:[...loadSet(AKEY)], rejected:[...loadSet(RKEY)],
               visited:[...loadSet(VKEY)], later:[...loadSet(LKEY)], savedAt:new Date().toISOString() };
  const btn=document.getElementById('saveStateBtn');
  fetch('http://localhost:3737/save-state',{
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({runKey:RUN_KEY, state:data}),
  })
  .then(r=>r.json())
  .then(res=>{
    if(btn){
      const reg=res.registry;
      btn.textContent=res.ok
        ? (reg ? '✓ '+reg.added+' нових ('+reg.totalApplied+'✓ '+reg.totalRejected+'✗ '+reg.totalLater+'⭐)' : '✓ Збережено!')
        : '❌ Помилка';
      setTimeout(()=>btn.textContent='🔄 Синхронізувати все', 3500);
    }
  })
  .catch(()=>{
    // Fallback — скачуємо як файл
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const u=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=u; a.download='state.json'; document.body.appendChild(a); a.click();
    setTimeout(()=>{ URL.revokeObjectURL(u); a.remove(); },1000);
    if(btn){ btn.textContent='⚠️ Збережено у Downloads'; setTimeout(()=>btn.textContent='🔄 Синхронізувати все',4000); }
  });
}
document.getElementById('saveStateBtn').addEventListener('click', exportState);

// ── Salary info tooltip (position:fixed, обчислюється тут, а не чистим CSS
// :hover+absolute — .tbl-wrap скролиться по горизонталі (overflow-x:auto), і
// absolute-позиціонована підказка просто обрізалась би межею контейнера) ──
document.querySelectorAll('.sal-info').forEach(el=>{
  const tip = el.querySelector('.sal-tooltip');
  if(!tip) return;
  const show=()=>{
    const r = el.getBoundingClientRect();
    tip.classList.add('show');
    const tw = tip.offsetWidth || 260;
    let left = r.left;
    if(left + tw > window.innerWidth - 10) left = window.innerWidth - tw - 10;
    tip.style.left = Math.max(10, left) + 'px';
    tip.style.top  = (r.bottom + 6) + 'px';
  };
  const hide=()=>tip.classList.remove('show');
  el.addEventListener('mouseenter', show);
  el.addEventListener('mouseleave', hide);
  el.addEventListener('focus', show);
  el.addEventListener('blur', hide);
});

// ── 📊 Статистика: прості SVG-чарти, рендеряться лише при першому розгортанні
// (на рані 1000+ вакансій нема сенсу рахувати й малювати 8 діаграм, якщо
// користувач жодного разу не відкрив панель) ──────────────────────────────────
let statsRendered = false;
function toggleStatsPanel(){
  const panel = document.getElementById('statsPanel');
  const show = panel.style.display === 'none';
  panel.style.display = show ? 'grid' : 'none';
  document.getElementById('statsToggleBtn').classList.toggle('active', show);
  if (show && !statsRendered) { renderAllCharts(); statsRendered = true; }
}

function escH(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

const SRC_COLORS = {pracuj:'#38bdf8',justjoin:'#10b981',djinni:'#a855f7',dou:'#0ea5e9',
  workua:'#22c55e',robotaua:'#84cc16',nofluffjobs:'#2dd4bf',theprotocol:'#c084fc',
  solidjobs:'#14b8a6',rocketjobs:'#f472b6',ministryoftesting:'#fb7185'};

// Горизонтальний бар-чарт: підпис зліва, трек на всю ширину, заповнення +
// значення на кінці. Один колір за замовчуванням (величина, не ідентичність) —
// або свій колір на кожен рядок (коли сам рядок І Є ідентичністю, напр. джерело).
function barChart(container, data, opts){
  opts = opts || {};
  const color = opts.color || '#38bdf8';
  const fmt   = opts.fmt   || (v => v.toLocaleString('uk-UA'));
  if (!data.length) { container.innerHTML = '<div class="chart-empty">Немає даних</div>'; return; }
  const barT = 18, gap = 7, labelW = 124, valW = 58;
  const max = Math.max.apply(null, data.map(d => d.value).concat([1]));
  const h = data.length * (barT + gap) + gap;
  const w = Math.max(320, container.clientWidth || 480);
  const trackW = Math.max(50, w - labelW - valW);
  let svg = '<svg viewBox="0 0 '+w+' '+h+'" width="100%" height="'+h+'" class="chart-svg">';
  data.forEach((d,i) => {
    const y  = gap + i*(barT+gap);
    const bw = Math.max(2, Math.round(d.value/max*trackW));
    const c  = d.color || color;
    const sub = d.n ? ' · n='+d.n : '';
    svg += '<g>'
      + '<title>'+escH(d.label)+': '+escH(fmt(d.value))+sub+'</title>'
      + '<text x="'+(labelW-8)+'" y="'+(y+barT/2)+'" text-anchor="end" dominant-baseline="central" class="chart-axis-lbl">'+escH(d.label)+'</text>'
      + '<rect x="'+labelW+'" y="'+y+'" width="'+trackW+'" height="'+barT+'" rx="4" class="chart-track"/>'
      + '<rect x="'+labelW+'" y="'+y+'" width="'+bw+'" height="'+barT+'" rx="4" fill="'+c+'"/>'
      + '<text x="'+(labelW+bw+6)+'" y="'+(y+barT/2)+'" dominant-baseline="central" class="chart-val-lbl">'+escH(fmt(d.value))+'</text>'
      + '</g>';
  });
  svg += '</svg>';
  container.innerHTML = svg;
}

// Донат: категорії — завжди з легендою (ідентичність не лише кольором).
function donutChart(container, data){
  data = data.filter(d => d.value > 0);
  if (!data.length) { container.innerHTML = '<div class="chart-empty">Немає даних</div>'; return; }
  const total = data.reduce((a,d) => a+d.value, 0) || 1;
  const r = 46, cx = 56, cy = 56, sw = 18;
  const circ = 2*Math.PI*r;
  let offset = 0, segs = '';
  data.forEach(d => {
    const frac = d.value/total, len = frac*circ;
    segs += '<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="'+d.color+'" stroke-width="'+sw+'" '
      + 'stroke-dasharray="'+len+' '+(circ-len)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 '+cx+' '+cy+')">'
      + '<title>'+escH(d.label)+': '+escH(d.value)+' ('+Math.round(frac*100)+'%)</title></circle>';
    offset += len;
  });
  const legend = data.map(d => '<div class="chart-legend-row"><span class="chart-legend-dot" style="background:'+d.color+'"></span>'
    + '<span>'+escH(d.label)+'</span><b>'+escH(d.value)+' · '+Math.round(d.value/total*100)+'%</b></div>').join('');
  container.innerHTML = '<div class="chart-donut-wrap"><svg viewBox="0 0 112 112" width="112" height="112">'+segs+
    '<text x="56" y="56" text-anchor="middle" dominant-baseline="central" class="chart-donut-total">'+total+'</text></svg>'+
    '<div class="chart-legend">'+legend+'</div></div>';
}

function median(arr){
  const s = arr.slice().sort((a,b) => a-b), mid = Math.floor(s.length/2);
  return s.length % 2 ? s[mid] : Math.round((s[mid-1]+s[mid])/2);
}

// Якщо увімкнено чекбокс "лише відфільтровані" — беремо CHART_DATA тільки
// для рядків <tr>, які зараз НЕ приховані applyFilters() (звірка по data-id,
// тому й у chartData кожен запис тепер несе id). Інакше — весь набір як раніше.
function getChartDataSource(){
  const followFilter = document.getElementById('statsFollowFilter')?.checked;
  if (!followFilter) return CHART_DATA;
  const visibleIds = new Set();
  document.querySelectorAll('#tbody tr:not(.hidden)').forEach(r => visibleIds.add(r.dataset.id));
  return CHART_DATA.filter(d => visibleIds.has(d.id));
}

function renderAllCharts(){
  const DATA = getChartDataSource();

  // 1. Вакансій по джерелах — кожне джерело і є ідентичністю, тому свій колір.
  const bySource = {};
  DATA.forEach(d => { bySource[d.s] = (bySource[d.s]||0)+1; });
  barChart(document.getElementById('chartSources'),
    Object.entries(bySource).sort((a,b) => b[1]-a[1])
      .map(([s,v]) => ({ label:s, value:v, color: SRC_COLORS[s] || '#64748b' })));

  // 2. Гістограма зарплат — одна величина, один колір (sequential).
  const salaries = DATA.filter(d => d.m > 0).map(d => d.m);
  const salBuckets = [[0,1999,'<2k'],[2000,2999,'2–3k'],[3000,3999,'3–4k'],[4000,4999,'4–5k'],
    [5000,5999,'5–6k'],[6000,7999,'6–8k'],[8000,Infinity,'8k+']];
  barChart(document.getElementById('chartSalaryHist'),
    salBuckets.map(([lo,hi,label]) => ({ label, value: salaries.filter(m => m>=lo && m<=hi).length })));

  // 3. Топ технологій.
  const techCount = {};
  DATA.forEach(d => (d.t||[]).forEach(t => { techCount[t] = (techCount[t]||0)+1; }));
  barChart(document.getElementById('chartTopTech'),
    Object.entries(techCount).sort((a,b) => b[1]-a[1]).slice(0,12).map(([t,v]) => ({ label:t, value:v })));

  // 4. Формат роботи — донат, 3-4 категорії.
  const workBuckets = { remote:0, hybrid:0, onsite:0, 'інше':0 };
  DATA.forEach(d => {
    const w = d.w||'';
    if (w.indexOf('remote')>-1) workBuckets.remote++;
    else if (w.indexOf('hybrid')>-1) workBuckets.hybrid++;
    else if (w.indexOf('onsite')>-1 || w.indexOf('office')>-1) workBuckets.onsite++;
    else workBuckets['інше']++;
  });
  const workColors = { remote:'#10b981', hybrid:'#f59e0b', onsite:'#64748b', 'інше':'#334155' };
  donutChart(document.getElementById('chartWorkType'),
    Object.entries(workBuckets).map(([k,v]) => ({ label:k, value:v, color: workColors[k] })));

  // 5. Manual / Auto.
  const autoN = DATA.filter(d => d.a).length;
  donutChart(document.getElementById('chartAutoManual'), [
    { label:'Manual', value: DATA.length-autoN, color:'#10b981' },
    { label:'Auto',   value: autoN, color:'#a855f7' },
  ]);

  // 6. Активність публікацій — днів тому, один колір.
  const days = DATA.filter(d => d.d!=null).map(d => d.d);
  const dayBuckets = [[0,0,'сьогодні'],[1,1,'вчора'],[2,3,'2–3д'],[4,7,'4–7д'],
    [8,14,'8–14д'],[15,30,'15–30д'],[31,Infinity,'30д+']];
  barChart(document.getElementById('chartActivity'),
    dayBuckets.map(([lo,hi,label]) => ({ label, value: days.filter(x => x>=lo && x<=hi).length })));

  // 7. Match-score — лише якщо скоринг увімкнено; ті самі кольори, що й у таблиці.
  if (SCORED) {
    const el = document.getElementById('chartMatchScore');
    if (el) {
      const mc = { perfect:0, good:0, partial:0, poor:0 };
      DATA.forEach(d => { if (mc[d.match]!=null) mc[d.match]++; });
      const mColors = { perfect:'#22c55e', good:'#3b82f6', partial:'#eab308', poor:'#64748b' };
      const mLabels = { perfect:'Perfect', good:'Good', partial:'Partial', poor:'Poor' };
      donutChart(el, Object.keys(mc).map(k => ({ label:mLabels[k], value:mc[k], color:mColors[k] })));
    }
  }

  // 8. Медіана зарплати по джерелах — тут джерело знову ідентичність, свій колір.
  const bySourceSal = {};
  DATA.forEach(d => { if (d.m>0) (bySourceSal[d.s] = bySourceSal[d.s]||[]).push(d.m); });
  barChart(document.getElementById('chartSalaryBySource'),
    Object.entries(bySourceSal)
      .map(([s,arr]) => ({ label:s, value: median(arr), n: arr.length, color: SRC_COLORS[s]||'#64748b' }))
      .sort((a,b) => b.value-a.value),
    { fmt: v => '$'+v.toLocaleString('uk-UA') });
}

// ── Init ──────────────────────────────────────────────────────────────────────
applyAllStates();
applyFilters();
</script>
</body></html>`;

  // 📌 закріплення панелі + діапазон зарплати (див. utils/toolbarExtras.js)
  fs.writeFileSync(file, injectExtras(html, getUsdRate()), 'utf8');
  return file;
}

async function saveAll(jobs, viewMode = 'all', opts = {}) {
  const runDir   = createRunDir(jobs.length, viewMode);
  const jsonFile = saveJson(jobs, runDir);
  const xlsxFile = await saveXlsx(jobs, runDir, viewMode);
  let htmlFile;
  try {
    htmlFile = saveHtml(jobs, runDir, viewMode, opts);
  } catch (htmlErr) {
    const logger = require('./logger');
    logger.error('output', 'saveHtml failed', { error: htmlErr.message, stack: htmlErr.stack });
    console.error('\x1b[33m  ⚠ HTML помилка: ' + htmlErr.message + '\x1b[0m');
  }
  return { jsonFile, xlsxFile, htmlFile, runDir };
}

module.exports = { saveAll, saveHtml, saveXlsx };
