'use strict';
/**
 * utils/registry.js
 * Центральний реєстр: applied, rejected, visited — накопичується між усіма ранами.
 */
const fs   = require('fs');
const path = require('path');

const REGISTRY_FILE = path.join(__dirname, '..', 'registry.json');

// Нелінійна воронка — з будь-якого етапу можна перейти в термінальний
// (відмова/відкликав/без відповіді), не тільки з останнього по списку.
// tech_interview має лічильник раунду (techRound) — не окремі статуси на раунд.
const STATUSES = {
  applied:         'Подано',
  screening:       'Скринінг з рекрутером',
  tech_interview:  'Технічна співбесіда',
  test_task:       'Тестове завдання',
  final_interview: 'Фінальна / з менеджером',
  offer:           'Оффер отримано',
  offer_accepted:  'Оффер прийнято',
  offer_declined:  'Оффер відхилено (мною)',
  rejected:        'Відмова від компанії',
  withdrawn:       'Відкликав сам',
  no_response:     'Без відповіді',
};

// Термінальні статуси — заявка більше не "жива", не рахуємо в ghosting-детекторі.
const TERMINAL_STATUSES = new Set(['offer_accepted', 'offer_declined', 'rejected', 'withdrawn', 'no_response']);

// Скільки днів без зміни статусу до підказки "можливо, це гост" — довше для
// щойно поданої заявки (компанії відповідають повільніше на масовий потік),
// коротше після того, як людина вже почала спілкуватись (там очікування швидше).
const GHOSTING_THRESHOLDS = { applied: 14, default: 7 };

function load() {
  if (!fs.existsSync(REGISTRY_FILE)) return { applied: {}, rejected: {}, visited: {}, later: {}, archived: {} };
  try {
    const data = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'));
    if (!data.visited) data.visited = {};
    if (!data.later) data.later = {};
    if (!data.archived) data.archived = {};
    return data;
  } catch {
    return { applied: {}, rejected: {}, visited: {}, later: {}, archived: {} };
  }
}

function save(registry) {
  registry.updatedAt = new Date().toISOString();
  fs.writeFileSync(REGISTRY_FILE, JSON.stringify(registry, null, 2), 'utf8');
}

function normUrl(url) {
  return (url || '')
    .split('?')[0]
    .replace(/-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, '')
    .replace(/-[0-9a-f]{8}$/, '')
    .replace(/\/$/, '');
}

/**
 * Зливаємо state.json одного рану в центральний реєстр.
 * state включає applied[], rejected[], visited[].
 */
function mergeState(stateData, jobsData, runDir) {
  const reg     = load();
  const runName = path.basename(runDir);
  let added = 0;

  const jobMeta = {};
  for (const job of (jobsData || [])) {
    const u = normUrl(job.url);
    if (u) jobMeta[u] = { title: job.title, company: job.company, source: job.source, salary: job.salary };
  }

  for (const url of (stateData.applied || [])) {
    const u = normUrl(url);
    if (!u) continue;
    if (!reg.applied[u]) {
      reg.applied[u] = { ...(jobMeta[u] || {}), appliedAt: stateData.savedAt || new Date().toISOString(), runDir: runName };
      added++;
    }
  }

  for (const url of (stateData.rejected || [])) {
    const u = normUrl(url);
    if (!u) continue;
    if (!reg.rejected[u]) {
      reg.rejected[u] = { ...(jobMeta[u] || {}), rejectedAt: stateData.savedAt || new Date().toISOString(), runDir: runName };
      added++;
    }
  }

  for (const url of (stateData.visited || [])) {
    const u = normUrl(url);
    if (!u) continue;
    if (!reg.visited[u]) {
      reg.visited[u] = { visitedAt: stateData.savedAt || new Date().toISOString(), runDir: runName };
      added++;
    }
  }

  if (!reg.later) reg.later = {};
  for (const url of (stateData.later || [])) {
    const u = normUrl(url);
    if (!u || reg.applied[u] || reg.rejected[u]) continue; // пізніше — лише якщо ще не подано/відхилено
    if (!reg.later[u]) {
      reg.later[u] = { ...(jobMeta[u] || {}), savedAt: stateData.savedAt || new Date().toISOString(), runDir: runName };
      added++;
    }
  }

  save(reg);
  return {
    added,
    totalApplied:  Object.keys(reg.applied).length,
    totalRejected: Object.keys(reg.rejected).length,
    totalVisited:  Object.keys(reg.visited).length,
    totalLater:    Object.keys(reg.later).length,
  };
}

function getExcludeSets() {
  const reg = load();
  return {
    applied:  new Set(Object.keys(reg.applied)),
    rejected: new Set(Object.keys(reg.rejected)),
  };
}

function getVisitedSet() {
  const reg = load();
  return new Set(Object.keys(reg.visited));
}

function getLaterSet() {
  const reg = load();
  return new Set(Object.keys(reg.later || {}));
}

/** Усі вакансії, позначені "розглянути пізніше" — для later.html. */
function getAllLater() {
  const reg = load();
  return Object.entries(reg.later || {})
    .map(([url, meta]) => ({ url, ...meta }))
    .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
}

/** Прибирає позначку "пізніше" (сама вакансія нікуди не зникає — просто знята позначка). */
function deleteLater(url) {
  const reg = load();
  const u = normUrl(url);
  if (!reg.later?.[u]) return { ok: false, error: 'Not found' };
  delete reg.later[u];
  save(reg);
  return { ok: true };
}

function daysSince(iso) {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  return Math.floor(ms / 86400000);
}

function isGhosted(entry) {
  if (TERMINAL_STATUSES.has(entry.status)) return false;
  const threshold = GHOSTING_THRESHOLDS[entry.status] ?? GHOSTING_THRESHOLDS.default;
  const idle = daysSince(entry.lastActivityAt || entry.appliedAt);
  return idle !== null && idle >= threshold;
}

function getAllApplied() {
  const reg = load();
  return Object.entries(reg.applied)
    .map(([url, meta]) => {
      const entry = {
        url, status: 'applied', comment: '', statusHistory: [], techRound: 1, testDeadline: '',
        lastActivityAt: meta.appliedAt, ...meta,
      };
      entry.daysIdle = daysSince(entry.lastActivityAt || entry.appliedAt);
      entry.isGhosted = isGhosted(entry);
      return entry;
    })
    .sort((a, b) => new Date(b.appliedAt) - new Date(a.appliedAt));
}

/** Заявки, які, судячи з часу без відповіді, ймовірно "заглухли" — підказка, не обов'язок пам'ятати самому. */
function getGhostingCandidates() {
  return getAllApplied().filter(e => e.isGhosted);
}

/**
 * Оновлює статус і/або коментар для конкретної поданої заявки.
 * Пише запис в statusHistory лише коли статус справді змінився.
 * lastActivityAt оновлюється при будь-якій зміні — саме на ньому тримається ghosting-детектор.
 */
function updateApplied(url, { status, comment, salary } = {}) {
  const reg = load();
  const u = normUrl(url);
  const entry = reg.applied[u];
  if (!entry) return { ok: false, error: 'Not found' };

  if (!entry.statusHistory) entry.statusHistory = [{ status: entry.status || 'applied', at: entry.appliedAt || new Date().toISOString() }];

  const now = new Date().toISOString();
  if (status && STATUSES[status] && status !== entry.status) {
    entry.status = status;
    entry.statusHistory.push({ status, at: now });
    entry.lastActivityAt = now;
  }
  if (comment !== undefined) {
    entry.comment = comment;
  }
  // Ручне редагування зарплати на applied.html — для вакансій, де на сторінці
  // списку вона не показана (sal-unknown/"$ тір"/тощо), але кандидат дізнався
  // реальну суму під час подачі заявки чи співбесіди. Зберігаємо як є, без
  // парсингу/конвертації — це вільний текст від юзера, а не скрапнуте поле.
  if (salary !== undefined) {
    entry.salary = salary;
  }

  save(reg);
  return { ok: true, entry };
}

/** +1 до лічильника раунду технічної співбесіди (кілька раундів — не окремі статуси). */
function incrementTechRound(url) {
  const reg = load();
  const u = normUrl(url);
  const entry = reg.applied[u];
  if (!entry) return { ok: false, error: 'Not found' };
  entry.techRound = (entry.techRound || 1) + 1;
  entry.lastActivityAt = new Date().toISOString();
  save(reg);
  return { ok: true, entry };
}

/** Дедлайн тестового завдання — окреме поле, не статус. */
function setTestDeadline(url, deadline) {
  const reg = load();
  const u = normUrl(url);
  const entry = reg.applied[u];
  if (!entry) return { ok: false, error: 'Not found' };
  entry.testDeadline = deadline || '';
  save(reg);
  return { ok: true, entry };
}

/** Повністю прибирає заявку з реєстру поданих (незворотно — стирає й statusHistory). */
function deleteApplied(url) {
  const reg = load();
  const u = normUrl(url);
  if (!reg.applied[u]) return { ok: false, error: 'Not found' };
  delete reg.applied[u];
  save(reg);
  return { ok: true };
}

/**
 * Архівування — на відміну від deleteApplied, НЕ стирає дані: переносить
 * заявку з applied в окреме сховище archived (зі всією історією статусів),
 * щоб прибрати її з активного списку "Подані", але лишити для довгострокової
 * статистики на сторінці "Архів". Відворотна дія — unarchiveApplied.
 */
function archiveApplied(url) {
  const reg = load();
  const u = normUrl(url);
  const entry = reg.applied[u];
  if (!entry) return { ok: false, error: 'Not found' };
  delete reg.applied[u];
  reg.archived[u] = { ...entry, archivedAt: new Date().toISOString() };
  save(reg);
  return { ok: true, entry: reg.archived[u] };
}

/** Повертає архівовану заявку назад у активний список "Подані". */
function unarchiveApplied(url) {
  const reg = load();
  const u = normUrl(url);
  const entry = reg.archived[u];
  if (!entry) return { ok: false, error: 'Not found' };
  delete reg.archived[u];
  const { archivedAt, ...rest } = entry;
  reg.applied[u] = rest;
  save(reg);
  return { ok: true, entry: reg.applied[u] };
}

/** Незворотне видалення вже архівованої заявки (прибрати сміття з архіву назавжди). */
function deleteArchived(url) {
  const reg = load();
  const u = normUrl(url);
  if (!reg.archived[u]) return { ok: false, error: 'Not found' };
  delete reg.archived[u];
  save(reg);
  return { ok: true };
}

function getAllArchived() {
  const reg = load();
  return Object.entries(reg.archived)
    .map(([url, meta]) => {
      const entry = {
        url, status: 'applied', comment: '', statusHistory: [], techRound: 1, testDeadline: '',
        lastActivityAt: meta.appliedAt, ...meta,
      };
      entry.daysIdle = daysSince(entry.lastActivityAt || entry.appliedAt);
      return entry;
    })
    .sort((a, b) => new Date(b.archivedAt) - new Date(a.archivedAt));
}

/**
 * Історична аналітика "за весь час" — об'єднує активні (applied) й архівовані
 * заявки разом (архівування лише прибирає зі списку "в роботі", воно не має
 * стирати заявку з підсумкової статистики). Метрики, яких немає у звичайній
 * getFunnelStats(): швидкість першої відповіді, час до фінального результату,
 * щомісячна динаміка подач — усе, що має сенс лише на довшому горизонті.
 */
function getHistoryStats() {
  const all = [...getAllApplied(), ...getAllArchived()];
  const total = all.length;

  const byStatus = {};
  for (const k of Object.keys(STATUSES)) byStatus[k] = 0;
  all.forEach(e => { byStatus[e.status] = (byStatus[e.status] || 0) + 1; });

  const REACHED_INTERVIEW = new Set(['tech_interview', 'test_task', 'final_interview', 'offer', 'offer_accepted', 'offer_declined']);
  const OFFERS = new Set(['offer', 'offer_accepted']);
  const bySource = {};
  all.forEach(e => {
    const s = e.source || '?';
    if (!bySource[s]) bySource[s] = { total: 0, reachedInterview: 0, offers: 0, rejected: 0 };
    bySource[s].total++;
    if (REACHED_INTERVIEW.has(e.status)) bySource[s].reachedInterview++;
    if (OFFERS.has(e.status)) bySource[s].offers++;
    if (e.status === 'rejected') bySource[s].rejected++;
  });

  // Щомісячна динаміка подач (YYYY-MM → кількість) — для графіка тренду.
  const byMonth = {};
  all.forEach(e => {
    const m = (e.appliedAt || '').slice(0, 7);
    if (!m) return;
    byMonth[m] = (byMonth[m] || 0) + 1;
  });

  // Швидкість першої відповіді — від подачі до першої зміни статусу (будь-якої).
  const firstResponseDays = [];
  all.forEach(e => {
    const hist = e.statusHistory || [];
    if (hist.length < 2) return;
    const d0 = new Date(hist[0].at).getTime();
    const d1 = new Date(hist[1].at).getTime();
    if (!isNaN(d0) && !isNaN(d1) && d1 >= d0) firstResponseDays.push((d1 - d0) / 86400000);
  });

  // Час до фінального результату — лише для вже завершених (термінальний статус).
  const outcomeDays = [];
  all.forEach(e => {
    if (!TERMINAL_STATUSES.has(e.status)) return;
    const start = new Date(e.appliedAt).getTime();
    const end   = new Date(e.lastActivityAt || e.appliedAt).getTime();
    if (!isNaN(start) && !isNaN(end) && end >= start) outcomeDays.push((end - start) / 86400000);
  });

  const avg = arr => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;

  const offersCount    = all.filter(e => OFFERS.has(e.status)).length;
  const rejectedCount  = all.filter(e => e.status === 'rejected').length;
  const noResponseCount = all.filter(e => e.status === 'no_response').length;
  const activeCount    = all.filter(e => !TERMINAL_STATUSES.has(e.status)).length;

  return {
    total,
    activeCount,
    archivedCount: getAllArchived().length,
    byStatus,
    bySource,
    byMonth,
    offersCount,
    offerRate: total ? Math.round(offersCount / total * 1000) / 10 : 0,
    rejectedCount,
    rejectionRate: total ? Math.round(rejectedCount / total * 1000) / 10 : 0,
    noResponseCount,
    avgFirstResponseDays: avg(firstResponseDays),
    avgOutcomeDays: avg(outcomeDays),
  };
}

/** Воронка конверсії: скільки заявок на кожному етапі, і розріз по джерелу/профілю. */
function getFunnelStats() {
  const all = getAllApplied();
  const byStage = {};
  for (const k of Object.keys(STATUSES)) byStage[k] = 0;
  all.forEach(e => { byStage[e.status] = (byStage[e.status] || 0) + 1; });

  const REACHED_INTERVIEW = new Set(['tech_interview', 'test_task', 'final_interview', 'offer', 'offer_accepted', 'offer_declined']);
  const bySource = {};
  const byProfile = {};
  all.forEach(e => {
    const s = e.source || '?';
    if (!bySource[s]) bySource[s] = { total: 0, reachedInterview: 0, offers: 0 };
    bySource[s].total++;
    if (REACHED_INTERVIEW.has(e.status)) bySource[s].reachedInterview++;
    if (e.status === 'offer' || e.status === 'offer_accepted') bySource[s].offers++;

    if (e.profileId) {
      const p = e.profileName || e.profileId;
      if (!byProfile[p]) byProfile[p] = { total: 0, reachedInterview: 0, offers: 0 };
      byProfile[p].total++;
      if (REACHED_INTERVIEW.has(e.status)) byProfile[p].reachedInterview++;
      if (e.status === 'offer' || e.status === 'offer_accepted') byProfile[p].offers++;
    }
  });

  return { total: all.length, byStage, bySource, byProfile, ghostingCount: all.filter(e => e.isGhosted).length };
}

/**
 * Точкове встановлення статусу однієї вакансії (для автозбереження чекбоксів у jobs.html —
 * без окремої кнопки "Зберегти", кожна зміна одразу летить сюди).
 * status: 'applied' | 'rejected' | 'later' | 'none' (зняти всі три позначки)
 * Усі три позначки взаємовиключні — встановлення однієї знімає інші дві.
 */
function setJobStatus(url, status, meta = {}, runDir = '') {
  const reg = load();
  if (!reg.later) reg.later = {};
  const u = normUrl(url);
  if (!u) return { ok: false, error: 'Invalid url' };
  const now = new Date().toISOString();

  if (status === 'applied') {
    delete reg.rejected[u];
    delete reg.later[u];
    const existing = reg.applied[u];
    reg.applied[u] = {
      ...meta,
      appliedAt:      existing?.appliedAt || now,
      runDir:         runDir || existing?.runDir || '',
      status:         existing?.status || 'applied',
      comment:        existing?.comment || '',
      techRound:      existing?.techRound || 1,
      testDeadline:   existing?.testDeadline || '',
      lastActivityAt: existing?.lastActivityAt || now,
      statusHistory: existing?.statusHistory || [{ status: 'applied', at: now }],
    };
  } else if (status === 'rejected') {
    delete reg.applied[u];
    delete reg.later[u];
    reg.rejected[u] = { ...meta, rejectedAt: reg.rejected[u]?.rejectedAt || now, runDir: runDir || '' };
  } else if (status === 'later') {
    delete reg.applied[u];
    delete reg.rejected[u];
    reg.later[u] = { ...meta, savedAt: reg.later[u]?.savedAt || now, runDir: runDir || '' };
  } else {
    delete reg.applied[u];
    delete reg.rejected[u];
    delete reg.later[u];
  }

  save(reg);
  return {
    ok: true,
    stats: {
      applied:  Object.keys(reg.applied).length,
      rejected: Object.keys(reg.rejected).length,
      later:    Object.keys(reg.later).length,
    },
  };
}

function getStats() {
  const reg = load();
  return {
    applied:  Object.keys(reg.applied).length,
    rejected: Object.keys(reg.rejected).length,
    visited:  Object.keys(reg.visited || {}).length,
    later:    Object.keys(reg.later || {}).length,
    updatedAt: reg.updatedAt || null,
  };
}

module.exports = {
  load, save, mergeState, getExcludeSets, getVisitedSet, getAllApplied, getStats,
  updateApplied, setJobStatus, incrementTechRound, setTestDeadline, deleteApplied,
  getGhostingCandidates, getFunnelStats, normUrl, STATUSES, TERMINAL_STATUSES,
  getLaterSet, getAllLater, deleteLater,
  archiveApplied, unarchiveApplied, deleteArchived, getAllArchived, getHistoryStats,
};
