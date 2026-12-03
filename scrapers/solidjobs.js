'use strict';
/**
 * Скрапер Solid.jobs — читає RSS через HTTPS, без Playwright
 */
const https  = require('https');
const logger = require('../utils/logger');
const { parseSalary } = require('../utils/salary');
const { isTitleMatch } = require('../utils/qaFilter');

const SOURCE  = 'solidjobs';
const RSS_URL = 'https://solid.jobs/rss/job-offers';

const QA_CATEGORIES = new Set([
  'ManualTester', 'TestAutomationEngineer', 'OtherTester', 'QualityEngineering',
]);

function fetchRSS() {
  return new Promise((resolve, reject) => {
    https.get(RSS_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*',
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

module.exports = async function scrapeSolidJobs(page, opts = {}) {
  opts.onProgress?.('RSS feed...');
  logger.info(SOURCE, `Fetching RSS: ${RSS_URL}`);
  const jobs    = [];
  const titleKw = opts.titleMustMatch || null;
  try {
    const xmlText = await fetchRSS();
    logger.info(SOURCE, `RSS received: ${xmlText.length} bytes`);
    const items = parseRSS(xmlText);
    logger.info(SOURCE, `RSS parsed: ${items.length} total items`);

    let qaCount = 0;
    for (const item of items) {
      const isQACat = item.categories.some(c => QA_CATEGORIES.has(c));
      if (!isQACat && !isTitleMatch(item.title, titleKw)) continue;
      qaCount++;
      const salaryParsed = parseSalaryFromDesc(item.description);
      const coop         = detectCoop(item.description);
      const workType     = /remote|zdaln/i.test(item.title + item.description) ? 'remote' : 'onsite';
      jobs.push({
        source:        SOURCE,
        title:         item.title,
        url:           item.link.replace('/rss', ''),
        company:       item.company,
        country:       'Poland',
        location:      item.location || 'Poland',
        salary:        item.salaryRaw,
        salaryParsed,
        workType,
        cooperation:   coop,
        posted:        item.pubDate,
        expires:       '',
        technologies:  [],
        description:   item.description.slice(0, 300),
        requirements:  '',
        searchKeyword: item.categories.filter(c => QA_CATEGORIES.has(c)).join(', ') || 'QA',
        scrapedAt:     new Date().toISOString(),
      });
    }
    logger.info(SOURCE, `Total Solid.jobs QA jobs: ${qaCount}`);
  } catch (err) {
    logger.error(SOURCE, 'Error fetching RSS', { error: err.message });
  }
  return jobs;
};

function parseRSS(xml) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const raw = match[1];
    const title       = extractTag(raw, 'title');
    const link        = extractTag(raw, 'link');
    const description = extractTag(raw, 'description');
    const pubDate     = extractTag(raw, 'pubDate');
    const categories  = [...raw.matchAll(/<category>([^<]+)<\/category>/g)].map(m => m[1].trim());
    const lines = description.replace(/\n\n+/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
    let company = '', location = '', salaryRaw = '';
    if (lines.length > 0) {
      const parts = lines[0].split('•').map(p => p.trim());
      company = parts[0] || '';
      if (parts[1]) {
        const locParts = parts[1].split(',');
        location = locParts[locParts.length - 1]?.trim() || parts[1].trim();
      }
    }
    for (const line of lines.slice(1)) {
      if (/PLN|EUR|USD|\d+k/i.test(line)) { salaryRaw = line; break; }
    }
    items.push({ title, link, description, pubDate, categories, company, location, salaryRaw });
  }
  return items;
}

function extractTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`));
  return m ? m[1].trim() : '';
}

function parseSalaryFromDesc(desc) {
  const line = desc.split('\n').find(l => /PLN|EUR|USD|\d+k/i.test(l)) || '';
  const norm = line.replace(/(\d+\.?\d*)k/gi, (_, n) => String(Math.round(parseFloat(n) * 1000)));
  return parseSalary(norm || line);
}

function detectCoop(desc) {
  const d = (desc || '').toLowerCase();
  if (d.includes('b2b'))    return 'B2B';
  if (d.includes('brutto')) return 'UoP';
  return 'Full-time';
}
