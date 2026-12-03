'use strict';
/**
 * utils/toolbarExtras.js
 * Дві можливості панелі фільтрів на сторінці результатів (jobs.html):
 *
 *  1. 📌 «Закріпити панель» — чекбокс на самій панелі (картці). Вимкнений = панель
 *     скролиться разом зі сторінкою. Вибір пам'ятається в localStorage.
 *  2. 💰 Діапазон зарплати у будь-якій із валют (PLN/USD/EUR):
 *       • «≈ Орієнтир»: одне число, напр. 12 000 PLN. Діапазон навколо нього
 *         будується множниками: нижня межа = орієнтир × s, верхня = орієнтир ÷ s.
 *         За замовчуванням s = 0.75 → 12 000 дає 9 000 – 16 000 (захоплює вакансії
 *         з вилками, що перетинаються з цим вікном);
 *       • «Від–до»: власні межі.
 *     Вакансії без вказаної зарплати ховаються, якщо не ввімкнено «+ без зарплати».
 *
 * Чому окремий модуль, а не правка шаблону: ті самі зміни застосовуються і до нових
 * сторінок (output.js викликає injectExtras перед записом файлу), і до вже
 * згенерованих ранів (scripts/inject-extras.js). Вставка ідемпотентна (маркер).
 */

const { PL_B2B_DEFAULTS } = require('./salary');

// Версія в маркері: при зміні розмітки/скрипта старі сторінки перегенеровуються з бекапу
// (scripts/inject-extras.js), а не лишаються зі старою версією.
const MARKER_PREFIX = '<!-- qjm-extras';
const MARKER = '<!-- qjm-extras v2 -->';

const CSS = `
.toolbar.unpinned{position:static}
.sal-range{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;padding:2px 8px;
  background:var(--bg2);border:1px solid var(--border);border-radius:var(--radius-md)}
.sal-range .sal-ico{font-size:13px}
.tb-num{padding:6px 8px;background:var(--bg3,var(--bg2));border:1px solid var(--border);border-radius:var(--radius-md);
  color:var(--text);font-family:var(--font-mono);font-size:12px;width:88px;outline:none}
.tb-num:focus{border-color:var(--accent)}
.sal-range .tb-select{background:var(--bg3,var(--bg2))}
.sal-range-info{font-family:var(--font-mono);font-size:11px;color:var(--text2);white-space:nowrap}
`;

/** Розмітка керування діапазоном зарплати (у рядок із фільтрами). */
const SALARY_HTML = `
  <div class="sal-range" id="salRange">
    <span class="sal-ico" title="Діапазон зарплати у валюті на вибір">💰</span>
    <select class="tb-select" id="salMode" title="Режим діапазону зарплати">
      <option value="off">Діапазон: вимк.</option>
      <option value="around">≈ Орієнтир</option>
      <option value="between">Від–до</option>
    </select>
    <span id="salAroundBox" style="display:none"><input type="number" class="tb-num" id="salAround" min="0" step="500" placeholder="напр. 12000" aria-label="Орієнтир зарплати"></span>
    <span id="salBetweenBox" style="display:none"><input type="number" class="tb-num" id="salMin" min="0" step="500" placeholder="від" aria-label="Зарплата від"> – <input type="number" class="tb-num" id="salMax" min="0" step="500" placeholder="до" aria-label="Зарплата до"></span>
    <select class="tb-select" id="salCur" title="Валюта" aria-label="Валюта діапазону"><option value="PLN">PLN</option><option value="USD">USD</option><option value="EUR">EUR</option></select>
    <select class="tb-select" id="salBasis" style="display:none" title="Брутто — сума у вакансії. Нетто — те, що лишається на руки після ZUS і податку (оцінка для польського B2B на ryczałt)" aria-label="Брутто чи нетто">
      <option value="gross">брутто (як у вакансії)</option>
      <option value="net">нетто (на руки)</option>
    </select>
    <select class="tb-select" id="salSpread" style="display:none" title="Наскільки широко захоплювати навколо орієнтира" aria-label="Ширина діапазону">
      <option value="0.85">вузько −15% / +18%</option>
      <option value="0.75" selected>стандарт −25% / +33%</option>
      <option value="0.6">широко −40% / +67%</option>
    </select>
    <span id="salNetBox" style="display:none" title="Параметри оцінки нетто для польського B2B: ZUS — фіксований щомісячний внесок, ryczałt — % від виручки">
      <span class="sal-range-info">ZUS</span> <input type="number" class="tb-num" id="salZus" min="0" step="50" style="width:72px" aria-label="ZUS на місяць, PLN">
      <span class="sal-range-info">ryczałt</span> <input type="number" class="tb-num" id="salTax" min="0" max="40" step="0.5" style="width:56px" aria-label="Ryczałt, відсотків"> %
    </span>
    <label class="tb-label" id="salNoDataLbl" style="display:none"><input type="checkbox" id="salNoData"> + без зарплати</label>
    <span class="sal-range-info" id="salRangeInfo"></span>
  </div>`;

const PIN_HTML = `
   <label class="tb-label" title="Вимкніть, щоб панель фільтрів не їхала за вами при прокрутці"><input type="checkbox" id="pinToolbar" checked> 📌 Закріпити панель</label>`;

/**
 * Клієнтський скрипт. Курси беремо з серверу в момент генерації (FX: «1 USD = X валюти»),
 * щоб конвертація збігалась зі стовпцем «USD mid» на сторінці.
 */
function script(fx, b2b) {
  return `
(function(){
  var FX = ${JSON.stringify(fx)};
  // Типові параметри оцінки нетто (польський B2B, ryczałt) — ті самі, що в tooltip зарплати
  var B2B = ${JSON.stringify(b2b)};
  var KEY_PIN = 'qjm.pinToolbar', KEY_SAL = 'qjm.salRange';
  var $ = function(id){ return document.getElementById(id); };
  var toolbar = document.querySelector('.toolbar');
  var fmt = function(n){ return Math.round(n).toLocaleString('uk-UA'); };
  function load(k){ try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch(e) { return null; } }
  function save(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e) {} }

  // ── 📌 Закріплення панелі ──
  var pin = $('pinToolbar');
  function applyPin(){ if (toolbar) toolbar.classList.toggle('unpinned', !pin.checked); }
  if (pin) {
    var savedPin = load(KEY_PIN);
    if (savedPin !== null) pin.checked = !!savedPin;
    applyPin();
    pin.addEventListener('change', function(){ applyPin(); save(KEY_PIN, pin.checked); });
  }

  // ── 💰 Діапазон зарплати ──
  var mode = $('salMode');
  if (!mode) return;
  var els = { mode: mode, around: $('salAround'), min: $('salMin'), max: $('salMax'),
              cur: $('salCur'), basis: $('salBasis'), spread: $('salSpread'), noData: $('salNoData'),
              zus: $('salZus'), tax: $('salTax') };
  els.zus.value = B2B.zusMonthlyPln; els.tax.value = B2B.ryczaltPct;

  /**
   * Нетто → брутто (оцінка польського B2B на ryczałt, та сама формула, що в tooltip зарплати):
   *   нетто = брутто − ZUS − брутто × ryczałt%   ⇒   брутто = (нетто + ZUS) / (1 − ryczałt%).
   * ZUS задається в PLN, тому рахуємо через злоті: сума у вибраній валюті → PLN → брутто PLN → назад.
   */
  function netToGross(amountCur, rate){
    var zus = parseFloat(els.zus.value) || 0;
    var tax = Math.min(40, Math.max(0, parseFloat(els.tax.value) || 0)) / 100;
    var netPln = amountCur / rate * FX.PLN;
    var grossPln = (netPln + zus) / (1 - tax);
    return grossPln / FX.PLN * rate;       // знову у вибраній валюті
  }

  /** Поточне вікно в USD/міс (+ у вибраній валюті, вже брутто) або null, якщо діапазон вимкнений/не заданий. */
  function windowUsd(){
    var m = els.mode.value, rate = FX[els.cur.value] || 1, lo = 0, hi = 0;
    var net = els.basis.value === 'net', target = 0, netLo = 0, netHi = 0;
    if (m === 'around') {
      var t = parseFloat(els.around.value);
      if (!(t > 0)) return null;
      target = net ? netToGross(t, rate) : t;           // орієнтир завжди рахуємо як брутто
      var s = parseFloat(els.spread.value) || 0.75;
      lo = target * s; hi = target / s;
    } else if (m === 'between') {
      lo = parseFloat(els.min.value) || 0;
      hi = parseFloat(els.max.value) || 0;
      if (!lo && !hi) return null;
      netLo = lo; netHi = hi;
      if (net) { lo = lo ? netToGross(lo, rate) : 0; hi = hi ? netToGross(hi, rate) : 0; }
      if (!hi) hi = Infinity;
      if (hi < lo) { var x = lo; lo = hi; hi = x; }
    } else { return null; }
    // сума у вибраній валюті → USD: «1 USD = rate валюти»
    return { lo: lo / rate, hi: hi / rate, curLo: lo, curHi: hi, net: net, grossTarget: target };
  }

  function refreshUi(){
    var m = els.mode.value, cur = els.cur.value, w = windowUsd();
    $('salAroundBox').style.display  = m === 'around'  ? '' : 'none';
    $('salBetweenBox').style.display = m === 'between' ? '' : 'none';
    els.spread.style.display = m === 'around' ? '' : 'none';
    els.basis.style.display  = m === 'off' ? 'none' : '';
    $('salNetBox').style.display = (m !== 'off' && els.basis.value === 'net') ? '' : 'none';
    $('salNoDataLbl').style.display = m === 'off' ? 'none' : '';
    var span = '';
    if (w) {
      span = fmt(w.curLo) + ' – ' + (isFinite(w.curHi) ? fmt(w.curHi) : '∞') + ' ' + cur
        + (cur !== 'USD' ? '  ≈ $' + fmt(w.lo) + ' – ' + (isFinite(w.hi) ? '$' + fmt(w.hi) : '∞') : '');
      // у режимі нетто пояснюємо, у який брутто перераховано введене
      if (w.net) span = 'брутто ' + span + (m === 'around' ? '  (орієнтир ≈ ' + fmt(w.grossTarget) + ')' : '');
    }
    $('salRangeInfo').textContent = span;
  }

  /** Викликається з applyFilters(): true = рядок треба сховати. */
  window.salRangeHide = function(row){
    var w = windowUsd();
    if (!w) return false;
    // точна вилка (нові рани) або USD mid (старі сторінки без data-usd-min/max)
    var mn = parseFloat(row.dataset.usdMin) || parseFloat(row.dataset.mid) || 0;
    var mx = parseFloat(row.dataset.usdMax) || mn;
    if (!mn) return !els.noData.checked;              // зарплата не вказана
    if (mx < mn) { var t = mn; mn = mx; mx = t; }
    return !(mx >= w.lo && mn <= w.hi);                 // вилка вакансії перетинає вікно?
  };

  function persist(){
    save(KEY_SAL, { mode: els.mode.value, around: els.around.value, min: els.min.value, max: els.max.value,
                    cur: els.cur.value, basis: els.basis.value, spread: els.spread.value, noData: els.noData.checked,
                    zus: els.zus.value, tax: els.tax.value });
  }
  function onChange(){ refreshUi(); persist(); if (typeof applyFilters === 'function') applyFilters(); }

  var st = load(KEY_SAL);
  if (st) {
    els.mode.value = st.mode || 'off'; els.around.value = st.around || ''; els.min.value = st.min || '';
    els.max.value = st.max || ''; els.cur.value = st.cur || 'PLN'; els.spread.value = st.spread || '0.75';
    els.noData.checked = !!st.noData;
    els.basis.value = st.basis || 'gross';
    if (st.zus !== undefined && st.zus !== '') els.zus.value = st.zus;
    if (st.tax !== undefined && st.tax !== '') els.tax.value = st.tax;
  }
  ['change', 'input'].forEach(function(ev){
    [els.mode, els.around, els.min, els.max, els.cur, els.basis, els.spread, els.noData, els.zus, els.tax].forEach(function(el){ el.addEventListener(ev, onChange); });
  });
  refreshUi();
  if (typeof applyFilters === 'function') applyFilters();
})();`;
}

/** Вставляє розмітку, стилі й скрипт у готовий jobs.html. Ідемпотентно. */
function injectExtras(html, fx, b2b = PL_B2B_DEFAULTS) {
  if (html.includes(MARKER)) return html;
  let out = html;

  // ВАЖЛИВО: усі заміни — функціями, а не рядками. У вставках є символ "$" (наприклад, "$" + число),
  // а String.replace трактує "$'", "$&", "$1" у рядку-заміні як спецпослідовності й тихо ламає код.
  // 1) поле діапазону — одразу після випадайки «Будь-яка зарплата»
  out = out.replace(/<select[^>]*id="salFilter"[\s\S]*?<\/select>/, (m) => m + SALARY_HTML);
  // 2) чекбокс закріплення — в кінець блоку перемикачів
  out = out.replace(/(<div class="tb-toggles">[\s\S]*?)(\s*<\/div>)/, (m, body, close) => body + PIN_HTML + close);
  // 3) фільтр у applyFilters(): додаємо перевірку діапазону до існуючого мінімуму зарплати
  out = out.replace(
    '(minSal > 0 && midVal < minSal);',
    () => '(minSal > 0 && midVal < minSal)              ||\n      (window.salRangeHide ? window.salRangeHide(row) : false);'
  );
  // 4) стилі + скрипт перед </body>
  const block = `${MARKER}<style id="qjm-extras-css">${CSS}</style><script id="qjm-extras-js">${script(fx, b2b)}</script>`;
  out = out.includes('</body>') ? out.replace('</body>', () => block + '\n</body>') : out + block;
  return out;
}

module.exports = { injectExtras, MARKER, MARKER_PREFIX };
