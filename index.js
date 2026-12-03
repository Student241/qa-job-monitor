#!/usr/bin/env node
'use strict';

const inquirer = require('inquirer');
const chalk    = require('chalk');
const ora      = require('ora');

const logger          = require('./utils/logger');
const ParallelDisplay = require('./utils/parallelDisplay');
const registry        = require('./utils/registry');
const { formatSalary } = require('./utils/salary');
const profilesStore = require('./profiles');
const PROFILES = profilesStore.getAll();
const {
  SOURCES, MINUS_OPTIONS, VIEW_MODES,
  DEPTH_OPTIONS, RUN_MODE_OPTIONS, MAX_AGE_OPTIONS,
} = require('./core/constants');
const { runScan, usdMid } = require('./core/scan');

async function main() {
  printBanner();

  const answers = await inquirer.prompt([
    {
      type: 'checkbox',
      name: 'profiles',
      message: chalk.cyan('Які профілі шукати?'),
      choices: PROFILES.map(p => ({
        name: `${p.name.padEnd(28)} ${chalk.gray(p.description)}`,
        value: p.id,
        checked: p.id === 'manual-qa-senior',
      })),
      validate: v => v.length > 0 ? true : 'Оберіть хоча б один профіль',
    },
    {
      type: 'checkbox',
      name: 'sources',
      message: chalk.cyan('Які джерела сканувати?'),
      choices: SOURCES.map(s => ({
        name:    s.name,
        value:   s.value,
        checked: !['linkedin', 'theprotocol'].includes(s.value),
      })),
      validate: v => v.length > 0 ? true : 'Оберіть хоча б одне джерело',
    },
    {
      type: 'confirm',
      name: 'usePrevious',
      message: chalk.cyan('Виключити вакансії з реєстру (подані / не підходять)?'),
      default: true,
    },
    { type: 'list', name: 'depth',   message: chalk.cyan('Глибина сканування:'),           choices: DEPTH_OPTIONS,    default: 0 },
    { type: 'list', name: 'runMode', message: chalk.cyan('Режим запуску скраперів:'),       choices: RUN_MODE_OPTIONS, default: 0 },
    { type: 'list', name: 'viewMode', message: chalk.cyan('Що показати в результатах?'),    choices: VIEW_MODES,      default: 1 },
    {
      type: 'checkbox',
      name: 'minusFilters',
      message: chalk.cyan('Відфільтрувати небажані вакансії (мінус-слова):'),
      choices: MINUS_OPTIONS,
      default: ['automation', 'junior'],
      when: (ans) => ans.viewMode !== 'all',
    },
    { type: 'list', name: 'maxAge', message: chalk.cyan('Показати вакансії опубліковані за:'), choices: MAX_AGE_OPTIONS, default: 0 },
    { type: 'confirm', name: 'headless', message: chalk.cyan('Браузер у фоновому режимі (headless)?'), default: true },
    { type: 'confirm', name: 'openHtml', message: chalk.cyan('Відкрити HTML-звіт після завершення?'), default: true },
  ]);

  const selectedSources = SOURCES.filter(s => answers.sources.includes(s.value));

  console.log('');

  // ── CLI-рендер прогресу (ora / ParallelDisplay), керований подіями з core/scan.js ──
  const spinners = {};
  let parallelDisplay = null;
  let saveSpinner = null;

  const onEvent = (evt) => {
    switch (evt.type) {
      case 'rates':
        console.log(chalk.dim(`  Завантажую курси валют... PLN/USD: ${evt.pln.toFixed(2)}, EUR/USD: ${evt.eur.toFixed(2)}`));
        break;

      case 'credentials':
        console.log(evt.djinni
          ? chalk.green('✓ Djinni: логін знайдено')
          : chalk.gray('ℹ Djinni: без логіну (login/credentials.json)'));
        console.log(evt.linkedin
          ? chalk.green('✓ LinkedIn: логін знайдено')
          : chalk.yellow('⚠ LinkedIn: без логіну — додай email/password в login/credentials.json'));
        console.log('');
        break;

      case 'config': {
        if (answers.usePrevious) {
          const total = (evt.registryStats.applied || 0) + (evt.registryStats.rejected || 0);
          console.log(total > 0
            ? chalk.dim(`  ℹ Реєстр: ${evt.registryStats.applied} подано, ${evt.registryStats.rejected} відхилено, ${evt.registryStats.visited} відвідано`)
            : chalk.dim('  ℹ Реєстр порожній'));
        }
        console.log('\n' + chalk.gray('─'.repeat(62)));
        console.log(chalk.bold(`  Профілі: `) + evt.profiles.map(p => p.name).join(' | '));
        console.log(chalk.bold(`  ${evt.sources.length} джерел · глибина: ${evt.depth} стор/слово · ${evt.runMode === 'parallel' ? '⚡ паралельно' : '→ послідовно'}`));
        console.log(chalk.bold(`  Режим: ${VIEW_MODES.find(v => v.value === evt.viewMode)?.name}`));
        if (evt.minusFilters.length > 0) console.log(chalk.gray(`  Мінус: ${evt.minusFilters.join(', ')}`));
        if (evt.maxAge > 0) console.log(chalk.yellow(`  Свіжість: останні ${evt.maxAge} днів`));
        console.log(chalk.gray('─'.repeat(62)) + '\n');
        break;
      }

      case 'phase':
        if (evt.phase === 'scraping' && answers.runMode === 'parallel') {
          parallelDisplay = new ParallelDisplay(selectedSources, chalk);
          parallelDisplay.startTimer();
        }
        if (evt.phase === 'processing') {
          if (parallelDisplay) { parallelDisplay.stop(); parallelDisplay = null; }
          const scanSecs = (evt.scanMs / 1000).toFixed(1);
          console.log(chalk.gray(`\n  ⏱  Час збору: ${scanSecs} с · ${evt.rawCount} вакансій`));
        }
        if (evt.phase === 'saving') {
          console.log('\n' + chalk.gray('─'.repeat(62)));
          saveSpinner = ora(chalk.yellow('Зберігаю результати...')).start();
        }
        break;

      case 'source-start':
        if (answers.runMode === 'parallel') {
          parallelDisplay?.markStart(evt.source);
        } else {
          spinners[evt.source] = ora({ text: chalk.yellow(`[${evt.source.toUpperCase()}] Сканую...`), spinner: 'dots' }).start();
        }
        break;

      case 'source-progress':
        if (answers.runMode === 'parallel') {
          parallelDisplay?.markProgress(evt.source, evt.message);
        } else if (spinners[evt.source]) {
          spinners[evt.source].text = chalk.yellow(`[${evt.source.toUpperCase()}] ${evt.message}`);
        }
        break;

      case 'source-done':
        if (answers.runMode === 'parallel') {
          parallelDisplay?.markDone(evt.source, evt.count);
        } else if (spinners[evt.source]) {
          const elapsedS = (evt.elapsed / 1000).toFixed(1);
          let summary = evt.count > 0 ? chalk.green(`✓ ${evt.count} вакансій`) : chalk.yellow('⚠ 0 вакансій');
          if (evt.withSalary) summary += chalk.gray(` | ${evt.withSalary} з зарплатою`);
          if (evt.avgUsd)     summary += chalk.cyan(` | ~$${evt.avgUsd.toLocaleString()}`);
          summary += chalk.gray(` | ${elapsedS}s`);
          spinners[evt.source].succeed(chalk.bold(`[${evt.source.toUpperCase()}] `) + summary);
        }
        break;

      case 'source-error':
        if (answers.runMode === 'parallel') {
          parallelDisplay?.markError(evt.source, evt.error);
        } else if (spinners[evt.source]) {
          spinners[evt.source].fail(chalk.bold(`[${evt.source.toUpperCase()}] `) + chalk.red(`Помилка: ${evt.error}`));
        }
        break;

      case 'done':
        if (saveSpinner) { saveSpinner.succeed(chalk.green('Збережено!')); saveSpinner = null; }
        break;

      case 'log':
        console.log(evt.level === 'error' ? chalk.red('  ' + evt.text) : chalk.dim('  ' + evt.text));
        break;
    }
  };

  const result = await runScan(answers, { emit: onEvent, manageStateServer: true });

  printSummary(
    result.jobs, result.stats, result.errors, result.files,
    result.dupCount, result.filteredOut, result.filteredByAge,
    result.matchFiltered, result.excludedPrev, result.doScoring,
  );

  if (answers.openHtml && result.files?.htmlFile) {
    const { exec } = require('child_process');
    exec('start "" "' + result.files.htmlFile + '"', (err) => {
      if (err) console.log(chalk.dim('  (відкрийте вручну: ' + result.files.htmlFile + ')'));
    });
  }

  const regStats = registry.getStats();
  if (regStats.applied > 0) {
    console.log(chalk.dim(`  📋 applied.html: ${regStats.applied} поданих заявок`));
  }

  console.log('\n' + chalk.gray(`📋 Debug лог: ${logger.getLogPath()}`));
  console.log(chalk.bold.green('\nГотово! Удачі в пошуку роботи, Петро! 🚀\n'));
}

function printBanner() {
  console.log('\n' + chalk.bold.blue('╔══════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.blue('║') + chalk.bold.white('         🔍 QA Job Monitor — Petro Antonov               ') + chalk.bold.blue('║'));
  console.log(chalk.bold.blue('║') + chalk.gray('         Senior QA Engineer · Warsaw · Remote EU           ') + chalk.bold.blue('║'));
  console.log(chalk.bold.blue('╚══════════════════════════════════════════════════════════╝') + '\n');
}

function printSummary(jobs, stats, errors, files, dupCount, filteredOut, filteredByAge, matchFiltered, excludedPrev, doScoring) {
  console.log('\n' + chalk.bold('═══ ПІДСУМОК ═══════════════════════════════════════════════'));
  console.log(chalk.bold.white(`  Вакансій у звіті: ${jobs.length}`));
  if (dupCount > 0)       console.log(chalk.gray(`  дублікатів видалено: ${dupCount}`));
  if (excludedPrev > 0)   console.log(chalk.cyan(`  виключено з реєстру: ${excludedPrev}`));
  if (filteredOut > 0)    console.log(chalk.yellow(`  відфільтровано мінус-словами: ${filteredOut}`));
  if (filteredByAge > 0)  console.log(chalk.yellow(`  відфільтровано по даті: ${filteredByAge}`));
  if (matchFiltered > 0)  console.log(chalk.yellow(`  відфільтровано (низький match): ${matchFiltered}`));
  console.log('');

  Object.entries(stats).forEach(([src, n]) => {
    const icon = n === 0 ? chalk.red('✗') : chalk.green('✓');
    console.log(`  ${icon} ${chalk.cyan(src.padEnd(14))} ${n} вакансій`);
  });

  if (doScoring) {
    const perfect = jobs.filter(j => j.match === 'perfect').length;
    const good    = jobs.filter(j => j.match === 'good').length;
    console.log(chalk.bold('\n  🎯 Відповідність резюме:'));
    console.log(`     ${chalk.green(`⭐ Perfect (75+): ${perfect}`)}   ${chalk.blue(`✓ Good (55-74): ${good}`)}   ${chalk.gray(`Інші: ${jobs.length - perfect - good}`)}`);

    const topJobs = jobs.filter(j => j.match === 'perfect' || j.match === 'good').slice(0, 8);
    if (topJobs.length > 0) {
      console.log(chalk.bold('\n  🏆 Топ підходящих вакансій:'));
      topJobs.forEach((job, i) => {
        const sal  = formatSalary(job.salaryParsed);
        const mid  = usdMid(job);
        const icon = job.match === 'perfect' ? chalk.green('⭐') : chalk.blue('✓');
        console.log(
          `  ${icon} ${chalk.yellow(String(i+1).padStart(2))}. ` +
          chalk.white(job.title.slice(0, 36).padEnd(38)) +
          chalk.green((sal || '—').padEnd(16)) +
          (mid ? chalk.cyan(`~$${mid.toLocaleString()}`.padStart(7)) : '       ') +
          '  ' + chalk.gray(`[${job.source}]`)
        );
      });
    }

    const newest = [...jobs]
      .filter(j => j.posted)
      .sort((a, b) => new Date(b.posted) - new Date(a.posted))
      .slice(0, 4);
    if (newest.length > 0) {
      console.log(chalk.bold('\n  🆕 Найновіші вакансії:'));
      newest.forEach(job => {
        console.log(
          `     ` + chalk.white(job.title.slice(0, 40).padEnd(42)) +
          chalk.gray(job.posted.slice(0, 10)) + '  ' + chalk.cyan(`[${job.source}]`)
        );
      });
    }
  } else {
    const topJobs = jobs.filter(j => usdMid(j) > 0).slice(0, 8);
    if (topJobs.length > 0) {
      console.log(chalk.bold('\n  📊 Топ вакансій по зарплаті:'));
      topJobs.forEach((job, i) => {
        const sal = formatSalary(job.salaryParsed);
        const mid = usdMid(job);
        console.log(
          `  ${chalk.yellow(String(i+1).padStart(2))}. ` +
          chalk.white(job.title.slice(0, 38).padEnd(40)) +
          chalk.green((sal || '—').padEnd(16)) +
          chalk.cyan(`~$${mid.toLocaleString()}`.padStart(7)) +
          '  ' + chalk.gray(`[${job.source}]`)
        );
      });
    }
  }

  if (errors.length > 0) {
    console.log(chalk.red(`\n  Помилки: ${errors.map(e => e.source).join(', ')}`));
  }

  console.log(chalk.bold('\n  📁 Збережено:'));
  if (files.runDir)   console.log(chalk.white(`     ${files.runDir}`));
  if (files.xlsxFile) console.log(chalk.gray(`     ├── jobs.xlsx`));
  if (files.htmlFile) console.log(chalk.gray(`     ├── jobs.html`));
  if (files.jsonFile) console.log(chalk.gray(`     └── jobs.json`));
  console.log('');
}

main().catch(err => {
  console.error(chalk.red('\n❌ Критична помилка:'), err.message);
  console.error(chalk.gray(err.stack));
  logger.error('main', 'Critical', { error: err.message, stack: err.stack });
  process.exit(1);
});
