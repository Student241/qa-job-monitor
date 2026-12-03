'use strict';
/**
 * web/app.js — локальний "SaaS"-сервер QA Job Monitor.
 * Один постійний процес: віддає SPA (web/public/index.html), приймає команди
 * запуску/скасування скану, стрімить прогрес через SSE і обслуговує ті самі
 * роути автозбереження (save-state / update-applied / mark-job), що й CLI-режим —
 * через спільний utils/stateServer.handleApi(), щоб не дублювати логіку реєстру.
 *
 * Запуск: node web/app.js  (або npm run web / npm run server)
 */
const http      = require('http');
const fs        = require('fs');
const path      = require('path');
const { fork }  = require('child_process');

const stateServer          = require('../utils/stateServer');
const registry              = require('../utils/registry');
const generateAppliedPage   = require('../utils/appliedPage');
const profilesStore          = require('../profiles');
const { loadCredentials }    = require('../utils/credentials');
const notifyConfig           = require('../utils/notifyConfig');
const { notifyAll, sendTelegram, sendEmail, detectTelegramChatId } = require('../utils/notifications');
const { buildScanNotification } = require('../utils/notifyMessage');
const {
  sourcesMeta, MINUS_OPTIONS, VIEW_MODES, DEPTH_OPTIONS, RUN_MODE_OPTIONS, MAX_AGE_OPTIONS,
} = require('../core/constants');

const PORT       = stateServer.PORT || 3737;
const ROOT_DIR   = path.join(__dirname, '..');
const OUTPUT_DIR = path.join(ROOT_DIR, 'output');
const PUBLIC_DIR = path.join(__dirname, 'public');
const WORKER     = path.join(ROOT_DIR, 'core', 'scanWorker.js');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.svg':  'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

// ── Стан поточного скану (один активний скан за раз) ──────────────────────────
const scanState = {
  status:      'idle', // idle | running | done | error | cancelled
  child:       null,
  events:      [],
  answers:     null,
  triggeredBy: 'manual', // 'manual' | 'scheduled' — визначає, чи слати сповіщення по завершенню
  startedAt:   null,
  finishedAt:  null,
  result:      null,
  clients:     new Set(), // відкриті SSE-з'єднання (res)
};

function broadcast(evt) {
  const line = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of scanState.clients) {
    try { res.write(line); } catch { /* клієнт міг вже відключитись */ }
  }
}

function pushEvent(evt) {
  scanState.events.push(evt);
  if (scanState.events.length > 3000) scanState.events.shift();
  broadcast(evt);
}

// Сповіщення шлються лише для запланованих (не ручних) сканів — якщо користувач
// сам сидить і дивиться на прогрес у браузері, push-сповіщення зайве.
async function notifyScheduledDone(result) {
  try {
    const { subject, text, html } = buildScanNotification(result);
    const res = await notifyAll({ subject, text, html });
    if (Object.keys(res).length) {
      require('../utils/logger').info('scheduler', 'Notifications sent', res);
    }
  } catch (err) {
    require('../utils/logger').error('scheduler', 'Notify failed', { error: err.message });
  }
}

function startScan(answers, triggeredBy = 'manual') {
  if (scanState.status === 'running') return { ok: false, error: 'Скан вже виконується' };
  if (!answers?.profiles?.length) return { ok: false, error: 'Оберіть хоча б один профіль' };
  if (!answers?.sources?.length)  return { ok: false, error: 'Оберіть хоча б одне джерело' };

  scanState.status      = 'running';
  scanState.events      = [];
  scanState.answers     = answers;
  scanState.triggeredBy = triggeredBy;
  scanState.startedAt   = Date.now();
  scanState.finishedAt  = null;
  scanState.result      = null;

  const child = fork(WORKER, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  scanState.child = child;

  child.on('message', (evt) => {
    if (evt.type === 'run-dir') {
      try { stateServer.setRunDir(evt.dir); } catch { /* ignore */ }
    }
    if (evt.type === 'done') {
      scanState.status     = 'done';
      scanState.finishedAt = Date.now();
      scanState.result     = evt.result;
      if (scanState.triggeredBy === 'scheduled') notifyScheduledDone(evt.result);
    }
    if (evt.type === 'error') {
      scanState.status     = 'error';
      scanState.finishedAt = Date.now();
    }
    pushEvent(evt);
  });

  child.on('exit', (code) => {
    scanState.child = null;
    if (scanState.status === 'running') {
      scanState.status     = code === 0 ? 'done' : 'error';
      scanState.finishedAt = Date.now();
      pushEvent({ type: code === 0 ? 'done' : 'error', message: code === 0 ? undefined : `Процес завершився з кодом ${code}` });
    }
  });

  child.send({ type: 'start', answers });
  return { ok: true };
}

function cancelScan() {
  if (!scanState.child) return { ok: false, error: 'Немає активного скану' };
  // М'яке скасування: шлемо сигнал у дочірній процес, який закриє браузер
  // (перериває активні запити) і продовжить пайплайн зі знайденим — а не
  // просто вбиває процес і губить усе. Статус лишається 'running', поки
  // не прийде звичайна подія 'done' (з result.cancelled=true).
  scanState.child.send({ type: 'cancel' });
  pushEvent({ type: 'cancel-requested' });
  return { ok: true };
}

// ── Планувальник — раз на день у заданий час, поки цей сервер запущено ───────
let schedulerTimer = null;

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function checkSchedule() {
  const cfg = notifyConfig.load();
  if (!cfg.schedule.enabled) return;
  if (scanState.status === 'running') return; // не накладаємо два скани один на одного

  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (nowHHMM !== cfg.schedule.time) return;
  if (cfg.schedule.lastRunDate === todayStr()) return; // вже запускали сьогодні

  notifyConfig.save({ schedule: { ...cfg.schedule, lastRunDate: todayStr() } });
  const result = startScan(cfg.schedule.answers, 'scheduled');
  require('../utils/logger').info('scheduler', 'Triggered scheduled scan', result);
}

function initScheduler() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = setInterval(checkSchedule, 30000);
}

// ── Список ранів (для стартового екрану) ──────────────────────────────────────
function listRuns() {
  if (!fs.existsSync(OUTPUT_DIR)) return [];
  return fs.readdirSync(OUTPUT_DIR)
    .filter(n => n.startsWith('run_'))
    .filter(n => { try { return fs.statSync(path.join(OUTPUT_DIR, n)).isDirectory(); } catch { return false; } })
    .map(name => {
      const dir = path.join(OUTPUT_DIR, name);
      let meta = null;
      try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { /* немає meta.json — старий ран */ }
      let jobCount = meta?.jobCount;
      if (jobCount == null) {
        try { jobCount = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8')).length; } catch { jobCount = null; }
      }
      const mtime = fs.statSync(dir).mtimeMs;
      return {
        name, mtime,
        finishedAt: meta?.finishedAt || new Date(mtime).toISOString(),
        profiles:   meta?.profiles   || [],
        sources:    meta?.sources    || [],
        viewMode:   meta?.viewMode   || null,
        jobCount:   jobCount ?? 0,
        errors:     meta?.errors     || [],
        hasHtml:    fs.existsSync(path.join(dir, 'jobs.html')),
        hasXlsx:    fs.existsSync(path.join(dir, 'jobs.xlsx')),
      };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

function deleteRun(name) {
  if (!/^run_[\w.-]+$/.test(name)) return { ok: false, error: 'Некоректна назва рана' };
  const dir = path.join(OUTPUT_DIR, name);
  if (path.dirname(dir) !== OUTPUT_DIR || !fs.existsSync(dir)) return { ok: false, error: 'Ран не знайдено' };
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    return { ok: false, error: 'Не вдалося видалити файли: ' + err.message };
  }
  return { ok: true };
}

// ── HTTP helpers ────────────────────────────────────────────────────────────
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}
function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    // no-cache (не no-store) — завжди перевіряти свіжість на сервері; локальний
    // сервер на диску, тому зайвого навантаження це не створює, зате рятує від
    // застряглого в кеші браузера старого JS/HTML SPA після кожної правки.
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p   = url.pathname;

  // Спільні роути автозбереження — ті самі, що використовує CLI-режим.
  if (await stateServer.handleApi(req, res)) return;

  if (req.method === 'GET' && p === '/api/config') {
    const creds = loadCredentials();
    sendJson(res, 200, {
      profiles: profilesStore.getAll().map(pr => ({ id: pr.id, name: pr.name, description: pr.description, color: pr.color })),
      sources: sourcesMeta(),
      minusOptions: MINUS_OPTIONS,
      viewModes: VIEW_MODES,
      depthOptions: DEPTH_OPTIONS,
      runModeOptions: RUN_MODE_OPTIONS,
      maxAgeOptions: MAX_AGE_OPTIONS,
      // НІКОЛИ не віддавати сирі логін/пароль у браузер — лише факт наявності.
      credentials: { djinni: !!creds.djinni, linkedin: !!creds.linkedin },
    });
    return;
  }

  // ── Керування профілями (повні дані — для перегляду/редагування) ───────────
  if (req.method === 'GET' && p === '/api/profiles/full') {
    sendJson(res, 200, { profiles: profilesStore.getAll() });
    return;
  }

  if (req.method === 'POST' && p === '/api/profiles') {
    try {
      const data = JSON.parse((await readBody(req)) || '{}');
      const profile = profilesStore.create(data);
      sendJson(res, 200, { ok: true, profile });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'PUT' && p.startsWith('/api/profiles/')) {
    const id = decodeURIComponent(p.slice('/api/profiles/'.length));
    try {
      const data = JSON.parse((await readBody(req)) || '{}');
      const profile = profilesStore.update(id, data);
      sendJson(res, 200, { ok: true, profile });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'DELETE' && p.startsWith('/api/profiles/')) {
    const id = decodeURIComponent(p.slice('/api/profiles/'.length));
    try {
      profilesStore.remove(id);
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // ── Налаштування: планувальник + сповіщення (Telegram/Email) ──────────────
  if (req.method === 'GET' && p === '/api/settings') {
    sendJson(res, 200, notifyConfig.loadSafe());
    return;
  }

  if (req.method === 'PUT' && p === '/api/settings') {
    try {
      const body = JSON.parse((await readBody(req)) || '{}');
      const current = notifyConfig.load();
      const MASK = '●●●●●●●●';

      const merged = {
        schedule: body.schedule
          ? { ...current.schedule, ...body.schedule, answers: { ...current.schedule.answers, ...(body.schedule.answers || {}) } }
          : current.schedule,
        telegram: body.telegram
          ? { ...current.telegram, ...body.telegram, botToken: body.telegram.botToken === MASK ? current.telegram.botToken : (body.telegram.botToken ?? current.telegram.botToken) }
          : current.telegram,
        email: body.email
          ? { ...current.email, ...body.email, smtpPass: body.email.smtpPass === MASK ? current.email.smtpPass : (body.email.smtpPass ?? current.email.smtpPass) }
          : current.email,
      };
      notifyConfig.save(merged);
      sendJson(res, 200, { ok: true, settings: notifyConfig.loadSafe() });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && p === '/api/settings/telegram/detect-chat-id') {
    try {
      const body = JSON.parse((await readBody(req)) || '{}');
      const cfg = notifyConfig.load();
      const token = (body.botToken && body.botToken !== '●●●●●●●●') ? body.botToken : cfg.telegram.botToken;
      if (!token) { sendJson(res, 400, { ok: false, error: 'Спершу вкажи botToken' }); return; }
      const result = await detectTelegramChatId(token);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // Тест бере значення прямо з тіла запиту (те, що зараз у формі — навіть
  // якщо ще не збережено), з підстановкою реального збереженого секрету
  // замість маски '●●●●●●●●'.
  if (req.method === 'POST' && p === '/api/settings/test/telegram') {
    try {
      const body  = JSON.parse((await readBody(req)) || '{}');
      const saved = notifyConfig.load().telegram;
      const cfg = {
        botToken: (body.botToken && body.botToken !== '●●●●●●●●') ? body.botToken : saved.botToken,
        chatId:   body.chatId || saved.chatId,
      };
      const result = await sendTelegram('✅ Тестове повідомлення від QA Job Monitor. Якщо бачиш це — Telegram налаштовано правильно!', cfg);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && p === '/api/settings/test/email') {
    try {
      const body  = JSON.parse((await readBody(req)) || '{}');
      const saved = notifyConfig.load().email;
      const cfg = {
        smtpHost:  body.smtpHost || saved.smtpHost,
        smtpPort:  body.smtpPort || saved.smtpPort,
        smtpUser:  body.smtpUser || saved.smtpUser,
        smtpPass:  (body.smtpPass && body.smtpPass !== '●●●●●●●●') ? body.smtpPass : saved.smtpPass,
        toAddress: body.toAddress || saved.toAddress,
      };
      const result = await sendEmail('✅ Тест — QA Job Monitor', '<p>Якщо бачиш цей лист — email-сповіщення налаштовано правильно!</p>', cfg);
      sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && p === '/api/runs') {
    sendJson(res, 200, { runs: listRuns() });
    return;
  }

  if (req.method === 'DELETE' && p.startsWith('/api/runs/')) {
    const name = decodeURIComponent(p.slice('/api/runs/'.length));
    sendJson(res, 200, deleteRun(name));
    return;
  }

  if (req.method === 'GET' && p === '/api/registry/stats') {
    sendJson(res, 200, registry.getStats());
    return;
  }

  if (req.method === 'GET' && p === '/api/scan/status') {
    sendJson(res, 200, {
      status: scanState.status, answers: scanState.answers,
      startedAt: scanState.startedAt, finishedAt: scanState.finishedAt,
      result: scanState.result,
    });
    return;
  }

  if (req.method === 'POST' && p === '/api/scan/start') {
    try {
      const answers = JSON.parse((await readBody(req)) || '{}');
      sendJson(res, 200, startScan(answers));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && p === '/api/scan/cancel') {
    sendJson(res, 200, cancelScan());
    return;
  }

  if (req.method === 'GET' && p === '/api/scan/stream') {
    res.writeHead(200, {
      'Content-Type':  'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection:      'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ type: 'status', status: scanState.status })}\n\n`);
    for (const evt of scanState.events) res.write(`data: ${JSON.stringify(evt)}\n\n`);

    scanState.clients.add(res);
    const heartbeat = setInterval(() => { try { res.write(':\n\n'); } catch { /* ignore */ } }, 25000);
    req.on('close', () => { clearInterval(heartbeat); scanState.clients.delete(res); });
    return;
  }

  // Статичні файли конкретного рану: jobs.html / jobs.xlsx / jobs.json
  if (req.method === 'GET' && p.startsWith('/runs-static/')) {
    const rel  = decodeURIComponent(p.slice('/runs-static/'.length));
    const full = path.join(OUTPUT_DIR, rel);
    if (!full.startsWith(OUTPUT_DIR + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404); res.end('Not found'); return;
    }
    serveFile(res, full);
    return;
  }

  if (req.method === 'GET' && p === '/applied.html') {
    const f = path.join(OUTPUT_DIR, 'applied.html');
    if (fs.existsSync(f)) serveFile(res, f);
    else { res.writeHead(404); res.end('Ще немає жодної заявки — спочатку познач вакансію ✅/❌ у jobs.html'); }
    return;
  }

  if (req.method === 'GET' && p === '/later.html') {
    const f = path.join(OUTPUT_DIR, 'later.html');
    if (fs.existsSync(f)) serveFile(res, f);
    else { res.writeHead(404); res.end('Ще немає позначених вакансій — спочатку натисни ⭐ у jobs.html'); }
    return;
  }

  if (req.method === 'GET' && p === '/archive.html') {
    const f = path.join(OUTPUT_DIR, 'archive.html');
    if (fs.existsSync(f)) serveFile(res, f);
    else { res.writeHead(404); res.end('Архів ще порожній — спочатку архівуй заявку на сторінці "Подані"'); }
    return;
  }

  // SPA — єдиний index.html
  if (req.method === 'GET') {
    const rel  = p === '/' ? 'index.html' : p.slice(1);
    const full = path.join(PUBLIC_DIR, rel);
    if (full.startsWith(PUBLIC_DIR) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      serveFile(res, full);
      return;
    }
  }

  res.writeHead(404); res.end('Not found');
}

function start() {
  try { generateAppliedPage(); } catch { /* ignore */ }
  initScheduler();
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch(err => {
      try { sendJson(res, 500, { ok: false, error: err.message }); } catch { /* headers already sent */ }
    });
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n❌ Порт ${PORT} вже зайнятий — інший процес (можливо, попередній node server.js) уже слухає його.`);
      console.error('   Заверши той процес або перезапусти цей термінал і спробуй знову.\n');
      process.exit(1);
    }
    throw err;
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log('\n╔══════════════════════════════════════════════════════════╗');
    console.log('║   🔍 QA Job Monitor — веб-інтерфейс запущено              ║');
    console.log('╚══════════════════════════════════════════════════════════╝');
    console.log(`\n   Відкрий у браузері: http://localhost:${PORT}\n`);
    console.log('   Залиш це вікно відкритим — тут виконуються скани і зберігаються статуси.');
    console.log('   Зупинити: Ctrl+C\n');
  });
  return server;
}

if (require.main === module) start();

module.exports = { start };
