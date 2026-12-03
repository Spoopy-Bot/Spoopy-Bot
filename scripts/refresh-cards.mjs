import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const owner = 'Spoopy-Bot';
const assets = new URL('../assets/', import.meta.url);
const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const number = new Intl.NumberFormat('en-US');

async function request(url, headers = {}) {
  const result = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!result.ok) throw new Error('GitHub returned HTTP ' + result.status);
  return result;
}

function readCalendar(html) {
  const tips = new Map(Array.from(html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>\s*(No|[\d,]+) contributions? on\b/gi),
    ([, id, value]) => [id, value === 'No' ? 0 : Number(value.replaceAll(',', ''))]));
  const rows = Array.from(html.matchAll(/<td\b[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*\bid="([^"]+)"/g),
    ([, date, id]) => ({ date, count: tips.get(id) })).sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length < 360 || rows.length > 380 || new Set(rows.map(({ date }) => date)).size !== rows.length ||
      rows.some(({ count }) => !Number.isSafeInteger(count))) {
    throw new Error('GitHub calendar data is incomplete or its markup changed');
  }
  return rows;
}

function card(title, description, height, content) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="' + height + '" viewBox="0 0 700 ' + height + '" role="img" aria-labelledby="title desc">\n' +
    '<title id="title">' + escape(title) + '</title><desc id="desc">' + escape(description) + '</desc>\n' +
    '<defs><linearGradient id="surface" x2="0" y2="1"><stop stop-color="#141a22"/><stop offset="1" stop-color="#0d1117"/></linearGradient><linearGradient id="trend-fill" x2="0" y2="1"><stop stop-color="#f0f6fc" stop-opacity=".22"/><stop offset="1" stop-color="#f0f6fc" stop-opacity="0"/></linearGradient></defs><rect x=".5" y=".5" width="699" height="' + (height - 1) + '" rx="17" fill="url(#surface)" stroke="#30363d"/>\n' +
    '<g font-family="Segoe UI, sans-serif" fill="#f0f6fc">' + content + '</g></svg>\n';
}

function activityCard(rows, year) {
  const months = Array(12).fill(null);
  let total = 0;
  let activeDays = 0;
  let busiest = 0;
  let streak = 0;
  let longest = 0;
  for (const { date, count } of rows) {
    const month = Number(date.slice(5, 7)) - 1;
    months[month] = (months[month] ?? 0) + count;
    total += count;
    busiest = Math.max(busiest, count);
    if (count > 0) {
      activeDays++;
      streak++;
      longest = Math.max(longest, streak);
    } else {
      streak = 0;
    }
  }

  const elapsed = months.filter((count) => count !== null);
  const interval = Math.max(10, Math.ceil(Math.max(...elapsed) / 150) * 50);
  const x = (month) => 58 + month * 607 / 11;
  const y = (count) => 295 - count * 121 / (interval * 3);
  const points = elapsed.map((count, i) => x(i).toFixed(2) + ',' + y(count).toFixed(2)).join(' ');
  const lastX = x(elapsed.length - 1);
  const grid = Array.from({ length: 4 }, (_, i) => {
    const value = i * interval;
    return '<path d="M58 ' + y(value) + 'H665" stroke="#30363d"/>' +
      '<text x="48" y="' + (y(value) + 4) + '" text-anchor="end">' + number.format(value) + '</text>';
  }).join('');
  const monthName = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
  const labels = Array.from({ length: 12 }, (_, i) => i % 2 === 0 || i === 11
    ? '<text x="' + x(i) + '" y="319" text-anchor="middle">' +
      monthName.format(new Date(Date.UTC(Number(year), i, 1))) + '</text>' : '').join('');
  const stats = [
    ['Contributions', number.format(total)],
    ['Active days', number.format(activeDays)],
    ['Busiest day', number.format(busiest)],
    ['Longest streak', number.format(longest) + (longest === 1 ? ' day' : ' days')],
  ];
  const summary = stats.map(([label, value], i) => {
    const left = 25 + i * 165;
    return '<rect x="' + left + '" y="53" width="155" height="72" rx="10" fill="#0d1117" stroke="#30363d"/>' +
      '<text x="' + (left + 13) + '" y="84" font-size="23" font-weight="700">' + value + '</text>' +
      '<text x="' + (left + 13) + '" y="106" font-size="13" fill="#9da7b3">' + label + '</text>';
  }).join('');
  const description = 'Calendar year ' + year + '. Includes anonymized private activity. ' +
    stats.map(([label, value]) => label + ': ' + value).join('; ') + '. Monthly contributions: ' +
    elapsed.map((count, i) => monthName.format(new Date(Date.UTC(Number(year), i, 1))) + ' ' + count).join(', ') + '.';
  const svg = card('GitHub activity', description, 341,
    '<text x="25" y="33" font-size="19" font-weight="700">GitHub activity</text>' +
    '<text x="670" y="33" text-anchor="end" font-size="13" fill="#9da7b3">' + year + ' · year to date</text>' +
    summary +
    '<text x="25" y="153" font-size="13" fill="#9da7b3">Contributions by month</text>' +
    '<g font-size="12" fill="#9da7b3">' + grid + labels + '</g>' +
    '<polygon points="58,295 ' + points + ' ' + lastX + ',295" fill="url(#trend-fill)"/>' +
    '<polyline points="' + points + '" fill="none" stroke="#f0f6fc" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
    '<circle cx="' + lastX + '" cy="' + y(elapsed.at(-1)) + '" r="4" fill="#f0f6fc"/>');
  return { svg, total, activeDays, busiest, longest, date: rows.at(-1).date };
}

async function languageCard(token) {
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
  const api = 'https://api.github.com';
  const repositories = [];
  for (let page = 1; ; page++) {
    const result = await (await request(api + '/user/repos?affiliation=owner&per_page=100&page=' + page, headers)).json();
    repositories.push(...result.filter((repo) => repo.owner.login.toLowerCase() === owner.toLowerCase() && !repo.fork));
    if (result.length < 100) break;
  }
  const counts = new Map();
  let privateWithLanguages = 0;
  let repositoriesWithLanguages = 0;
  for (const repo of repositories) {
    const languages = await (await request(api + '/repos/' + owner + '/' + encodeURIComponent(repo.name) + '/languages', headers)).json();
    const detected = Object.entries(languages).filter(([, bytes]) => Number.isSafeInteger(bytes) && bytes > 0);
    if (!detected.length) continue;
    repositoriesWithLanguages++;
    if (repo.private) privateWithLanguages++;
    for (const [name, bytes] of detected) {
      counts.set(name, (counts.get(name) ?? 0) + bytes);
    }
  }
  if (!privateWithLanguages || !counts.size) throw new Error('Private language totals are unavailable');
  const catalog = await (await request('https://raw.githubusercontent.com/github-linguist/linguist/main/lib/linguist/languages.yml')).text();
  const colors = new Map();
  let name = '';
  for (const line of catalog.split('\n')) {
    const entry = line.match(/^([^\s#].*):\s*$/);
    const color = line.match(/^  color:\s*['"]?(#[0-9a-f]{6})/i);
    if (entry) name = entry[1].replace(/^['"]|['"]$/g, '');
    if (color) colors.set(name, color[1]);
  }
  const ordered = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const entries = ordered.slice(0, 7);
  if (ordered.length > 7) entries.push(['Other', ordered.slice(7).reduce((sum, [, bytes]) => sum + bytes, 0)]);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  const rounded = entries.map(([, bytes], i) => ({ i, value: Math.floor(bytes * 1000 / total), remainder: bytes * 1000 % total }));
  const missing = 1000 - rounded.reduce((sum, entry) => sum + entry.value, 0);
  for (const entry of [...rounded].sort((a, b) => b.remainder - a.remainder).slice(0, missing)) entry.value++;
  const percent = (i) => (rounded[i].value / 10).toFixed(1) + '%';
  const circumference = 2 * Math.PI * 84;
  let offset = 0;
  const content = entries.map(([language, bytes], i) => {
    const span = bytes / total * circumference;
    const color = colors.get(language) ?? '#8b949e';
    const sector = '<circle cx="176" cy="164" r="84" fill="none" stroke="' + color + '" stroke-width="33" ' +
      'stroke-dasharray="' + span + ' ' + circumference + '" stroke-dashoffset="' + (-offset) + '" transform="rotate(-90 176 164)"/>';
    offset += span;
    const y = 83 + 23 * i;
    return sector + '<circle cx="345" cy="' + (y - 5) + '" r="5" fill="' + color + '"/>' +
      '<text x="361" y="' + y + '" font-size="14">' + escape(language) + '</text>' +
      '<text x="670" y="' + y + '" text-anchor="end" font-size="14">' + percent(i) + '</text>';
  }).join('');
  return card('Code by language', repositoriesWithLanguages + ' repositories with detected languages. ' + entries.map(([language], i) => language + ': ' + percent(i)).join('; '), 291,
    '<text x="25" y="33" font-size="19" font-weight="700">Code by language</text>' +
    '<text x="670" y="33" text-anchor="end" font-size="12" fill="#9da7b3">Code bytes · ' + number.format(repositoriesWithLanguages) + ' repositories</text>' + content +
    '<text x="176" y="173" text-anchor="middle" font-size="29" font-weight="700">' + number.format(counts.size) + '</text><text x="176" y="195" text-anchor="middle" font-size="12" fill="#9da7b3">detected languages</text>');
}

const localCalendar = process.argv[2];
const today = new Date().toISOString().slice(0, 10);
const year = today.slice(0, 4);
const calendarUrl = 'https://github.com/users/' + owner + '/contributions?from=' + year + '-01-01&to=' + year + '-12-31';
const html = localCalendar
  ? await readFile(resolve(localCalendar), 'utf8')
  : await (await request(calendarUrl)).text();
const rows = readCalendar(html);
const yearRows = rows.filter(({ date }) => date.startsWith(year + '-') && date <= today);
if (yearRows[0]?.date !== year + '-01-01' || yearRows.at(-1)?.date !== today) {
  throw new Error('GitHub did not return the current calendar year through today');
}
const activity = activityCard(yearRows, year);
await writeFile(new URL('github-activity-overview.svg', assets), activity.svg);
if (process.env.PROFILE_LANGUAGE_TOKEN) {
  await writeFile(new URL('language-overview.svg', assets), await languageCard(process.env.PROFILE_LANGUAGE_TOKEN));
}
console.log('Activity: ' + activity.total + ' contributions, ' + activity.activeDays + ' active days, peak ' + activity.busiest + ', longest streak ' + activity.longest + ' days, through ' + activity.date);
