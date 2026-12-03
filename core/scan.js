'use strict';
/**
 * core/scan.js
 * Спільний рушій сканування — раніше жив прямо в index.js main().
 * Не залежить від inquirer/ora/chalk: весь прогрес іде через opts.emit(event),
 * тому цей самий код використовує і CLI (index.js малює ora/ParallelDisplay),
 * і web-режим (core/scanWorker.js пересилає events у батьківський процес по IPC).
 */
const { chromium } = require('playwright-extra');
const stealthPlugin = require('puppeteer-extra-plugin-stealth');
chromium.use(stealthPlugin());

const fs   = require('fs');
const path = require('path');

const logger              = require('../utils/logger');
const stateServer         = require('../utils/stateServer');
const registry            = require('../utils/registry');
const { detectTechs }     = require('../utils/techDetector');
const generateAppliedPage = require('../utils/appliedPage');
const { saveAll }         = require('../utils/output');
const { dedupJobs }       = require('../utils/dedup');
const { fetchRates }      = require('../utils/salary');
const { loadCredentials } = require('../utils/credentials');
const { scoreJob }        = require('../utils/scorer');
const profilesStore       = require('../profiles');
const { SOURCES, MINUS_KEYWORDS } = require('./constants');

function parsePostedDate(posted) {
  if (!posted) return null;
  const iso = String(posted).match(/(\d{4}-\d{2}-\d{2})/);
  return iso ? new Date(iso[1]) : null;
}

/**
 * Скрапери шлють onProgress довільним рядком (напр. `"quality assurance" стор 7`).
 * Витягуємо ключове слово/номер сторінки, щоб фронтенд міг малювати прогрес-бар
 * і групувати історію, а не просто перезаписувати один рядок тексту.
 */
function parseProgressMessage(raw) {
  const s = String(raw || '');
  const kwMatch   = s.match(/^"([^"]+)"/);
  const pageMatch = s.match(/стор\s+(\d+)/i);
  return {
    keyword: kwMatch ? kwMatch[1] : null,
    page:    pageMatch ? parseInt(pageMatch[1], 10) : null,
  };
}

function usdMid(job) {
  const s = job.salaryParsed;
  if (!s?.usdMin) return 0;
  return Math.round((s.usdMin + (s.usdMax || s.usdMin)) / 2);
}

function saveRunMeta(runDir, data) {
  try {
    const meta = {
      finishedAt: data.finishedAt,
      profiles:   data.selectedProfiles.map(p => ({ id: p.id, name: p.name, color: p.color })),
      sources:    data.selectedSources.map(s => s.value),
      viewMode:   data.answers.viewMode,
      depth:      data.answers.depth,
      runMode:    data.answers.runMode,
      jobCount:   data.jobCount,
      stats:      data.stats,
      errors:     data.errors,
      dupCount:        data.dupCount,
      contentDupCount: data.contentDupCount,
      contentDupExamples: data.contentDupExamples,
    };
    fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
  } catch { /* meta — best effort, не критично */ }
}

function summarize(result) {
  const { jobs, stats, errors, files, dupCount, contentDupCount, contentDupExamples,
    filteredOut, filteredByAge, matchFiltered, excludedPrev, doScoring, scanMs, cancelled } = result;
  const perfect = jobs.filter(j => j.match === 'perfect').length;
  const good    = jobs.filter(j => j.match === 'good').length;
  return {
    total: jobs.length, stats, errorsCount: errors.length, dupCount, contentDupCount, contentDupExamples,
    filteredOut, filteredByAge, matchFiltered, excludedPrev, doScoring, scanMs, perfect, good, cancelled: !!cancelled,
    runDir: files.runDir, htmlFile: files.htmlFile, xlsxFile: files.xlsxFile,
  };
}

/**
 * @param {object} answers — той самий об'єкт, що раніше повертав inquirer.prompt.
 * @param {object} opts
 * @param {(evt:object)=>void} opts.emit — приймає структуровані події прогресу.
 * @param {boolean} [opts.manageStateServer=true] — чи стартувати/закривати stateServer самостійно
 *   (CLI-режим: так; web-режим: ні, бо постійний сервер уже слухає порт).
 * @param {Promise<void>} [opts.cancelPromise] — якщо передано і резолвиться під час
 *   сканування, браузер негайно закривається (це коректно перериває всі запити, що
 *   ще виконуються — вони впадуть з помилкою й будуть зафіксовані як source-error),
 *   а скан ПРОДОВЖУЄ виконання зі звичайним пайплайном (дедуп/скоринг/збереження) —
 *   тобто те, що вже встигли знайти джерела, які завершились раніше, не втрачається.
 */
async function runScan(answers, opts = {}) {
  const emit = opts.emit || (() => {});
  logger.clearLog();

  emit({ type: 'phase', phase: 'rates' });
  const rates = await fetchRates();
  emit({ type: 'rates', pln: rates.PLN, eur: rates.EUR });

  let server = null;
  if (opts.manageStateServer !== false) {
    server = stateServer.start();
  }

  const creds = loadCredentials();
  emit({ type: 'credentials', djinni: !!creds.djinni, linkedin: !!creds.linkedin });

  let excludeApplied  = new Set();
  let excludeRejected = new Set();
  if (answers.usePrevious) {
    const regSets   = registry.getExcludeSets();
    excludeApplied  = regSets.applied;
    excludeRejected = regSets.rejected;
  }
  const registryStatsAtStart = registry.getStats();

  // viewMode 'all' обіцяє "повний список БЕЗ фільтру по резюме" — тому мінус-слова
  // тут ігноруються навіть якщо answers.minusFilters не порожній. Це реальний баг,
  // знайдений у сесії: у веб-формі чекбокси мінус-слів лише ХОВАЮТЬСЯ для 'all'
  // (щоб не плутати користувача), але Alpine-стан з дефолтом ['automation','junior']
  // нікуди не зникає й далі надсилався на сервер — тому "Всі вакансії" мовчки
  // відфільтровував 60-90% результатів (усе, що згадує Selenium/Cypress/junior
  // будь-де в описі). У CLI цього бага не було (inquirer просто не питає це поле).
  const activeMinusWords = answers.viewMode === 'all'
    ? []
    : (answers.minusFilters || []).flatMap(f => MINUS_KEYWORDS[f] || []);
  const doScoring  = answers.viewMode !== 'all';
  const matchOnly  = answers.viewMode === 'match_only';
  const selectedSources  = SOURCES.filter(s => answers.sources.includes(s.value));
  const selectedProfiles = profilesStore.getAll().filter(p => answers.profiles.includes(p.id));

  const mergedKeywords   = [...new Set(selectedProfiles.flatMap(p => p.keywords || []))];
  const mergedTitleMatch = [...new Set(selectedProfiles.flatMap(p => p.titleMustMatch || []))];

  const mergedOverrides = {};
  for (const profile of selectedProfiles) {
    for (const [src, cfg] of Object.entries(profile.sourceOverrides || {})) {
      if (!mergedOverrides[src]) mergedOverrides[src] = [];
      const existing = new Set(mergedOverrides[src].map(x => JSON.stringify(x)));
      for (const item of Array.isArray(cfg) ? cfg : [cfg]) {
        const key = JSON.stringify(item);
        if (!existing.has(key)) { mergedOverrides[src].push(item); existing.add(key); }
      }
    }
  }

  emit({
    type: 'config',
    profiles: selectedProfiles.map(p => ({ id: p.id, name: p.name })),
    sources:  selectedSources.map(s => s.value),
    depth: answers.depth, runMode: answers.runMode, viewMode: answers.viewMode,
    minusFilters: answers.minusFilters || [], maxAge: answers.maxAge,
    registryStats: registryStatsAtStart,
  });

  const scanStart = Date.now();
  const browser = await chromium.launch({
    headless: answers.headless,
    args: [
      '--no-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-profile-error-dialogs',
      '--disable-session-crashed-bubble',
    ],
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    viewport:  { width: 1440, height: 900 },
    locale:    'en-US',
    extraHTTPHeaders: { 'Accept-Language': 'en-US,en;q=0.9' },
  });

  // Скасування "з м'яким приземленням": закриваємо браузер одразу, як тільки
  // прийшов сигнал — усі запити, що ще виконуються, впадуть з помилкою (це
  // ловиться нижче в try/catch кожного джерела), а джерела, що вже завершились,
  // лишаються в allJobs/stats недоторканими. Далі скан продовжує звичайний
  // пайплайн (дедуп → скоринг → збереження) з тим, що встигли зібрати.
  let cancelled = false;
  if (opts.cancelPromise) {
    opts.cancelPromise.then(() => {
      cancelled = true;
      emit({ type: 'log', text: '⏹ Скасування — завершую активні запити й зберігаю вже знайдене...' });
      browser.close().catch(() => {});
    });
  }

  const allJobs = [];
  const stats   = {};
  const errors  = [];

  const scrapOpts = {
    maxPages:        answers.depth,
    keywords:        mergedKeywords,
    titleMustMatch:  mergedTitleMatch,
    sourceOverrides: mergedOverrides,
  };

  emit({ type: 'phase', phase: 'scraping' });

  if (answers.runMode === 'parallel') {
    const results = await Promise.allSettled(
      selectedSources.map(async (src) => {
        emit({ type: 'source-start', source: src.value });
        const srcPage = await context.newPage();
        const t0 = Date.now();
        const srcOpts = {
          ...scrapOpts,
          onProgress: (msg) => emit({ type: 'source-progress', source: src.value, message: msg, ...parseProgressMessage(msg) }),
        };
        try {
          const srcJobs = await src.fn(srcPage, srcOpts);
          emit({ type: 'source-done', source: src.value, count: srcJobs.length, elapsed: Date.now() - t0 });
          return { source: src.value, jobs: srcJobs };
        } catch (err) {
          emit({ type: 'source-error', source: src.value, error: err.message, elapsed: Date.now() - t0 });
          throw err;
        } finally {
          await srcPage.close().catch(() => {});
        }
      })
    );

    for (let i = 0; i < results.length; i++) {
      const src = selectedSources[i];
      const res = results[i];
      if (res.status === 'fulfilled') {
        stats[src.value] = res.value.jobs.length;
        allJobs.push(...res.value.jobs);
      } else {
        stats[src.value] = 0;
        errors.push({ source: src.value, error: res.reason?.message || 'unknown' });
        logger.error('scan', `Source ${src.value} failed`, { error: res.reason?.message });
      }
    }
  } else {
    const page = await context.newPage();
    for (const src of selectedSources) {
      if (cancelled) break; // не починаємо нове джерело, якщо вже прийшов сигнал скасування
      emit({ type: 'source-start', source: src.value });
      const t0 = Date.now();
      try {
        const srcOpts = {
          ...scrapOpts,
          onProgress: (msg) => emit({ type: 'source-progress', source: src.value, message: msg, ...parseProgressMessage(msg) }),
        };
        const srcJobs = await src.fn(page, srcOpts);
        const elapsed = Date.now() - t0;
        stats[src.value] = srcJobs.length;
        const withSalary = srcJobs.filter(j => j.salaryParsed?.usdMin > 0);
        const avgUsd = withSalary.length
          ? Math.round(withSalary.reduce((s, j) => s + (j.salaryParsed.usdMin + j.salaryParsed.usdMax) / 2, 0) / withSalary.length)
          : null;
        emit({ type: 'source-done', source: src.value, count: srcJobs.length, elapsed, withSalary: withSalary.length, avgUsd });
        allJobs.push(...srcJobs);
      } catch (err) {
        errors.push({ source: src.value, error: err.message });
        logger.error('scan', `Source ${src.value} failed`, { error: err.message });
        emit({ type: 'source-error', source: src.value, error: err.message, elapsed: Date.now() - t0 });
      }
    }
  }

  await browser.close().catch(() => {}); // вже міг бути закритий обробником скасування — це нормально
  const scanMs = Date.now() - scanStart;
  emit({ type: 'phase', phase: 'processing', scanMs, rawCount: allJobs.length });

  // ── Дедуплікація (за URL і за змістом — див. utils/dedup.js) ─────────────
  const dedupResult = dedupJobs(allJobs);
  let jobs = dedupResult.jobs;
  const { dupCount, contentDupCount, contentDupExamples } = dedupResult;

  // ── Технології ──────────────────────────────────────────────────────────
  jobs = jobs.map(job => {
    const searchText = [job.title, job.description, job.requirements, job.snippet,
      (job.technologies || []).join(' ')].filter(Boolean).join(' ');
    return { ...job, technologies: detectTechs(job.technologies, searchText) };
  });

  // ── Мінус-фільтр ────────────────────────────────────────────────────────
  let filteredOut = 0;
  if (activeMinusWords.length > 0) {
    const before = jobs.length;
    jobs = jobs.filter(job => {
      const text = [job.title, job.description, job.requirements,
        (job.technologies || []).join(' ')].join(' ').toLowerCase();
      return !activeMinusWords.some(w => text.includes(w.toLowerCase()));
    });
    filteredOut = before - jobs.length;
  }

  // ── Виключаємо подані/відхилені ────────────────────────────────────────
  let excludedPrev = 0;
  if (excludeApplied.size > 0 || excludeRejected.size > 0) {
    const before = jobs.length;
    jobs = jobs.filter(job => {
      const url = (job.url || '').split('?')[0].replace(/-[0-9a-f]{8}$/, '');
      return !excludeApplied.has(url) && !excludeRejected.has(url);
    });
    excludedPrev = before - jobs.length;
  }

  // ── Фільтр по даті ──────────────────────────────────────────────────────
  let filteredByAge = 0;
  if (answers.maxAge > 0) {
    const cutoff = new Date(Date.now() - answers.maxAge * 86400000);
    const before = jobs.length;
    jobs = jobs.filter(job => {
      const d = parsePostedDate(job.posted);
      return !d || d >= cutoff;
    });
    filteredByAge = before - jobs.length;
  }

  // ── Скоринг ─────────────────────────────────────────────────────────────
  if (doScoring) {
    jobs = jobs.map(job => {
      let bestScore = -1, bestMatch = 'poor', bestProfile = selectedProfiles[0];
      let bestReasons, bestDims;
      for (const profile of selectedProfiles) {
        const result = scoreJob(job, profile);
        if (result.score > bestScore) {
          bestScore   = result.score;
          bestMatch   = result.match;
          bestProfile = profile;
          bestReasons = result.reasons;
          bestDims    = result.dims;
        }
      }
      return {
        ...job,
        score: bestScore, match: bestMatch,
        profileId: bestProfile.id, profileName: bestProfile.name, profileColor: bestProfile.color,
        matchReasons: { ...bestReasons, dims: bestDims },
      };
    });
  }

  let matchFiltered = 0;
  if (matchOnly) {
    const before = jobs.length;
    jobs = jobs.filter(j => j.score >= 55);
    matchFiltered = before - jobs.length;
  }

  if (doScoring) {
    const matchOrder = { perfect: 0, good: 1, partial: 2, poor: 3 };
    jobs.sort((a, b) => {
      const md = (matchOrder[a.match] ?? 3) - (matchOrder[b.match] ?? 3);
      if (md !== 0) return md;
      return usdMid(b) - usdMid(a);
    });
  } else {
    jobs.sort((a, b) => usdMid(b) - usdMid(a));
  }

  // ── Збереження ──────────────────────────────────────────────────────────
  emit({ type: 'phase', phase: 'saving' });
  let files = {};
  try {
    const visitedUrls = registry.getVisitedSet();
    const laterUrls    = registry.getLaterSet();
    files = await saveAll(jobs, answers.viewMode, { visitedUrls, laterUrls, dupCount, contentDupCount });
    if (files.runDir) {
      if (opts.manageStateServer !== false) {
        stateServer.setRunDir(files.runDir);
      }
      saveRunMeta(files.runDir, {
        answers, selectedProfiles, selectedSources, stats, errors,
        jobCount: jobs.length, finishedAt: new Date().toISOString(),
        dupCount, contentDupCount, contentDupExamples,
      });
      emit({ type: 'run-dir', dir: files.runDir });
    }
  } catch (err) {
    logger.error('scan', 'Save failed', { error: err.message });
    emit({ type: 'log', level: 'error', text: 'Помилка збереження: ' + err.message });
  }

  try { generateAppliedPage(); } catch { /* best effort */ }

  if (opts.manageStateServer !== false && server) {
    server.close();
  }

  const result = {
    jobs, stats, errors, files,
    dupCount, contentDupCount, contentDupExamples,
    filteredOut, filteredByAge, matchFiltered, excludedPrev,
    doScoring, scanMs, cancelled,
  };

  emit({ type: 'done', result: summarize(result) });
  return result;
}

module.exports = { runScan, usdMid, parsePostedDate };
