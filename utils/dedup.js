'use strict';
/**
 * utils/dedup.js
 * Дворівнева дедуплікація списку вакансій — винесена з core/scan.js в окремий
 * модуль, щоб та сама логіка була доступна і для регенерації вже збережених
 * ранів (напр. після покращення алгоритму), а не тільки під час live-скану.
 */

// 1/2: за URL — ловить точні повтори (той самий допис, той самий лінк,
// можливо з різним query-рядком чи випадковим hex-суфіксом у слазі).
function dedupByUrl(allJobs) {
  const uniqueMap = new Map();
  for (const job of allJobs) {
    const key = (job.url || '').split('?')[0].replace(/-[0-9a-f]{8}$/, '');
    if (key && !uniqueMap.has(key)) uniqueMap.set(key, job);
  }
  const jobs = Array.from(uniqueMap.values());
  return { jobs, dupCount: allJobs.length - jobs.length };
}

// 2/2: за змістом — ловить той самий допис під РІЗНИМИ URL. Два окремі
// випадки, підтверджені на реальних даних:
//  (a) той самий сайт публікує одну вакансію багато разів (NoFluffJobs:
//      одна remote-вакансія окремим записом на кожне з 16 воєводств Польщі +
//      "remote", до 17 копій з унікальними URL кожна);
//  (b) той самий допис публікується на КІЛЬКОХ сайтах одночасно (justjoin +
//      nofluffjobs + solidjobs регулярно діляться тим самим фідом вакансій —
//      підтверджено живими даними: 48 таких пар в одному рані).
//
// Групуємо за title+company (обидва нормалізовані, company — додатково без
// корпоративних суфіксів типу "sp. z o.o."/"Polska"/дужок):
//  - якщо company не розпізнана (work.ua/robota.ua/pracuj часто її не віддають
//    у списку) — НЕ групуємо за самою назвою: "QA Engineer"/"Tester manualny"
//    типові назви, під якими одночасно висить купа різних вакансій різних
//    компаній, без company їх не відрізнити — кожен такий job лишається унікальним.
function normForDedup(s) {
  return String(s || '').toLowerCase()
    .replace(/[^a-zа-яіїєґ0-9]+/gi, ' ').trim().replace(/\s+/g, ' ');
}

// Компанія додатково очищається від корпоративних суфіксів і приміток —
// "dmTECH" / "dmTECH Polska", "Connectis_" / "Connectis", "ASTEK Polska" мають
// бути ОДНІЄЮ компанією для цілей дедупу, інакше крос-джерельні копії (різні
// сайти по-різному форматують назву) не зійдуться.
function normCompany(s) {
  let t = normForDedup(s).replace(/\(.*?\)/g, ' ');
  t = t.replace(/\b(sp z o o|spzoo|s a|sa|polska|poland|group|agencja pracy|nr kraz\w*)\b/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function parseAnyDate(s) {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// Djinni показує зарплату як грубий тір "$".."$$$$" (без розкритого числа),
// коли роботодавець не вказав точну суму — той самий "$$" є в СОТНЯХ різних
// реальних вакансій одночасно, тому як сигнал "це та сама вакансія" не годиться.
function isRealSalary(s) {
  return !!s && !/^\$+$/.test(s);
}

function parsedUsdMid(job) {
  const s = job.salaryParsed;
  if (!s || !s.usdMin) return null;
  return (s.usdMin + (s.usdMax || s.usdMin)) / 2;
}

// Той самий title+company буває і в СПРАВЖНІХ різних вакансіях (агенції на
// кшталт Scalo/Connectis роками перевикладають типові позиції на кшталт
// "Manual Tester" з новою ставкою під кожен контракт) — тому остаточно
// об'єднуємо в дублікат лише за ДОДАТКОВИМ підтвердженням:
//  - той самий рядок зарплати (найнадійніше — так поводяться справжні копії
//    на ОДНОМУ сайті: NoFluffJobs дає однакові salary/posted у всіх
//    регіональних копіях);
//  - АБО, якщо джерела РІЗНІ (звідки й сам рядок зарплати форматується
//    по-різному — "25200–36960 PLN"/міс vs "150–220 PLN/godz."/год vs
//    "18.5k–20.7k PLN netto/m" — точний рядковий збіг там недосяжний навіть
//    для справжніх дублів): порівнюємо вже СПАРСЕНІ USD-медіани з вузьким
//    допуском 5% — підтверджено живими даними, що справжні крос-джерельні
//    копії розходяться щонайбільше на ~4.8% (системна різниця курсу PLN/USD
//    між датами скрапів різних сайтів), а "шумна" зона типових agency-репостів
//    (Scalo/Connectis "Manual Tester") починається з ~8%;
//  - АБО дата публікації близька (коли зарплата відсутня хоч в одного).
function looksLikeSameJob(a, b) {
  const salA = (a.salary || '').trim();
  const salB = (b.salary || '').trim();
  if (isRealSalary(salA) && isRealSalary(salB)) {
    if (salA === salB) return true;
    if (a.source !== b.source) {
      const midA = parsedUsdMid(a), midB = parsedUsdMid(b);
      if (midA && midB) return Math.abs(midA - midB) / Math.max(midA, midB) <= 0.05;
    }
    return false;
  }
  const dA = parseAnyDate(a.posted);
  const dB = parseAnyDate(b.posted);
  if (dA && dB) return Math.abs(dA - dB) <= 3 * 86400000;
  return false; // недостатньо сигналу — не ризикуємо зливати різні вакансії
}

function dedupByContent(jobs) {
  const contentGroups = new Map();
  const noCompanyJobs = [];
  for (const job of jobs) {
    const co = normCompany(job.company);
    if (!co) { noCompanyJobs.push(job); continue; }
    const key = `${normForDedup(job.title)}|${co}`;
    if (!contentGroups.has(key)) contentGroups.set(key, []);
    contentGroups.get(key).push(job);
  }

  let contentDupCount = 0;
  const contentDupExamples = [];
  const dedupedJobs = [];

  for (const group of contentGroups.values()) {
    if (group.length === 1) { dedupedJobs.push(group[0]); continue; }
    // Забагато записів (>4) під одним title+company — майже напевно агенція,
    // що регулярно перевикладає типову вакансію під різні контракти (Scalo/
    // Connectis: "Manual Tester" по 5-9 копій з різною ставкою), а не одна
    // вакансія на кількох сайтах. Для такої групи крос-джерельне зіставлення
    // занадто ризиковане — кластеризуємо лише в межах ОДНОГО джерела.
    const sameSourceOnly = group.length > 4;
    const clusters = [];
    for (const job of group) {
      const cluster = clusters.find(c => {
        if (sameSourceOnly && c[0].source !== job.source) return false;
        return looksLikeSameJob(c[0], job);
      });
      if (cluster) cluster.push(job); else clusters.push([job]);
    }
    for (const cluster of clusters) {
      if (cluster.length === 1) { dedupedJobs.push(cluster[0]); continue; }
      // З копій лишаємо ремоут-варіант, якщо є (найчастіше саме його шукають),
      // інакше — першу з знайдених.
      const keeper = cluster.find(j => j.workType === 'remote' || /remote/i.test(j.location || '')) || cluster[0];
      dedupedJobs.push(keeper);
      contentDupCount += cluster.length - 1;
      if (contentDupExamples.length < 15) {
        contentDupExamples.push({
          title: keeper.title, company: keeper.company, source: keeper.source, copies: cluster.length,
        });
      }
    }
  }

  return {
    jobs: dedupedJobs.concat(noCompanyJobs),
    contentDupCount,
    contentDupExamples,
  };
}

/** Обидва рівні дедуплікації одним викликом. */
function dedupJobs(allJobs) {
  const stage1 = dedupByUrl(allJobs);
  const stage2 = dedupByContent(stage1.jobs);
  return {
    jobs: stage2.jobs,
    dupCount: stage1.dupCount,
    contentDupCount: stage2.contentDupCount,
    contentDupExamples: stage2.contentDupExamples,
  };
}

/**
 * Чи схожа вакансія `job` на раніше ВІДХИЛЕНУ (з jobs.html-кнопки "Перевірити
 * з відхиленими" — порівнюємо новий скан з утиль/registry.js reg.rejected).
 * Той самий консервативний принцип, що й dedupByContent: без company/title
 * не порівнюємо, і без збігу зарплати (реєстр не зберігає posted-дату
 * відхиленої вакансії, тому дата тут як сигнал недоступна) — не ризикуємо
 * сховати справді іншу вакансію з тою ж типовою назвою.
 */
function matchesRejected(job, rejected) {
  if ((job.source || '') !== (rejected.source || '')) return false;
  const t1 = normForDedup(job.title),   t2 = normForDedup(rejected.title);
  const c1 = normForDedup(job.company), c2 = normForDedup(rejected.company);
  if (!t1 || !t2 || !c1 || !c2 || t1 !== t2 || c1 !== c2) return false;
  const s1 = (job.salary || '').trim(), s2 = (rejected.salary || '').trim();
  return isRealSalary(s1) && isRealSalary(s2) && s1 === s2;
}

module.exports = { dedupJobs, dedupByUrl, dedupByContent, normForDedup, matchesRejected };
