'use strict';
/**
 * profile.js — профіль Петра Антонова
 * Оновлюй якщо змінюються навички, пріоритети або зарплатні очікування.
 */

// ── Зарплатні очікування (USD/місяць) ────────────────────────────────────────
const SALARY_EXPECTATION = {
  minUsd:   2500,   // нижче — штраф -10
  goodUsd:  4000,   // +5 бонус
  dreamUsd: 5500,   // +12 бонус
};

// ── Бажані ролі (у НАЗВІ вакансії → великий бонус) ──────────────────────────
// Якщо одне з цих слів є в TITLE — вагомий сигнал що це правильна роль
const TITLE_MUST_MATCH = [
  'senior qa', 'qa lead', 'lead qa', 'manual qa', 'qa engineer',
  'test lead', 'qa manager', 'principal qa', 'qa specialist',
  'tester', 'quality assurance', 'quality engineer',
];

// ── Бажані ключові слова (де завгодно в тексті) ──────────────────────────────
const PREFERRED = [
  // Domains (великий плюс)
  'fintech', 'banking', 'insurance', 'risk management', 'financial',
  'logistics', 'e-commerce', 'payments', 'trading',
  // Work setup
  'remote', 'b2b', 'fully remote', 'full remote',
  // Seniority / role
  'senior', 'lead', 'international', 'english',
  // Industry signals
  'saas', 'enterprise', 'agile', 'scrum',
];

// ── Навички які є — підвищують score ─────────────────────────────────────────
const SKILLS_HAVE = [
  // Testing types
  'manual', 'functional', 'regression', 'smoke', 'sanity', 'exploratory',
  'integration', 'accessibility', 'localization', 'security testing',
  'uat', 'risk-based', 'black-box', 'white-box', 'boundary value',
  'test strategy', 'test plan', 'test case', 'test design',
  // Tools
  'jira', 'confluence', 'testrail', 'testlink', 'zephyr', 'xray',
  'git', 'sql', 'postman', 'swagger', 'rest api', 'api testing',
  'soapui', 'devtools', 'charles', 'fiddler',
  // Methodologies
  'agile', 'scrum', 'kanban', 'sdlc', 'stlc',
  // Leadership
  'lead', 'mentor', 'team lead', 'qa lead',
  // Domains
  'fintech', 'banking', 'insurance', 'risk', 'logistics', 'financial',
];

// ── Automation stack — для визначення automation-ролі ─────────────────────────
// 3+ з них у вакансії = automation role
const AUTOMATION_TOOLS = [
  'selenium', 'cypress', 'playwright', 'webdriverio', 'appium',
  'robot framework', 'katalon', 'testcomplete', 'ranorex', 'uft', 'qtp',
  'pytest', 'junit', 'testng', 'jest', 'mocha', 'espresso', 'detox',
  'k6', 'jmeter', 'gatling', 'locust',
];

// ── Навички яких НЕ МАЄ ──────────────────────────────────────────────────────
const SKILLS_MISSING = [
  'python developer', 'javascript developer', 'typescript developer',
  'java developer', 'c# developer', 'c++ developer',
  'react developer', 'angular developer', 'frontend developer', 'backend developer',
  'docker', 'kubernetes', 'jenkins', 'gitlab ci', 'github actions', 'ci/cd pipeline',
  'terraform', 'aws', 'azure cloud', 'gcp',
  'embedded', 'fpga', 'hardware testing', 'firmware',
];

// ── Ролі які точно НЕ підходять (deal-breaker) ───────────────────────────────
const WRONG_ROLES = [
  'automation engineer', 'sdet', 'developer in test', 'test automation engineer',
  'devops engineer', 'backend developer', 'frontend developer', 'full stack developer',
  'data engineer', 'data scientist', 'ml engineer', 'ai engineer',
  'product manager', 'project manager', 'business analyst',
  'embedded', 'fpga', 'hardware',
  'junior qa', 'stażysta', 'trainee',
];

module.exports = {
  SALARY_EXPECTATION, TITLE_MUST_MATCH,
  SKILLS_HAVE, SKILLS_MISSING, WRONG_ROLES, PREFERRED, AUTOMATION_TOOLS,
};
