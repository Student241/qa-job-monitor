'use strict';
/**
 * utils/stateServer.js
 * Спільний API-роутер для збереження стану з браузера (localhost:3737):
 *   POST /save-state     — масове збереження applied/rejected/visited з jobs.html
 *   POST /update-applied — зміна статусу/коментаря заявки в applied.html
 *   POST /mark-job       — точкове автозбереження одного чекбоксу (без кнопки) з jobs.html
 *   POST /tech-round     — +1 раунд технічної співбесіди
 *   POST /test-deadline  — дедлайн тестового завдання
 *   POST /delete-applied — незворотне видалення заявки з реєстру
 *   GET  /funnel-stats   — воронка конверсії (по етапах/джерелах/профілях)
 *   POST /check-rejected — знайти в поточному ранy вакансії, що за змістом
 *                          збігаються з раніше відхиленими (кнопка в jobs.html)
 *   POST /delete-later   — прибрати позначку ⭐ "розглянути пізніше"
 *   POST /add-applied       — вручну додати заявку, подану повз сканер
 *   POST /archive-applied   — перенести заявку з "Подані" в архів (зворотно)
 *   POST /unarchive-applied — повернути заявку з архіву назад у "Подані"
 *   POST /delete-archived    — незворотне видалення вже архівованої заявки
 *
 * handleApi() винесено окремо, щоб той самий роутинг використовували і CLI-режим
 * (start() тут, у index.js), і web-режим (web/app.js слухає той самий порт і
 * викликає handleApi() напряму, без другого http.createServer).
 */
const http    = require('http');
const fs      = require('fs');
const path    = require('path');
const registry            = require('./registry');
const generateAppliedPage = require('./appliedPage');
const generateLaterPage   = require('./laterPage');
const generateArchivePage = require('./archivePage');
const { matchesRejected } = require('./dedup');

const PORT        = 3737;
const OUTPUT_BASE = path.join(__dirname, '..', 'output');

let currentRunDir = null;
function setRunDir(dir) { currentRunDir = dir; }
function getRunDir() { return currentRunDir; }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

/**
 * Обробляє один HTTP-запит, якщо він відповідає одному з відомих роутів.
 * Повертає true, якщо запит оброблено (відповідь уже надіслана).
 */
async function handleApi(req, res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }

  if (req.method === 'POST' && req.url === '/save-state') {
    try {
      const { runKey, state } = JSON.parse(await readBody(req));
      let targetDir = currentRunDir;

      if (!targetDir && fs.existsSync(OUTPUT_BASE)) {
        const dirs = fs.readdirSync(OUTPUT_BASE)
          .filter(d => d === runKey || d.startsWith('run_'))
          .sort().reverse();
        if (dirs.length > 0) targetDir = path.join(OUTPUT_BASE, dirs[0]);
      }

      if (!targetDir || !fs.existsSync(targetDir)) {
        sendJson(res, 404, { ok: false, error: 'Run dir not found' });
        return true;
      }

      fs.writeFileSync(path.join(targetDir, 'state.json'), JSON.stringify(state, null, 2), 'utf8');

      let jobs = [];
      const jobsFile = path.join(targetDir, 'jobs.json');
      if (fs.existsSync(jobsFile)) {
        try { jobs = JSON.parse(fs.readFileSync(jobsFile, 'utf8')); } catch { /* ignore */ }
      }
      const mergeResult = registry.mergeState(state, jobs, targetDir);
      try { generateAppliedPage(); } catch { /* ignore */ }
      try { generateLaterPage(); } catch { /* ignore */ }
      try { generateArchivePage(); } catch { /* ignore */ }

      sendJson(res, 200, { ok: true, file: path.join(targetDir, 'state.json'), registry: mergeResult });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/update-applied') {
    try {
      const { url, status, comment, salary } = JSON.parse(await readBody(req));
      const result = registry.updateApplied(url, { status, comment, salary });
      if (!result.ok) { sendJson(res, 404, result); return true; }
      try { generateAppliedPage(); } catch { /* ignore */ }
      if (status) { try { generateArchivePage(); } catch { /* ignore */ } }
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/mark-job') {
    try {
      const { runKey, job, status } = JSON.parse(await readBody(req));
      const meta = {
        title:       job?.title       || '',
        company:     job?.company     || '',
        source:      job?.source      || '',
        salary:      job?.salary      || '',
        profileId:   job?.profileId   || '',
        profileName: job?.profileName || '',
      };
      const dirName = runKey || currentRunDir ? path.basename(runKey || currentRunDir) : '';
      const result  = registry.setJobStatus(job?.url, status, meta, dirName);
      if (result.ok) {
        try { generateAppliedPage(); } catch { /* ignore */ }
        try { generateLaterPage(); } catch { /* ignore */ }
        try { generateArchivePage(); } catch { /* ignore */ }
      }
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/tech-round') {
    try {
      const { url } = JSON.parse(await readBody(req));
      const result = registry.incrementTechRound(url);
      if (result.ok) { try { generateAppliedPage(); } catch { /* ignore */ } }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/test-deadline') {
    try {
      const { url, deadline } = JSON.parse(await readBody(req));
      const result = registry.setTestDeadline(url, deadline);
      if (result.ok) { try { generateAppliedPage(); } catch { /* ignore */ } }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/delete-applied') {
    try {
      const { url } = JSON.parse(await readBody(req));
      const result = registry.deleteApplied(url);
      if (result.ok) { try { generateAppliedPage(); } catch { /* ignore */ } }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/add-applied') {
    try {
      const { title, company, source, salary, url, appliedAt } = JSON.parse(await readBody(req));
      if (!title || !String(title).trim()) {
        sendJson(res, 400, { ok: false, error: 'Назва вакансії обовʼязкова' });
        return true;
      }
      // Вакансія, знайдена поза сканером (інший сайт, знайомі, LinkedIn-DM тощо),
      // може не мати реального посилання — тоді генеруємо унікальний псевдо-URL,
      // бо url у реєстрі є первинним ключем (normUrl) для всіх операцій.
      const slug = String(title).toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/gi, '-').slice(0, 40);
      const finalUrl = (url && String(url).trim()) || `manual://${Date.now()}-${slug}`;
      const meta = {
        title:   String(title).trim(),
        company: (company || '').trim(),
        source:  (source  || 'manual').trim(),
        salary:  (salary  || '').trim(),
      };
      const result = registry.setJobStatus(finalUrl, 'applied', meta, 'manual');
      if (result.ok && appliedAt) {
        // setJobStatus завжди ставить appliedAt="зараз" для нового запису —
        // якщо юзер подався раніше й вписав реальну дату заднім числом, донастроюємо.
        const reg = registry.load();
        const u = registry.normUrl(finalUrl);
        if (reg.applied[u]) {
          reg.applied[u].appliedAt = appliedAt;
          if (reg.applied[u].statusHistory?.[0]) reg.applied[u].statusHistory[0].at = appliedAt;
          reg.applied[u].lastActivityAt = appliedAt;
          registry.save(reg);
        }
      }
      if (result.ok) {
        try { generateAppliedPage(); } catch { /* ignore */ }
        try { generateArchivePage(); } catch { /* ignore */ }
      }
      sendJson(res, result.ok ? 200 : 400, { ...result, url: finalUrl });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/archive-applied') {
    try {
      const { url } = JSON.parse(await readBody(req));
      const result = registry.archiveApplied(url);
      if (result.ok) {
        try { generateAppliedPage(); } catch { /* ignore */ }
        try { generateArchivePage(); } catch { /* ignore */ }
      }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/unarchive-applied') {
    try {
      const { url } = JSON.parse(await readBody(req));
      const result = registry.unarchiveApplied(url);
      if (result.ok) {
        try { generateAppliedPage(); } catch { /* ignore */ }
        try { generateArchivePage(); } catch { /* ignore */ }
      }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/delete-archived') {
    try {
      const { url } = JSON.parse(await readBody(req));
      const result = registry.deleteArchived(url);
      if (result.ok) { try { generateArchivePage(); } catch { /* ignore */ } }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'POST' && req.url === '/delete-later') {
    try {
      const { url } = JSON.parse(await readBody(req));
      const result = registry.deleteLater(url);
      if (result.ok) { try { generateLaterPage(); } catch { /* ignore */ } }
      sendJson(res, result.ok ? 200 : 404, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === 'GET' && req.url === '/funnel-stats') {
    sendJson(res, 200, registry.getFunnelStats());
    return true;
  }

  if (req.method === 'POST' && req.url === '/check-rejected') {
    try {
      const { jobs } = JSON.parse(await readBody(req));
      const reg          = registry.load();
      const rejectedList = Object.entries(reg.rejected || {}).map(([url, meta]) => ({ url, ...meta }));
      const matchedIds   = [];
      for (const job of (jobs || [])) {
        const u = registry.normUrl(job.url);
        if (u && reg.rejected[u]) continue; // вже позначено відхиленою саме за цим URL — не новина
        if (rejectedList.some(r => matchesRejected(job, r))) matchedIds.push(job.id);
      }
      sendJson(res, 200, { ok: true, matchedIds, checkedRejectedCount: rejectedList.length });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  return false;
}

function start() {
  const server = http.createServer((req, res) => {
    handleApi(req, res).then(handled => { if (!handled) { res.writeHead(404); res.end(); } });
  });
  server.listen(PORT, '127.0.0.1', () => {});
  server.on('error', () => {});
  return server;
}

module.exports = { start, setRunDir, getRunDir, handleApi, PORT };
