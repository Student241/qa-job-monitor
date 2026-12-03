/**
 * Debug logger — записує всі події у debug.log для подальшого аналізу
 */
const fs = require('fs');
const path = require('path');

const LOG_FILE = path.join(__dirname, '..', 'output', 'debug.log');

function ensureOutputDir() {
  const dir = path.dirname(LOG_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function timestamp() {
  return new Date().toISOString();
}

function log(level, source, message, data = null) {
  ensureOutputDir();
  const entry = {
    time: timestamp(),
    level,
    source,
    message,
    ...(data ? { data } : {}),
  };
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n', 'utf8');
}

module.exports = {
  info:  (source, msg, data) => log('INFO',  source, msg, data),
  warn:  (source, msg, data) => log('WARN',  source, msg, data),
  error: (source, msg, data) => log('ERROR', source, msg, data),
  debug: (source, msg, data) => log('DEBUG', source, msg, data),
  getLogPath: () => LOG_FILE,
  clearLog() {
    ensureOutputDir();
    fs.writeFileSync(LOG_FILE, `=== Session started: ${timestamp()} ===\n`, 'utf8');
  },
};
