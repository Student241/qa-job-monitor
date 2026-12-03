/**
 * Завантажує облікові дані з login/credentials.json
 * Якщо файл не існує — створює шаблон і повертає null.
 */
const fs   = require('fs');
const path = require('path');

const LOGIN_DIR  = path.join(__dirname, '..', 'login');
const CREDS_FILE = path.join(LOGIN_DIR, 'credentials.json');

const TEMPLATE = {
  djinni: {
    email:    "YOUR_EMAIL@example.com",
    password: "YOUR_PASSWORD",
    _comment: "Реєстрація на https://djinni.co — безкоштовна. Логін потрібен для перегляду зарплат і деталей вакансій."
  },
  linkedin: {
    email:    "YOUR_EMAIL@example.com",
    password: "YOUR_PASSWORD",
    _comment: "LinkedIn — логін потрібен для перегляду вакансій. Cookies зберігаються між запусками у login/linkedin-cookies.json."
  },
  dou: {
    email:    "YOUR_EMAIL@example.com",
    password: "YOUR_PASSWORD",
    _comment: "DOU.ua — вакансії видно без логіну, тому це поле опціональне."
  }
};

function ensureTemplate() {
  if (!fs.existsSync(LOGIN_DIR)) fs.mkdirSync(LOGIN_DIR, { recursive: true });

  // .gitignore щоб не закомітити паролі
  const gitignore = path.join(LOGIN_DIR, '.gitignore');
  if (!fs.existsSync(gitignore)) {
    fs.writeFileSync(gitignore, '*\n!.gitignore\n', 'utf8');
  }

  if (!fs.existsSync(CREDS_FILE)) {
    fs.writeFileSync(CREDS_FILE, JSON.stringify(TEMPLATE, null, 2), 'utf8');
    console.log('\n⚠️  Створено шаблон: login/credentials.json');
    console.log('   Заповни email та password і запусти знову.\n');
    return null;
  }
  return null; // файл вже є — не перезаписуємо
}

function loadCredentials() {
  ensureTemplate();

  if (!fs.existsSync(CREDS_FILE)) return {};

  try {
    const raw   = fs.readFileSync(CREDS_FILE, 'utf8');
    const creds = JSON.parse(raw);

    // Перевіряємо чи замінено плейсхолдери
    const result = {};
    for (const [site, data] of Object.entries(creds)) {
      if (data.email && !data.email.includes('YOUR_EMAIL') &&
          data.password && !data.password.includes('YOUR_PASSWORD')) {
        result[site] = { email: data.email, password: data.password };
      }
    }
    return result;
  } catch (err) {
    console.error('credentials.json — помилка парсингу:', err.message);
    return {};
  }
}

module.exports = { loadCredentials, CREDS_FILE };
