import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = join(root, 'web');
const require = createRequire(new URL('../web/package.json', import.meta.url));
const vite = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const host = 'http://127.0.0.1:5174';
const scratch = await mkdtemp(join(tmpdir(), 'levelmaxing-web-'));
const primary = randomBytes(32).toString('hex');
const secondary = randomBytes(32).toString('hex');
const operator = randomBytes(32).toString('hex');
const chrome = process.env.CHROME_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' :
  process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const children = [];
let socket;

function launch(bin, args, cwd, config = {}) {
  const child = spawn(bin, args, { cwd, env: { ...process.env, ...config }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  let output = '';
  let failed = false;
  child.on('error', () => { failed = true; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output = (output + data).slice(-4000); });
  return {
    child,
    ready(expected) {
      if (failed || child.exitCode !== null) throw new Error('A test process could not start. Check the executable and free ports 4321 and 5174.');
      return output.includes(expected);
    },
  };
}
async function until(check, description, milliseconds = 10_000) {
  const end = Date.now() + milliseconds;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(75);
  }
  throw new Error('Timed out waiting for ' + description + '.');
}
async function devTools(profile) {
  const browser = launch(chrome, ['--headless=new', '--disable-gpu', '--disable-crash-reporter', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], root);
  let endpoint;
  await until(async () => {
    browser.ready('');
    try {
      const port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
      if (port > 0) { endpoint = 'http://127.0.0.1:' + port; return true; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return false;
  }, 'Chromium DevTools');
  const target = await fetch(endpoint + '/json/new?about:blank', { method: 'PUT', signal: AbortSignal.timeout(3000) }).then(result => result.json());
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await Promise.race([once(socket, 'open'), once(socket, 'error').then(() => { throw new Error('Chromium DevTools connection failed.'); }),
    delay(3000).then(() => { throw new Error('Chromium DevTools connection timed out.'); })]);
  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
    const handler = pending.get(message.id);
    if (!handler) return;
    pending.delete(message.id);
    clearTimeout(handler.timeout);
    if (message.error) handler.reject(new Error('Chromium rejected a test command.'));
    else handler.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Browser check timed out in ' + method));
    }, 4000);
    pending.set(id, { timeout, resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  async function evaluate(callback, ...args) {
    const result = await send('Runtime.evaluate', {
      expression: '(' + callback + ')(...'+ JSON.stringify(args) + ')', awaitPromise: true, returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error('A browser test step could not complete.');
    return result.result.value;
  }
  return { send, evaluate, exceptions };
}
async function stop(child) {
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    const closed = once(child, 'close').catch(() => {});
    child.kill();
    await closed;
  }
}

try {
  const api = launch(process.execPath, ['backend/src/node.ts'], root, {
    LEVELMAXING_MODE: 'local', LEVELMAXING_PORT: '4321', LEVELMAXING_ALLOWED_ORIGIN: host,
    LEVELMAXING_LOCAL_TOKEN: primary, LEVELMAXING_LOCAL_SECOND_TOKEN: secondary, LEVELMAXING_LOCAL_OPERATOR_TOKEN: operator,
  });
  await until(() => api.ready('api.listening'), 'the local API');
  const dev = launch(process.execPath, [vite], web, { VITE_LEVELMAXING_AUTH_MODE: 'local' });
  await until(() => dev.ready(host), 'the Vite listener');
  try {
    const live = await fetch(host + '/api/healthz', { signal: AbortSignal.timeout(3000) });
    assert.deepEqual(await live.json(), { status: 'ok' });
  } catch (error) {
    throw new Error('The browser harness could not reach the local API through Vite. Check loopback TCP access.', { cause: error });
  }
  const page = await devTools(join(scratch, 'chrome'));
  const see = title => until(() => page.evaluate(value => document.body?.innerText.includes(value), title), title);
  async function press(label) {
    await until(() => page.evaluate(value => {
      const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === value && !item.matches(':disabled') && item.getClientRects().length > 0);
      if (!button) return false;
      button.click();
      return true;
    }, label), 'the ' + label + ' button');
  }
  async function submit(values, buttonLabel) {
    await until(() => page.evaluate((fields, label) => {
      const button = [...document.querySelectorAll('button[type=submit]')].find(item => item.textContent.trim() === label && !item.matches(':disabled') && item.getClientRects().length > 0);
      if (!button?.form) return false;
      for (const [name, value] of Object.entries(fields)) {
        const input = button.form.elements.namedItem(name);
        if (!input) throw new Error('Form field unavailable');
        if (typeof value === 'boolean') input.checked = value;
        else input.value = value;
      }
      if (!button.form.checkValidity()) throw new Error('Fixture form is invalid');
      button.form.requestSubmit(button);
      return true;
    }, values, buttonLabel), 'the ' + buttonLabel + ' form');
  }
  const pageRoute = async (hash, title) => {
    await page.evaluate(route => { location.hash = route; }, hash);
    await see(title);
  };
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: host });
  await see('Development access token');
  await submit({ password: operator }, 'Sign in');
  await see('could not open a participant account');
  await press('Use another account');
  await submit({ password: primary }, 'Sign in');
  await see('What are you working toward?');
  await submit({ name: 'Synthetic Participant', goal: 'Get stronger', experience: 'Beginner' }, 'Continue');
  await see('How will you train?');
  await page.evaluate(() => {
    document.querySelector('input[name=equipment][value=Dumbbells]').checked = true;
    document.querySelector('input[name=weekdays][value=Mon]').checked = true;
  });
  await submit({ minutes: '45' }, 'Continue');
  await see('Which muscles matter most?');
  await press('Continue');
  await see('Set a starting target');
  await submit({ calories: '2000', units: 'kg' }, 'Finish setup');
  await see('Ready to train?');
  await see('Synced');

  await pageRoute('#training', 'Create a program');
  await press('Dumbbell full body');
  await press('Save program');
  await press('Start Full Body A');
  await press('Log Goblet squat set');
  await press('Finish workout');
  await see('Completed workouts');

  await pageRoute('#nutrition', 'Daily totals');
  await press('Manual entry');
  await submit({ name: 'Fixture lunch', calories: '300', protein: '25', carbs: '30', fat: '10', meal: 'Lunch' }, 'Review food');
  await press('Save food');
  await see('Edit Fixture lunch');
  await see('Synced');

  await pageRoute('#progress', 'Log a weigh-in');
  await submit({ weight: '80.125' }, 'Save weight');
  await see('80.125 kg');
  await see('Synced');

  await pageRoute('#archive?kind=meals', 'Active history');
  await press('Archive Fixture lunch');
  await press('Archive record');
  await press('Restore Fixture lunch');
  await press('Restore record');
  await see('No archived records');

  await pageRoute('#recipes', 'Create a recipe');
  await press('+ New recipe');
  await see('Ingredient 1');
  const prefix = await page.evaluate(() => document.querySelector('fieldset.editor-row input[name$="-name"]')?.name.slice(0, -4));
  assert.ok(prefix);
  await submit({ name: 'Fixture porridge', servings: '2', [prefix + 'name']: 'Fixture oats',
    [prefix + 'amount']: '100 g', [prefix + 'calories']: '400', [prefix + 'protein']: '20',
    [prefix + 'carbs']: '60', [prefix + 'fat']: '8' }, 'Save recipe');
  await until(() => page.evaluate(() => {
    const portion = [...document.querySelectorAll('a')].find(link => link.textContent.trim() === 'Log a portion');
    if (!portion) return false;
    portion.click();
    return true;
  }), 'the saved recipe portion link');
  await see('Log Fixture porridge');
  await submit({ quantity: '1' }, 'Review food');
  await press('Save food');
  await see('Edit Fixture porridge');
  await see('200 kcal');

  await pageRoute('#groceries', 'Shopping list');
  await submit({ name: 'Fixture apples', amount: '2', price: '30.50', store: 'Fixture shop' }, 'Add item');
  await see('30.50 at Fixture shop');
  await press('Mark picked up');
  await see('1 of 1 picked up');

  await pageRoute('#library', 'Browse guides');
  await press('Read Build a reliable training log');
  await see('Keep a recognizable name for the exercise');
  await press('Bookmark guide');
  await see('Remove bookmark');
  await press('Bookmarked guides');
  await press('Build a reliable training log');

  await pageRoute('#check-in', 'Past check-ins');
  await submit({ sleep: '7.5', note: 'Synthetic note' }, 'Save check-in');
  await see('7.5 h sleep');
  await pageRoute('#coach', 'Daily review');
  await see('sleep 7.5 h');
  await see('Synced');
  await pageRoute('#export', 'Prepare a private export');
  await press('Prepare export');
  await see('Download JSON page 1');

  await page.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: false });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'dark');

  await page.send('Page.reload');
  await see('Development access token');
  await submit({ password: primary }, 'Sign in');
  await see('Export account data');
  await pageRoute('#settings', 'Your profile');
  assert.equal(await page.evaluate(() => document.querySelector('input[name=name]')?.value), 'Synthetic Participant');
  await press('Sign out');
  await see('Development access token');
  await submit({ password: secondary }, 'Sign in');
  await see('What are you working toward?');
  assert.equal(await page.evaluate(() => document.querySelector('input[name=name]')?.value), '');
  assert.deepEqual(page.exceptions, []);
  console.log('Participant browser check passed: sign-in, role denial, setup, training, nutrition, library, recipes, groceries, check-in, weight, archive, export, narrow dark layout, reload and account isolation.');
} finally {
  socket?.close();
  await Promise.all(children.map(stop));
  await rm(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
