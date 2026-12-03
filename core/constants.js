'use strict';
/**
 * core/constants.js
 * Спільні константи для CLI (index.js) і web-режиму (web/app.js).
 * Раніше жили прямо в index.js — винесені сюди, щоб не дублювати.
 */
const scrapeDjinni     = require('../scrapers/djinni');
const scrapeDou        = require('../scrapers/dou');
const scrapeJustJoin   = require('../scrapers/justjoin');
const scrapePracuj     = require('../scrapers/pracuj');
const scrapeSolidJobs  = require('../scrapers/solidjobs');
const scrapeRocketJobs = require('../scrapers/rocketjobs');
const scrapeNoFlufJobs = require('../scrapers/nofluffjobs');
const scrapeTheProtocol= require('../scrapers/theprotocol');
const scrapeWorkUa     = require('../scrapers/workua');
const scrapeRobotaUa   = require('../scrapers/robotaua');
const scrapeLinkedIn   = require('../scrapers/linkedin');
const scrapeMinistryOfTesting = require('../scrapers/ministryoftesting');

const SOURCES = [
  { name: 'Djinni.co      (UA remote, $$$)',      value: 'djinni',      fn: scrapeDjinni     },
  { name: 'DOU.ua         (UA remote)',            value: 'dou',         fn: scrapeDou        },
  { name: 'Work.ua        (UA portal)',            value: 'workua',      fn: scrapeWorkUa     },
  { name: 'Robota.ua      (UA portal)',            value: 'robotaua',    fn: scrapeRobotaUa   },
  { name: 'LinkedIn       (Worldwide, EU remote)', value: 'linkedin',    fn: scrapeLinkedIn   },
  { name: 'JustJoin.it    (PL tech jobs)',         value: 'justjoin',    fn: scrapeJustJoin   },
  { name: 'Pracuj.pl      (PL professional)',      value: 'pracuj',      fn: scrapePracuj     },
  { name: 'NoFlufJobs.com (PL, 100% зарплат)',    value: 'nofluffjobs', fn: scrapeNoFlufJobs },
  { name: 'TheProtocol.it (PL tech, новий)',       value: 'theprotocol', fn: scrapeTheProtocol},
  { name: 'Solid.jobs     (PL IT, 100% зарплат)', value: 'solidjobs',   fn: scrapeSolidJobs  },
  { name: 'RocketJobs.pl  (PL tech jobs)',         value: 'rocketjobs',  fn: scrapeRocketJobs },
  { name: 'MinistryOfTesting (нішева QA-дошка, мало вакансій)', value: 'ministryoftesting', fn: scrapeMinistryOfTesting },
];

const MINUS_OPTIONS = [
  { name: 'Automation / SDET  (Selenium, Cypress, Playwright...)', value: 'automation' },
  { name: 'Python / pytest / scripting',                            value: 'python'     },
  { name: 'JavaScript / TypeScript (dev-роль)',                     value: 'javascript' },
  { name: 'Java / Kotlin / C# / C++',                              value: 'java'       },
  { name: 'Docker / Kubernetes / CI-CD / Jenkins',                  value: 'devops'     },
  { name: 'Performance testing  (k6, JMeter, Gatling)',             value: 'performance'},
  { name: 'Junior / Entry level / Stażysta',                        value: 'junior'     },
  { name: 'Embedded / Hardware / FPGA',                             value: 'embedded'   },
];

const MINUS_KEYWORDS = {
  automation:  ['automation', 'automated', 'selenium', 'cypress', 'playwright as tool',
                'appium', 'webdriver', 'robot framework', 'sdet', 'developer in test',
                'test automation engineer'],
  python:      ['python', 'pytest'],
  javascript:  ['javascript developer', 'typescript developer', 'node.js', 'react developer',
                'angular developer', 'frontend developer'],
  java:        [' java ', 'kotlin', 'c# developer', 'c++ developer'],
  devops:      ['docker', 'kubernetes', 'jenkins', 'gitlab ci', 'github actions',
                'ci/cd pipeline', 'terraform'],
  performance: ['k6', 'jmeter', 'gatling', 'locust', 'performance testing', 'load testing'],
  junior:      ['junior qa', 'entry level', 'stażysta', 'intern ', 'trainee'],
  embedded:    ['embedded', 'fpga', 'hardware testing', 'firmware'],
};

const VIEW_MODES = [
  { name: '📋 Всі вакансії               — повний список без фільтру по резюме', value: 'all' },
  { name: '📋+🎯 Всі вакансії + Match    — повний список з колонкою відповідності', value: 'all_with_match' },
  { name: '🎯 Тільки підходящі           — тільки Perfect (75+) та Good (55+)',   value: 'match_only' },
];

const DEPTH_OPTIONS = [
  { name: 'Швидко    — 1 стор/ключ. слово  (~100-300 вакансій,  ~10 хв)', value: 1   },
  { name: 'Середньо  — 2 стор/ключ. слово  (~300-600 вакансій,  ~20 хв)', value: 2   },
  { name: 'Повністю  — 4 стор/ключ. слово  (~600-1200 вакансій, ~40 хв)', value: 4   },
  { name: 'Всі сторінки — до останньої     (максимум, ~1+ год)',           value: 999 },
];

const RUN_MODE_OPTIONS = [
  { name: 'Послідовно  — один браузер, надійно (рекомендовано)', value: 'sequential' },
  { name: 'Паралельно  — окремі сторінки, ~2x швидше (більше RAM)', value: 'parallel' },
];

const MAX_AGE_OPTIONS = [
  { name: 'Всі вакансії (без обмеження)', value: 0  },
  { name: 'Останні 7 днів',               value: 7  },
  { name: 'Останні 14 днів',              value: 14 },
  { name: 'Останні 30 днів',              value: 30 },
];

function sourcesMeta() {
  return SOURCES.map(({ name, value }) => ({ name, value }));
}

module.exports = {
  SOURCES, MINUS_OPTIONS, MINUS_KEYWORDS, VIEW_MODES,
  DEPTH_OPTIONS, RUN_MODE_OPTIONS, MAX_AGE_OPTIONS, sourcesMeta,
};
