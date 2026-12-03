'use strict';
/**
 * core/scanWorker.js
 * Точка входу для дочірнього процесу скану, який форкає web/app.js.
 * Отримує { type:'start', answers } через IPC, виконує runScan і пересилає
 * кожну подію прогресу назад батьківському процесу через process.send.
 *
 * Важливо: після успіху НЕ викликаємо process.exit() вручну — Node сам вийде,
 * коли цикл подій спорожніє (браузер уже закритий у runScan). Примусовий
 * process.exit() одразу після process.send() може обірвати останнє
 * повідомлення (IPC асинхронний) — тому для помилок виходимо тільки
 * в колбеку send(), який гарантує доставку.
 */
const { runScan } = require('./scan');

process.on('unhandledRejection', (err) => {
  const message = err?.message || String(err);
  if (process.send) process.send({ type: 'error', message, stack: err?.stack }, () => process.exit(1));
  else process.exit(1);
});

let cancelResolve = null;
// Ніколи не резолвиться сама — тільки коли прийде IPC {type:'cancel'} від батька.
const cancelPromise = new Promise((resolve) => { cancelResolve = resolve; });

process.on('message', async (msg) => {
  if (msg?.type === 'cancel') { cancelResolve?.(); return; }
  if (msg?.type !== 'start') return;
  try {
    await runScan(msg.answers, {
      emit: (evt) => { process.send?.(evt); },
      manageStateServer: false,
      cancelPromise,
    });
  } catch (err) {
    if (process.send) process.send({ type: 'error', message: err.message, stack: err.stack }, () => process.exit(1));
    else process.exit(1);
  }
});
