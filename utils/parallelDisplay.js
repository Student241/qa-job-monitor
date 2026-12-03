'use strict';
/**
 * utils/parallelDisplay.js
 * Живий статус-екран для паралельного режиму.
 * Оновлює рядки в терміналі через ANSI escape codes.
 *
 * Вигляд:
 *   ✓ nofluffjobs    18 вакансій                2.1s
 *   ⠹ djinni         Сканую... стор 1           4.3s
 *   · workua         Очікує...
 *   ...
 *   5/10 завершено · ~74 знайдено · 4.3s
 */

const SPIN = ['⠋','⠙','⠹','⠸','⠼','⠴','⠦','⠧','⠇','⠏'];

class ParallelDisplay {
  constructor(sources, chalk) {
    this.sources   = sources;
    this.chalk     = chalk;
    this.lineCount = 0;
    this.startTime = Date.now();
    this.timer     = null;

    // source.value → { status, count, elapsed, startTime, message, error }
    this.state = new Map();
    sources.forEach(s => this.state.set(s.value, {
      status:    'waiting',
      count:     0,
      elapsed:   0,
      startTime: null,
      message:   '',
      error:     null,
    }));
  }

  // ── API ────────────────────────────────────────────────────────────────────
  markStart(sourceId) {
    const s = this.state.get(sourceId);
    if (s) { s.status = 'running'; s.startTime = Date.now(); s.message = 'Запуск...'; }
  }

  markProgress(sourceId, message) {
    const s = this.state.get(sourceId);
    if (s) { s.message = message; }
  }

  markDone(sourceId, count) {
    const s = this.state.get(sourceId);
    if (s) {
      s.status  = 'done';
      s.count   = count;
      s.elapsed = Date.now() - (s.startTime || Date.now());
    }
  }

  markError(sourceId, errMsg) {
    const s = this.state.get(sourceId);
    if (s) {
      s.status  = 'error';
      s.error   = (errMsg || 'помилка').slice(0, 45);
      s.elapsed = Date.now() - (s.startTime || Date.now());
    }
  }

  // ── Рендер ─────────────────────────────────────────────────────────────────
  _buildLines() {
    const c     = this.chalk;
    const now   = Date.now();
    const frame = Math.floor(now / 80) % SPIN.length;
    const lines = [];

    let doneCount  = 0;
    let totalJobs  = 0;
    let runningMax = 0; // найбільший elapsed серед running

    this.sources.forEach(src => {
      const s       = this.state.get(src.value);
      const secRaw  = s.startTime ? (now - s.startTime) / 1000 : 0;
      const secStr  = secRaw.toFixed(1) + 's';
      const name    = src.value.padEnd(13);

      let line;
      if (s.status === 'waiting') {
        line = c.gray(`   · ${name}  Очікує...`);

      } else if (s.status === 'running') {
        const spin = c.yellow(SPIN[frame]);
        const msg  = (s.message || 'Сканую...').slice(0, 38).padEnd(38);
        line = `   ${spin} ${c.yellow(name)}  ${c.gray(msg)}  ${c.dim(secStr)}`;
        if (secRaw > runningMax) runningMax = secRaw;

      } else if (s.status === 'done') {
        const jobs = `${s.count} вакансій`.padEnd(16);
        line = `   ${c.green('✓')} ${c.green(name)}  ${c.white(jobs)}  ${c.dim((s.elapsed / 1000).toFixed(1) + 's')}`;
        doneCount++;
        totalJobs += s.count;

      } else { // error
        line = `   ${c.red('✗')} ${c.red(name)}  ${c.red(s.error || 'помилка')}`;
        doneCount++;
      }

      lines.push(line);
    });

    // Підсумковий рядок
    const totalSec = ((now - this.startTime) / 1000).toFixed(1);
    const pending  = this.sources.length - doneCount;
    const summary  = [
      c.green(`${doneCount}/${this.sources.length}`) + c.gray(' завершено'),
      c.white(`~${totalJobs}`) + c.gray(' знайдено'),
      c.dim(totalSec + 's'),
      pending > 0 ? c.yellow(`${pending} в процесі`) : c.green('Всі завершені!'),
    ].join(c.gray(' · '));

    lines.push('');
    lines.push('  ' + summary);

    return lines;
  }

  _write(lines) {
    if (this.lineCount > 0) {
      // Cursor is at end of last content line (no trailing \n).
      // Clear current line, then move up and clear each previous line.
      // \x1b[2K = erase entire line, \x1b[1A = cursor up 1.
      // Line-by-line approach works in Windows CMD even after terminal scroll.
      let seq = '\r\x1b[2K';
      for (let i = 1; i < this.lineCount; i++) {
        seq += '\x1b[1A\r\x1b[2K';
      }
      process.stdout.write(seq);
    }
    // No trailing \n — cursor stays at end of last line so next render can erase it.
    process.stdout.write(lines.join('\n'));
    this.lineCount = lines.length;
  }

  render() {
    this._write(this._buildLines());
  }

  startTimer() {
    // Початковий рендер
    this.render();
    this.timer = setInterval(() => this.render(), 120);
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.render(); // фінальний рендер
    // After last render cursor is at end of last line (no trailing \n).
    // Add \n\n to separate from next output.
    process.stdout.write('\n\n');
  }
}

module.exports = ParallelDisplay;
