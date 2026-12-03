'use strict';
/**
 * utils/salary.js
 * Парсинг зарплат. Підтримка: PLN/EUR/USD/UAH/GBP/CZK/HUF, місячні та погодинні.
 * Невідома/нерозпізнана валюта НЕ вгадується (раніше мовчки падала на PLN —
 * знайдено на реальних даних: угорський форинт прийнявся за злотий).
 * Курси: завантажуються з frankfurter.dev (+ НБУ для UAH) при старті, fallback
 * на вбудовані.
 */
const https = require('https');

const HOURLY_THRESHOLD = 500;
const HOURS_PER_MONTH  = 160;
const MAX_RATIO        = 8;

// Поточні курси (оновлюються при старті через fetchRates) — "1 USD = X <currency>".
let USD_RATE = { PLN: 3.78, EUR: 0.93, USD: 1.0, UAH: 41.5, GBP: 0.79, CZK: 23.0, HUF: 360 };

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

/**
 * Завантажує актуальні курси — PLN/EUR з frankfurter.dev (ECB), UAH окремо з
 * bank.gov.ua (НБУ не входить у довідник ECB, тому frankfurter її не має —
 * перевірено живим запитом). Викликається один раз при старті.
 *
 * ВАЖЛИВО: домен frankfurter.app зробив постійний редірект (301) на
 * frankfurter.dev — `https.get` редіректи не йде, тому стара адреса мовчки
 * падала в catch і курс PLN/EUR роками тихо лишався на захардкодженому
 * фолбеку (3.78/0.93) замість живого значення. Виявлено й виправлено зараз.
 */
async function fetchRates() {
  const [fx, nbu] = await Promise.allSettled([
    fetchJson('https://api.frankfurter.dev/v1/latest?from=USD&to=PLN,EUR,GBP,CZK,HUF'),
    fetchJson('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&json'),
  ]);
  const next = { ...USD_RATE };
  if (fx.status === 'fulfilled' && fx.value?.rates?.PLN && fx.value?.rates?.EUR) {
    next.PLN = fx.value.rates.PLN;
    next.EUR = fx.value.rates.EUR;
    if (fx.value.rates.GBP) next.GBP = fx.value.rates.GBP;
    if (fx.value.rates.CZK) next.CZK = fx.value.rates.CZK;
    if (fx.value.rates.HUF) next.HUF = fx.value.rates.HUF;
  }
  if (nbu.status === 'fulfilled' && Array.isArray(nbu.value) && nbu.value[0]?.rate) {
    next.UAH = nbu.value[0].rate;
  }
  USD_RATE = next;
  return USD_RATE;
}

function parseSalary(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;

  // Раніше невідома валюта мовчки падала на PLN-фолбек — знайдено живими
  // даними: "850000–1100000 HUF" (угорський форинт, трапляється на
  // nofluffjobs) прийнялось за злоті й дало $248k/міс "зарплату", яка
  // перекосила гістограму в 📊 Статистика. Тепер — якщо жоден патерн не
  // збігся, не вгадуємо: повертаємо лише сирий текст без числових полів.
  let currency = null;
  if (/USD|\$/i.test(text))           currency = 'USD';
  else if (/EUR|€/i.test(text))       currency = 'EUR';
  else if (/PLN|zł|pln/i.test(text))  currency = 'PLN';
  else if (/UAH|₴|грн/i.test(text))   currency = 'UAH';
  else if (/GBP|£/i.test(text))       currency = 'GBP';
  else if (/CZK|kč/i.test(text))      currency = 'CZK';
  else if (/HUF|\bft\b/i.test(text))  currency = 'HUF';
  if (!currency) return { currency: null, raw: text };

  // "12.6k" → "12600"
  let prep = text.replace(/(\d+[.,]?\d*)\s*k\b/gi,
    (_, n) => String(Math.round(parseFloat(n.replace(',', '.')) * 1000))
  );
  // "15 000" → "15000". \s (увесь юнікодний whitespace-клас, а не літеральний
  // клас із двох конкретних пробілів) — знайдено на живих даних work.ua:
  // роздільник тисяч там типографський "вузький нерозривний пробіл" (U+202F),
  // а стара версія його не ловила і мовчки різала "40 000" на "40"+"000",
  // гублячи суму (ECMAScript \s вже включає U+00A0/U+202F/U+2009 та інші).
  prep = prep.replace(/(\d{1,3})\s(\d{3})\b/g, '$1$2');
  prep = prep.replace(/(\d{1,3})\s(\d{3})\b/g, '$1$2');

  const nums = [...prep.matchAll(/\d{2,}/g)]
    .map(m => parseFloat(m[0]))
    .filter(n => !isNaN(n) && n > 0 && n < 2_000_000)
    .sort((a, b) => a - b);

  if (!nums.length) return null;

  let lo = nums[0];
  let hi = nums.length > 1 ? nums[nums.length - 1] : lo;
  if (hi > lo && hi / lo > MAX_RATIO) hi = lo;

  // "low number = погодинна" — евристика, прив'язана до PLN-масштабу (B2B-ставки
  // 50-250 PLN/год проти місячних 3000+): застосовна лише для PLN. Для USD/EUR/UAH
  // низьке число найчастіше означає просто низьку МІСЯЧНУ зарплату (типово для
  // trainee/junior вакансій) — підтверджено живими даними: Djinni-вакансія
  // "$400-700" (місячно, trainee QA) інакше рахувалась як $400-700/ГОДИНУ й
  // роздувалась до $64 000-112 000/міс. Явний маркер погодинності в тексті
  // (/godz, /h, /год...) працює для БУДЬ-якої валюти однаково надійно.
  const hasHourlyMarker = /\/\s*(godz|h|hr|hour|год)\b/i.test(text);
  const isHourly = hasHourlyMarker || (currency === 'PLN' && lo < HOURLY_THRESHOLD);
  let monthlyFrom, monthlyTo, hourlyFrom, hourlyTo;
  if (isHourly) {
    hourlyFrom  = lo;
    hourlyTo    = hi === lo ? null : hi;
    monthlyFrom = Math.round(lo * HOURS_PER_MONTH);
    monthlyTo   = Math.round(hi * HOURS_PER_MONTH);
  } else {
    monthlyFrom = lo;
    monthlyTo   = hi;
    hourlyFrom  = null;
    hourlyTo    = null;
  }

  const rate   = USD_RATE[currency] || 3.78;
  const usdMin = Math.round(monthlyFrom / rate);
  const usdMax = Math.round(monthlyTo   / rate);

  // Повна розкладка по валютах (для підказки з деталями зарплати) — через USD
  // як опорну валюту, щоб не тримати окремий курс для кожної пари валют.
  const toAll = (amountInSourceCur) => {
    const usd = amountInSourceCur / rate;
    return {
      PLN: Math.round(usd * USD_RATE.PLN),
      EUR: Math.round(usd * USD_RATE.EUR),
      USD: Math.round(usd),
      UAH: Math.round(usd * USD_RATE.UAH),
    };
  };
  const multi = { min: toAll(monthlyFrom), max: toAll(monthlyTo) };

  return {
    currency, isHourly, hourlyFrom, hourlyTo, monthlyFrom, monthlyTo, usdMin, usdMax, multi, raw: text,
  };
}

// Оцінка B2B-доходу "на руки" для ПОЛЬСЬКОГО самозайнятого (ryczałt): ZUS —
// фіксований щомісячний внесок (не залежить від доходу), ryczałt — % від
// ВИРУЧКИ (не прибутку). Дефолти — реальні цифри користувача (8.5% — типова
// ставка ryczałt для IT-тестування; ZUS ззовні як окрема стала, бо залежить
// від стажу підприємця й може відрізнятись з роками). Лише оцінка — завжди
// підписується як така в UI, бо реальний режим оподаткування кожен обирає сам.
const PL_B2B_DEFAULTS = { zusMonthlyPln: 1300, ryczaltPct: 8.5 };
function estimateB2BNetPln(grossMonthlyPln, opts = {}) {
  const zus = opts.zusMonthlyPln ?? PL_B2B_DEFAULTS.zusMonthlyPln;
  const ryczaltPct = opts.ryczaltPct ?? PL_B2B_DEFAULTS.ryczaltPct;
  const ryczalt = Math.round(grossMonthlyPln * (ryczaltPct / 100));
  const net = Math.round(grossMonthlyPln - zus - ryczalt);
  return { gross: Math.round(grossMonthlyPln), zus, ryczalt, ryczaltPct, net };
}

function formatSalary(parsed) {
  if (!parsed) return '';
  const { currency, isHourly, hourlyFrom, hourlyTo, monthlyFrom, monthlyTo, raw } = parsed;
  if (!monthlyFrom && !hourlyFrom) return raw || '';
  const cur = currency || 'PLN';
  const fmt = n => (n || 0).toLocaleString('uk-UA');

  if (isHourly) {
    const rateStr = hourlyTo && hourlyTo !== hourlyFrom
      ? `${hourlyFrom}–${hourlyTo} ${cur}/год`
      : `${hourlyFrom} ${cur}/год`;
    const mFrom = fmt(monthlyFrom);
    const mTo   = monthlyTo && monthlyTo !== monthlyFrom ? fmt(monthlyTo) : null;
    const mStr  = mTo ? `${mFrom}–${mTo}` : mFrom;
    return `${rateStr} (≈${mStr} ${cur}/міс)`;
  } else {
    if (!monthlyFrom) return raw || '';
    return (monthlyTo && monthlyTo !== monthlyFrom)
      ? `${fmt(monthlyFrom)}–${fmt(monthlyTo)} ${cur}`
      : `${fmt(monthlyFrom)} ${cur}`;
  }
}

module.exports = {
  parseSalary, formatSalary, fetchRates, getUsdRate: () => ({ ...USD_RATE }),
  estimateB2BNetPln, PL_B2B_DEFAULTS,
};
