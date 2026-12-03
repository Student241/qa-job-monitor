'use strict';
/**
 * utils/notifications.js
 * Відправка сповіщень через Telegram (пряме HTTPS до Bot API, без залежностей)
 * і Email (nodemailer, SMTP).
 */
const https = require('https');
const nodemailer = require('nodemailer');
const notifyConfig = require('./notifyConfig');
const logger = require('./logger');

function telegramRequest(botToken, method, params) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(params);
    const req = https.request({
      hostname: 'api.telegram.org',
      path: `/bot${botToken}/${method}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 15000,
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (!json.ok) reject(new Error(json.description || 'Telegram API error'));
          else resolve(json.result);
        } catch (err) { reject(err); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.write(body);
    req.end();
  });
}

/**
 * @param {string} text
 * @param {object} [cfgOverride] — {botToken, chatId}. Без нього бере збережений
 *   конфіг (і перевіряє .enabled) — production-шлях через notifyAll(). З ним —
 *   тестовий шлях: перевіряє те, що зараз у формі, навіть якщо ще не збережено.
 */
async function sendTelegram(text, cfgOverride) {
  const cfg = cfgOverride || notifyConfig.load().telegram;
  if (!cfgOverride && !cfg.enabled) return { ok: false, error: 'Telegram вимкнено в налаштуваннях' };
  if (!cfg.botToken || !cfg.chatId) {
    return { ok: false, error: 'Telegram не налаштовано (botToken/chatId)' };
  }
  try {
    await telegramRequest(cfg.botToken, 'sendMessage', {
      chat_id: cfg.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true,
    });
    return { ok: true };
  } catch (err) {
    logger.error('notifications', 'Telegram send failed', { error: err.message });
    return { ok: false, error: err.message };
  }
}

/**
 * Визначає chat_id автоматично — читає останні повідомлення, надіслані боту.
 * Користувач має спершу написати боту будь-що (напр. /start).
 */
async function detectTelegramChatId(botToken) {
  try {
    const updates = await telegramRequest(botToken, 'getUpdates', {});
    if (!updates?.length) return { ok: false, error: 'Немає повідомлень — напиши щось своєму боту в Telegram і спробуй ще раз' };
    const last = updates[updates.length - 1];
    const chatId = last.message?.chat?.id || last.channel_post?.chat?.id;
    if (!chatId) return { ok: false, error: 'Не вдалося знайти chat_id в останньому повідомленні' };
    return { ok: true, chatId: String(chatId) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function sendEmail(subject, html, cfgOverride) {
  const cfg = cfgOverride || notifyConfig.load().email;
  if (!cfgOverride && !cfg.enabled) return { ok: false, error: 'Email вимкнено в налаштуваннях' };
  if (!cfg.smtpUser || !cfg.smtpPass || !cfg.toAddress) {
    return { ok: false, error: 'Email не налаштовано (smtpUser/smtpPass/toAddress)' };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpPort === 465,
      auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
    });
    await transporter.sendMail({
      from: cfg.smtpUser, to: cfg.toAddress, subject, html,
    });
    return { ok: true };
  } catch (err) {
    logger.error('notifications', 'Email send failed', { error: err.message });
    return { ok: false, error: err.message };
  }
}

/** Надсилає в усі увімкнені канали одразу. Повертає результат по кожному. */
async function notifyAll({ subject, text, html }) {
  const { telegram, email } = notifyConfig.load();
  const results = {};
  if (telegram.enabled) results.telegram = await sendTelegram(text);
  if (email.enabled)    results.email    = await sendEmail(subject, html || `<pre>${text}</pre>`);
  return results;
}

module.exports = { sendTelegram, sendEmail, detectTelegramChatId, notifyAll };
