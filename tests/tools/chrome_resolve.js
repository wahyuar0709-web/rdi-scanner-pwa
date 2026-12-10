/* Cross-platform Chrome/Chromium resolver untuk suite L2 & tools CDP.
 * Mendukung Windows (Chrome terpasang standar), CHROME_PATH override,
 * dan Linux/macOS (Playwright Chromium headless shell / Chromium sistem). */
const fs = require('fs');
const path = require('path');

const WIN_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
];

const UNIX_CANDIDATES = [
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];

function resolveChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const list = process.platform === 'win32'
    ? WIN_CANDIDATES.concat(UNIX_CANDIDATES)
    : UNIX_CANDIDATES.concat(WIN_CANDIDATES);
  for (const p of list) {
    if (p && fs.existsSync(p)) return p;
  }
  return process.platform === 'win32' ? WIN_CANDIDATES[0] : 'chromium';
}

function chromeArgs(baseArgs) {
  const args = Array.isArray(baseArgs) ? baseArgs.slice() : [];
  if (process.platform !== 'win32') {
    if (!args.includes('--no-sandbox')) args.unshift('--no-sandbox');
    if (!args.includes('--disable-dev-shm-usage')) args.unshift('--disable-dev-shm-usage');
  }
  return args;
}

module.exports = { resolveChrome, chromeArgs };
