'use strict';
/**
 * utils/techDetector.js
 * Розпізнає технології з тексту вакансії.
 * Великий TECH_POOL + fallback для невпізнаних інструментів з тегів.
 */

const TECH_POOL = [
  // ── Test management ───────────────────────────────────────────────────────
  { name: 'Jira',           patterns: ['jira'] },
  { name: 'Confluence',     patterns: ['confluence'] },
  { name: 'TestRail',       patterns: ['testrail', 'test rail'] },
  { name: 'TestLink',       patterns: ['testlink', 'test link'] },
  { name: 'Zephyr',         patterns: ['zephyr'] },
  { name: 'Xray',           patterns: [' xray', ' x-ray'] },
  { name: 'qTest',          patterns: ['qtest', 'q-test'] },
  { name: 'Azure DevOps',   patterns: ['azure devops', 'azure boards', 'ado'] },
  { name: 'PractiTest',     patterns: ['practitest'] },
  { name: 'TestFLO',        patterns: ['testflo'] },
  { name: 'SpiraTest',      patterns: ['spiratest'] },
  { name: 'Trello',         patterns: ['trello'] },
  { name: 'Notion',         patterns: ['notion'] },
  { name: 'Linear',         patterns: ['linear'] },
  { name: 'Monday',         patterns: ['monday.com'] },
  { name: 'YouTrack',       patterns: ['youtrack'] },
  { name: 'Redmine',        patterns: ['redmine'] },

  // ── API / HTTP testing ─────────────────────────────────────────────────────
  { name: 'Postman',        patterns: ['postman'] },
  { name: 'Swagger',        patterns: ['swagger', 'openapi'] },
  { name: 'REST API',       patterns: ['rest api', 'restful', 'rest-api'] },
  { name: 'GraphQL',        patterns: ['graphql'] },
  { name: 'SOAP',           patterns: [' soap '] },
  { name: 'SoapUI',         patterns: ['soapui', 'soap ui', 'readyapi'] },
  { name: 'Insomnia',       patterns: ['insomnia'] },
  { name: 'Bruno',          patterns: [' bruno '] },
  { name: 'REST Assured',   patterns: ['rest assured', 'restassured'] },
  { name: 'gRPC',           patterns: ['grpc', 'grpc testing'] },

  // ── Automation frameworks ─────────────────────────────────────────────────
  { name: 'Selenium',       patterns: ['selenium'] },
  { name: 'Cypress',        patterns: ['cypress'] },
  { name: 'Playwright',     patterns: ['playwright'] },
  { name: 'Puppeteer',      patterns: ['puppeteer'] },
  { name: 'WebdriverIO',    patterns: ['webdriverio', 'wdio'] },
  { name: 'Appium',         patterns: ['appium'] },
  { name: 'Detox',          patterns: ['detox'] },
  { name: 'Espresso',       patterns: ['espresso'] },
  { name: 'XCUITest',       patterns: ['xcuitest', 'xctest'] },
  { name: 'Robot Framework',patterns: ['robot framework', 'robotframework'] },
  { name: 'Katalon',        patterns: ['katalon'] },
  { name: 'TestComplete',   patterns: ['testcomplete'] },
  { name: 'Ranorex',        patterns: ['ranorex'] },
  { name: 'UFT/QTP',        patterns: ['uft', 'qtp', 'unified functional'] },
  { name: 'Tosca',          patterns: ['tosca'] },
  { name: 'Cucumber',       patterns: ['cucumber'] },
  { name: 'SpecFlow',       patterns: ['specflow'] },

  // ── Performance ───────────────────────────────────────────────────────────
  { name: 'k6',             patterns: [' k6 ', ' k6,', 'k6\n', '\nk6'] },
  { name: 'JMeter',         patterns: ['jmeter', 'j-meter'] },
  { name: 'Gatling',        patterns: ['gatling'] },
  { name: 'Locust',         patterns: ['locust'] },
  { name: 'BlazeMeter',     patterns: ['blazemeter'] },
  { name: 'LoadRunner',     patterns: ['loadrunner', 'load runner'] },
  { name: 'NeoLoad',        patterns: ['neoload'] },

  // ── Security testing ──────────────────────────────────────────────────────
  { name: 'OWASP ZAP',      patterns: ['owasp zap', 'zap proxy', 'zaproxy'] },
  { name: 'Burp Suite',     patterns: ['burp suite', 'burpsuite'] },
  { name: 'OWASP',          patterns: ['owasp'] },

  // ── Mobile testing ────────────────────────────────────────────────────────
  { name: 'iOS',            patterns: [' ios ', 'ios testing', 'iphone testing'] },
  { name: 'Android',        patterns: ['android'] },
  { name: 'React Native',   patterns: ['react native'] },
  { name: 'Flutter',        patterns: ['flutter'] },
  { name: 'BrowserStack',   patterns: ['browserstack'] },
  { name: 'Sauce Labs',     patterns: ['sauce labs', 'saucelabs'] },
  { name: 'LambdaTest',     patterns: ['lambdatest'] },
  { name: 'Firebase',       patterns: ['firebase test lab', 'firebase'] },

  // ── Proxy / Debug ─────────────────────────────────────────────────────────
  { name: 'Charles',        patterns: ['charles proxy', 'charles'] },
  { name: 'Fiddler',        patterns: ['fiddler'] },
  { name: 'Wireshark',      patterns: ['wireshark'] },
  { name: 'mitmproxy',      patterns: ['mitmproxy'] },

  // ── DB ────────────────────────────────────────────────────────────────────
  { name: 'SQL',            patterns: ['sql', 'mysql', 'postgresql', 'mssql', 'oracle db', 't-sql'] },
  { name: 'NoSQL',          patterns: ['nosql', 'mongodb', 'elasticsearch', 'redis', 'cassandra'] },

  // ── Languages ─────────────────────────────────────────────────────────────
  { name: 'Python',         patterns: ['python'] },
  { name: 'JavaScript',     patterns: ['javascript'] },
  { name: 'TypeScript',     patterns: ['typescript'] },
  { name: 'Java',           patterns: [' java ', '\njava\n', 'java,', '(java)'] },
  { name: 'C#',             patterns: ['c#', 'csharp', 'c sharp'] },
  { name: 'Kotlin',         patterns: ['kotlin'] },
  { name: 'Swift',          patterns: ['swift'] },
  { name: 'Ruby',           patterns: ['ruby'] },
  { name: 'Go',             patterns: [' golang', 'go lang'] },
  { name: 'Groovy',         patterns: ['groovy'] },

  // ── CI/CD ─────────────────────────────────────────────────────────────────
  { name: 'Jenkins',        patterns: ['jenkins'] },
  { name: 'GitLab CI',      patterns: ['gitlab ci', 'gitlab-ci'] },
  { name: 'GitHub Actions', patterns: ['github actions'] },
  { name: 'CircleCI',       patterns: ['circleci'] },
  { name: 'TeamCity',       patterns: ['teamcity', 'team city'] },
  { name: 'Docker',         patterns: ['docker'] },
  { name: 'Kubernetes',     patterns: ['kubernetes', 'k8s'] },

  // ── Version control ───────────────────────────────────────────────────────
  { name: 'Git',            patterns: ['git'] },
  { name: 'GitHub',         patterns: ['github'] },
  { name: 'GitLab',         patterns: ['gitlab'] },
  { name: 'Bitbucket',      patterns: ['bitbucket'] },

  // ── Reporting ─────────────────────────────────────────────────────────────
  { name: 'Allure',         patterns: ['allure'] },
  { name: 'ReportPortal',   patterns: ['reportportal', 'report portal'] },
  { name: 'ExtentReports',  patterns: ['extentreports', 'extent reports'] },

  // ── Monitoring / Logging ──────────────────────────────────────────────────
  { name: 'Kibana',         patterns: ['kibana'] },
  { name: 'Grafana',        patterns: ['grafana'] },
  { name: 'Datadog',        patterns: ['datadog'] },
  { name: 'Splunk',         patterns: ['splunk'] },
  { name: 'Sentry',         patterns: ['sentry'] },
  { name: 'New Relic',      patterns: ['new relic', 'newrelic'] },

  // ── Agile / Process ───────────────────────────────────────────────────────
  { name: 'Agile',          patterns: ['agile', 'scrum', 'kanban', 'sprint'] },
  { name: 'SAFe',           patterns: ['safe ', 'scaled agile'] },
  { name: 'Figma',          patterns: ['figma'] },

  // ── Accessibility ─────────────────────────────────────────────────────────
  { name: 'Axe',            patterns: [' axe ', 'axe-core'] },
  { name: 'Lighthouse',     patterns: ['lighthouse'] },
  { name: 'NVDA',           patterns: ['nvda'] },
  { name: 'JAWS',           patterns: ['jaws screen'] },
  { name: 'WCAG',           patterns: ['wcag'] },
];

// Слова-виключення для fallback (не є назвами технологій)
const FALLBACK_IGNORE = new Set([
  'and', 'or', 'for', 'the', 'in', 'at', 'it', 'to', 'of', 'on', 'as', 'by',
  'qa', 'qc', 'testing', 'manual', 'automated', 'agile', 'scrum', 'remote',
  'hybrid', 'english', 'communication', 'skills', 'knowledge', 'experience',
  'work', 'team', 'project', 'product', 'service', 'system', 'application',
  'senior', 'junior', 'lead', 'engineer', 'developer', 'manager',
]);

/**
 * Витягує технології з тексту вакансії.
 * existingTechs — вже знайдені теги зі скрапера (можуть містити невідомі інструменти).
 * text — повний текст (title + description + requirements).
 */
function detectTechs(existingTechs, text) {
  const found = new Set();

  // Крок 1: теги зі скрапера — беремо їх як є (вони вже відфільтровані)
  const rawTags = (existingTechs || []).filter(t => t && typeof t === 'string').map(t => t.trim()).filter(Boolean);
  rawTags.forEach(t => found.add(t));

  if (!text) return [...found].slice(0, 15);

  // Крок 2: розпізнаємо по TECH_POOL
  const lower = ` ${text.toLowerCase()} `;
  for (const tech of TECH_POOL) {
    if (found.has(tech.name)) continue;
    if (tech.patterns.some(p => lower.includes(p))) found.add(tech.name);
  }

  // Крок 3: fallback — теги зі скрапера яких немає у TECH_POOL (можуть бути специфічні інструменти)
  const knownNames = new Set(TECH_POOL.map(t => t.name.toLowerCase()));
  for (const tag of rawTags) {
    const tagLow = tag.toLowerCase();
    if (knownNames.has(tagLow) || FALLBACK_IGNORE.has(tagLow)) continue;
    if (tag.length < 2 || tag.length > 30) continue;
    if (/^\d+$/.test(tag)) continue;
    // Зберігаємо якщо схоже на назву інструменту
    if (/[A-Z0-9]/.test(tag)) found.add(tag);
  }

  return [...found].slice(0, 15);
}

module.exports = { detectTechs };
