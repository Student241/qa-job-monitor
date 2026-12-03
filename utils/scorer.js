'use strict';
/**
 * utils/scorer.js
 * Багатовимірний скорер вакансій.
 *
 * Виміри:
 *   role     — чи підходить роль (назва, тип)
 *   domain   — чи є бажані домени (fintech, insurance...)
 *   salary   — чи відповідає зарплата очікуванням
 *   worktype — remote/b2b/senior
 *   skills   — збіг навичок
 *
 * Зважування: keyword у TITLE = ×3, у тілі = ×1
 */

// Дефолтний профіль — використовується якщо profile не передано явно
const DEFAULT_PROFILE = require('../profile');

// ── Допоміжні ──────────────────────────────────────────────────────────────────
function usdMid(job) {
  const s = job.salaryParsed;
  if (!s?.usdMin) return 0;
  return Math.round((s.usdMin + (s.usdMax || s.usdMin)) / 2);
}

/**
 * Перевіряє чи є keyword у тексті.
 * Повертає вагу: 3 якщо є в title, 1 якщо є в body, 0 якщо немає.
 */
function kwWeight(kw, titleLow, bodyLow) {
  const k = kw.toLowerCase();
  if (titleLow.includes(k)) return 3;
  if (bodyLow.includes(k)) return 1;
  return 0;
}

// ── Головна функція ────────────────────────────────────────────────────────────
/**
 * @param {object} job
 * @param {object|null} profile — профіль з profiles/. Якщо null — використовує DEFAULT_PROFILE
 */
function scoreJob(job, profile = null) {
  const cfg = profile || DEFAULT_PROFILE;

  const SALARY_EXPECTATION = cfg.salaryExpectation || DEFAULT_PROFILE.SALARY_EXPECTATION;
  const TITLE_PREFERRED    = cfg.titlePreferred     || cfg.TITLE_MUST_MATCH || [];
  const PREFERRED          = cfg.preferred          || DEFAULT_PROFILE.PREFERRED || [];
  const SKILLS_HAVE        = cfg.skillsHave         || DEFAULT_PROFILE.SKILLS_HAVE || [];
  const SKILLS_MISSING     = cfg.skillsMissing      || DEFAULT_PROFILE.SKILLS_MISSING || [];
  const WRONG_ROLES        = cfg.wrongRoles         || DEFAULT_PROFILE.WRONG_ROLES || [];
  const AUTOMATION_TOOLS   = cfg.automationTools    || DEFAULT_PROFILE.AUTOMATION_TOOLS || [];
  const AUTO_THRESHOLD     = cfg.automationThreshold ?? DEFAULT_PROFILE.automationThreshold ?? 3;

  const titleLow = (job.title || '').toLowerCase();
  const bodyLow  = [
    job.description, job.requirements,
    (job.technologies || []).join(' '),
  ].join(' ').toLowerCase();
  const fullLow  = titleLow + ' ' + bodyLow;

  let score   = 40; // база
  let dealBrk = false;
  const dims  = {}; // розбивка по вимірах для відображення
  const reasons = { plus: [], minus: [] };

  // ══ 1. DEAL-BREAKER: WRONG ROLE ════════════════════════════════════════════
  for (const role of WRONG_ROLES) {
    if (fullLow.includes(role.toLowerCase())) {
      score   -= 40;
      dealBrk  = true;
      dims.role = `❌ ${role}`;
      reasons.minus.push(`❌ ${role}`);
      break;
    }
  }

  // ══ 2. AUTOMATION STACK ════════════════════════════════════════════════════
  if (!dealBrk && AUTO_THRESHOLD < 99) {
    const autoFound = AUTOMATION_TOOLS.filter(t => fullLow.includes(t.toLowerCase()));
    if (autoFound.length >= AUTO_THRESHOLD) {
      score   -= 25;
      dealBrk  = true;
      dims.role = `🤖 automation (${autoFound.slice(0, 2).join(', ')})`;
      reasons.minus.push(`🤖 automation stack: ${autoFound.slice(0, 3).join(', ')}`);
    } else if (autoFound.length === 2) {
      score -= 8;
      reasons.minus.push(`⚠ auto tools: ${autoFound.join(', ')}`);
    }
  }

  // ══ 3. ROLE: TITLE MATCH ═══════════════════════════════════════════════════
  let roleBonus = 0;
  const titleMatches = TITLE_PREFERRED.filter(kw => titleLow.includes(kw.toLowerCase()));
  if (titleMatches.length > 0) {
    roleBonus = Math.min(titleMatches.length * 10, 20); // max +20
    score += roleBonus;
    dims.role = dims.role || `✅ ${titleMatches[0]}`;
    reasons.plus.push(`🏷 title: ${titleMatches.slice(0, 2).join(', ')}`);
  } else if (!dealBrk) {
    // Назва не містить явної QA ролі — невеликий штраф
    score -= 5;
    dims.role = dims.role || '~ (no qa in title)';
  }

  // ══ 4. PREFERRED KEYWORDS (weighted) ══════════════════════════════════════
  // Раніше тут був ще й окремий захардкоджений список доменних слів
  // (fintech/banking/insurance/...) з власним бонусом — він дублював
  // профільне поле "Бажані домени/умови" (preferred), яке містить ті самі
  // слова, тож вакансія зі словом "fintech" рахувалась двічі. Прибрано —
  // тепер домен/умови враховуються лише через preferred нижче.
  let prefBonus = 0;
  const prefFound = [];
  for (const kw of PREFERRED) {
    const w = kwWeight(kw, titleLow, bodyLow);
    if (w > 0) {
      prefBonus += w >= 3 ? 10 : 6; // title match gives 10, body gives 6
      prefFound.push(kw);
    }
  }
  prefBonus = Math.min(prefBonus, 30); // cap
  score += prefBonus;
  if (prefFound.length > 0) reasons.plus.push(`⭐ ${prefFound.slice(0, 4).join(', ')}`);

  // ══ 5. SKILLS HAVE ════════════════════════════════════════════════════════
  const haveMatches = SKILLS_HAVE.filter(s => fullLow.includes(s.toLowerCase()));
  const skillBonus  = Math.min(haveMatches.length * 2, 20);
  score += skillBonus;
  if (haveMatches.length > 0) {
    dims.skills = `✅ ${haveMatches.slice(0, 4).join(', ')}`;
    reasons.plus.push(`✓ ${haveMatches.slice(0, 5).join(', ')}`);
  } else {
    dims.skills = '—';
  }

  // ══ 6. SKILLS MISSING ═════════════════════════════════════════════════════
  if (!dealBrk) {
    const missingMatches = SKILLS_MISSING.filter(s => fullLow.includes(s.toLowerCase()));
    if (missingMatches.length > 0) {
      score -= missingMatches.length * 4;
      reasons.minus.push(`✗ ${missingMatches.slice(0, 3).join(', ')}`);
    }
  }

  // ══ 7. SALARY ════════════════════════════════════════════════════════════
  const mid = usdMid(job);
  if (mid > 0) {
    if (mid >= SALARY_EXPECTATION.dreamUsd) {
      score += 12;
      dims.salary = `✅ $${mid.toLocaleString()} (excellent)`;
      reasons.plus.push(`💰 $${mid.toLocaleString()} ≥ $${SALARY_EXPECTATION.dreamUsd.toLocaleString()}`);
    } else if (mid >= SALARY_EXPECTATION.goodUsd) {
      score += 6;
      dims.salary = `✅ $${mid.toLocaleString()} (good)`;
      reasons.plus.push(`💵 $${mid.toLocaleString()} (good)`);
    } else if (mid >= SALARY_EXPECTATION.minUsd) {
      dims.salary = `~ $${mid.toLocaleString()} (ok)`;
    } else {
      score -= 10;
      dims.salary = `⚠ $${mid.toLocaleString()} (low)`;
      reasons.minus.push(`💸 $${mid.toLocaleString()} < мін.$${SALARY_EXPECTATION.minUsd.toLocaleString()}`);
    }
  } else {
    dims.salary = '— (no salary)';
  }

  // ══ 8. WORK TYPE / COOPERATION ═══════════════════════════════════════════
  const isRemote = (job.workType || '').includes('remote') || fullLow.includes('remote');
  const isB2B    = (job.cooperation || '').toLowerCase().includes('b2b') || fullLow.includes('b2b');
  let workBonus = 0;
  if (isRemote) workBonus += 4;
  if (isB2B)    workBonus += 3;
  score += workBonus;
  dims.work = [isRemote ? '🌐 remote' : '', isB2B ? '📄 b2b' : ''].filter(Boolean).join(' ') || '—';

  // ══ 9. HARD CAP якщо deal-breaker ════════════════════════════════════════
  if (dealBrk) score = Math.min(score, 25);

  score = Math.max(0, Math.min(100, score));

  let match;
  if      (score >= 75) match = 'perfect';
  else if (score >= 55) match = 'good';
  else if (score >= 35) match = 'partial';
  else                  match = 'poor';

  return { score, match, reasons, dims };
}

module.exports = { scoreJob };
