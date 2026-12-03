'use strict';
/**
 * profiles/index.js
 * Реєстр усіх профілів пошуку — тепер завантажується з profiles/data/*.json,
 * а не з окремих .js-модулів. Це дозволяє веб-інтерфейсу читати й записувати
 * профілі напряму (додавати/редагувати/видаляти), без ризикованого редагування коду.
 *
 * ВАЖЛИВО: getAll() читає файли з диска щоразу (не кешує в module-scope), тому
 * зміни, зроблені через API (web/app.js), одразу видно наступному скану в тому
 * самому процесі — без перезапуску сервера.
 */
const fs   = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'profile';
}

function filePath(id) {
  return path.join(DATA_DIR, `${id}.json`);
}

function getAll() {
  ensureDir();
  return fs.readdirSync(DATA_DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')); }
      catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'uk'));
}

function getById(id) {
  return getAll().find(p => p.id === id) || null;
}

const DEFAULT_PROFILE_FIELDS = {
  color: '#64748b',
  description: '',
  keywords: [],
  sourceOverrides: {},
  titleMustMatch: [],
  salaryExpectation: { minUsd: 1500, goodUsd: 3000, dreamUsd: 5000 },
  titlePreferred: [],
  preferred: [],
  skillsHave: [],
  skillsMissing: [],
  wrongRoles: [],
  automationThreshold: 99,
  automationTools: [],
  defaultMinusFilters: [],
};

/** Створює новий профіль. Повертає створений об'єкт або кидає помилку. */
function create(data) {
  ensureDir();
  const name = (data.name || '').trim();
  if (!name) throw new Error('Назва профілю обов’язкова');
  let id = slugify(data.id || name.replace(/^[^\p{L}\p{N}]+/u, ''));
  let suffix = 2;
  while (fs.existsSync(filePath(id))) { id = `${slugify(data.id || name)}-${suffix++}`; }

  const maxOrder = getAll().reduce((m, p) => Math.max(m, p.order ?? 0), 0);
  const profile = { ...DEFAULT_PROFILE_FIELDS, ...sanitize(data), id, name, order: maxOrder + 1 };
  fs.writeFileSync(filePath(id), JSON.stringify(profile, null, 2), 'utf8');
  return profile;
}

/** Оновлює наявний профіль (часткове злиття полів). */
function update(id, data) {
  const existing = getById(id);
  if (!existing) throw new Error('Профіль не знайдено');
  const merged = { ...existing, ...sanitize(data), id: existing.id };
  fs.writeFileSync(filePath(id), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

function remove(id) {
  const all = getAll();
  if (all.length <= 1) throw new Error('Не можна видалити останній профіль');
  const f = filePath(id);
  if (!fs.existsSync(f)) throw new Error('Профіль не знайдено');
  fs.unlinkSync(f);
  return true;
}

// Прибираємо непередбачені поля/типи, щоб у JSON не потрапило нічого зайвого чи небезпечного
function sanitize(data) {
  const out = {};
  if (typeof data.name === 'string') out.name = data.name.trim();
  if (typeof data.description === 'string') out.description = data.description;
  if (typeof data.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(data.color)) out.color = data.color;
  const arrFields = ['keywords', 'titleMustMatch', 'titlePreferred', 'preferred', 'skillsHave', 'skillsMissing', 'wrongRoles', 'automationTools', 'defaultMinusFilters'];
  for (const f of arrFields) {
    if (Array.isArray(data[f])) out[f] = data[f].map(x => String(x).trim()).filter(Boolean);
  }
  if (data.salaryExpectation && typeof data.salaryExpectation === 'object') {
    const s = data.salaryExpectation;
    out.salaryExpectation = {
      minUsd:   Number(s.minUsd)   || 0,
      goodUsd:  Number(s.goodUsd)  || 0,
      dreamUsd: Number(s.dreamUsd) || 0,
    };
  }
  if (data.automationThreshold !== undefined) {
    const n = Number(data.automationThreshold);
    out.automationThreshold = Number.isFinite(n) ? n : 99;
  }
  // sourceOverrides — технічна структура, поки редагується тільки вручну в JSON-файлі
  if (data.sourceOverrides && typeof data.sourceOverrides === 'object') out.sourceOverrides = data.sourceOverrides;
  return out;
}

module.exports = { getAll, getById, create, update, remove, DEFAULT_PROFILE_FIELDS };
