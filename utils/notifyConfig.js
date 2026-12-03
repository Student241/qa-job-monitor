'use strict';
/**
 * utils/notifyConfig.js
 * Налаштування планувальника й сповіщень (Telegram/Email) — login/notify.json.
 * Той самий патерн, що utils/credentials.js: самостворюваний шаблон,
 * login/ уже в .gitignore (login/.gitignore містить "*").
 */
const fs   = require('fs');
const path = require('path');

const LOGIN_DIR    = path.join(__dirname, '..', 'login');
const NOTIFY_FILE  = path.join(LOGIN_DIR, 'notify.json');

const DEFAULT_ANSWERS = {
  profiles: ['manual-qa-senior'],
  sources: ['djinni', 'dou', 'workua', 'robotaua', 'justjoin', 'pracuj', 'nofluffjobs', 'solidjobs', 'rocketjobs', 'ministryoftesting'],
  usePrevious: true,
  depth: 2,
  runMode: 'sequential',
  viewMode: 'all_with_match',
  minusFilters: ['automation', 'junior'],
  maxAge: 0,
  headless: true,
  openHtml: false,
};

const TEMPLATE = {
  schedule: {
    enabled: false,
    time: '09:00',
    _comment: 'Час у форматі HH:MM (24-годинний, локальний час машини, на якій працює сервер). Скан запускається раз на день, якщо сервер (node server.js) працює в цей момент.',
    answers: DEFAULT_ANSWERS,
  },
  telegram: {
    enabled: false,
    botToken: '',
    chatId: '',
    _comment: 'Створи бота через @BotFather в Telegram (безкоштовно, ~2 хв) → встав токен у botToken. Потім напиши боту будь-що і натисни "Визначити chat ID" в налаштуваннях застосунку — не треба шукати вручну.',
  },
  email: {
    enabled: false,
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    toAddress: '',
    _comment: 'Для Gmail: увімкни 2FA на акаунті, створи App Password на myaccount.google.com/apppasswords — встав його в smtpPass (НЕ звичайний пароль від акаунту, той не спрацює).',
  },
};

function ensureTemplate() {
  if (!fs.existsSync(LOGIN_DIR)) fs.mkdirSync(LOGIN_DIR, { recursive: true });
  const gitignore = path.join(LOGIN_DIR, '.gitignore');
  if (!fs.existsSync(gitignore)) fs.writeFileSync(gitignore, '*\n!.gitignore\n', 'utf8');
  if (!fs.existsSync(NOTIFY_FILE)) {
    fs.writeFileSync(NOTIFY_FILE, JSON.stringify(TEMPLATE, null, 2), 'utf8');
  }
}

function load() {
  ensureTemplate();
  try {
    const raw = JSON.parse(fs.readFileSync(NOTIFY_FILE, 'utf8'));
    // Злиття з дефолтами — щоб додавання нових полів у майбутньому не ламало старі файли
    return {
      schedule: { ...TEMPLATE.schedule, ...raw.schedule, answers: { ...DEFAULT_ANSWERS, ...(raw.schedule?.answers || {}) } },
      telegram: { ...TEMPLATE.telegram, ...raw.telegram },
      email:    { ...TEMPLATE.email,    ...raw.email },
    };
  } catch {
    return JSON.parse(JSON.stringify(TEMPLATE));
  }
}

function save(config) {
  ensureTemplate();
  const current = load();
  const merged = {
    schedule: { ...current.schedule, ...config.schedule, answers: { ...current.schedule.answers, ...(config.schedule?.answers || {}) } },
    telegram: { ...current.telegram, ...config.telegram },
    email:    { ...current.email,    ...config.email },
  };
  fs.writeFileSync(NOTIFY_FILE, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

// Безпечна версія для віддачі в браузер — токен/пароль маскуються, але фронтенд
// має знати, чи значення вже задане (щоб показати "●●●●●●●● (задано)" замість пустого поля).
function loadSafe() {
  const c = load();
  const mask = (v) => (v ? '●●●●●●●●' : '');
  return {
    schedule: c.schedule,
    telegram: { enabled: c.telegram.enabled, botToken: mask(c.telegram.botToken), chatId: c.telegram.chatId, hasToken: !!c.telegram.botToken },
    email: {
      enabled: c.email.enabled, smtpHost: c.email.smtpHost, smtpPort: c.email.smtpPort,
      smtpUser: c.email.smtpUser, smtpPass: mask(c.email.smtpPass), toAddress: c.email.toAddress,
      hasPass: !!c.email.smtpPass,
    },
  };
}

module.exports = { load, save, loadSafe, NOTIFY_FILE };
