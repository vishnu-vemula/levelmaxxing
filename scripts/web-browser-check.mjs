import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = join(root, 'web');
const require = createRequire(new URL('../web/package.json', import.meta.url));
const host = 'http://127.0.0.1:5174';
const scratch = await mkdtemp(join(tmpdir(), 'levelmaxing-web-'));
const primary = randomBytes(32).toString('hex');
const secondary = randomBytes(32).toString('hex');
const operator = randomBytes(32).toString('hex');
const chrome = process.env.CHROME_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' :
  process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const children = [];
let socket;
let dev;

async function startWebFixture() {
  const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
  await writeFile(join(scratch, '.env'), [
    'VITE_FIREBASE_API_KEY=fixture',
    'VITE_FIREBASE_PROJECT_ID=fixture-project',
    'VITE_FIREBASE_APP_ID=fixture-app',
  ].join('\n'));
  const fixtureId = '\0levelmaxing-browser-fixture';
  dev = await createServer({
    root: web,
    envDir: scratch,
    plugins: [{
      name: 'participant-browser-fixture',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === './firebase.ts' && importer?.endsWith('/src/features/session/index.tsx')) return fixtureId;
      },
      load(id) {
        if (id !== fixtureId) return;
        return `export function firebaseIdentity() {
          let listener;
          let googleAttempts = 0;
          const primary = ${JSON.stringify(primary)};
          const credentials = new Map([
            ['participant@example.test', primary],
            ['operator@example.test', ${JSON.stringify(operator)}],
          ]);
          return {
            observe(callback) { listener = callback; callback(null); return () => { listener = undefined; }; },
            async authenticate(email, password) {
              if (!credentials.has(email) || credentials.get(email) !== password) throw { code: 'auth/invalid-credential' };
              listener?.({ token: async () => password, confirm: { method: 'password', async run(value) {
                if (value !== password) throw { code: 'auth/invalid-credential' };
              } } });
            },
            async authenticateWithGoogle() {
              if (++googleAttempts === 1) throw { code: 'auth/popup-closed-by-user' };
              listener?.({ token: async () => ${JSON.stringify(secondary)}, confirm: { method: 'google', async run() {} } });
            },
            async reset() {},
            async signOut() { listener?.(null); },
          };
        }`;
      },
    }],
  });
  await dev.listen();
}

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
      if (failed || child.exitCode !== null || child.signalCode !== null) throw new Error('A test process stopped. Check the executable and free ports 4321 and 5174.');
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
  const browser = launch(chrome, ['--headless=new', '--disable-gpu', '--disable-crash-reporter', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], root);
  let endpoint;
  await until(async () => {
    browser.ready('');
    try {
      const port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
      if (port > 0) { endpoint = 'http://127.0.0.1:' + port; return true; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return false;
  }, 'Chromium DevTools', 45_000);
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
  await startWebFixture();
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
  async function finishSetup(name) {
    await submit({ name, goal: 'Get stronger', experience: 'Beginner' }, 'Continue');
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
    await see('Synced');
  }
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: host });
  await see('Welcome back');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Development access token')), false);
  await submit({ email: 'participant@example.test', password: 'wrong-password' }, 'Sign in');
  await see('Check your email and password');
  await submit({ email: 'operator@example.test', password: operator }, 'Sign in');
  await see('could not open a participant account');
  await press('Use another account');
  await submit({ email: 'participant@example.test', password: primary }, 'Sign in');
  await see('What are you working toward?');
  await finishSetup('Synthetic Participant');
  await see('Ready to train?');

  await pageRoute('#training', 'Create a program');
  await press('Dumbbell full body');
  await press('Save program');
  await press('Start Full Body A');
  await press('Log Goblet squat set');
  await see('1 of 3 planned sets');
  await press('Finish workout');
  await see('Completed workouts');
  await see('1 logged sets');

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
  await submit({ password: primary }, 'Prepare export');
  await see('Download JSON page 1');

  await page.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: false });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'dark');

  await page.send('Page.reload');
  await see('Welcome back');
  await submit({ email: 'participant@example.test', password: primary }, 'Sign in');
  await see('Export account data');
  await pageRoute('#settings', 'Your profile');
  assert.equal(await page.evaluate(() => document.querySelector('input[name=name]')?.value), 'Synthetic Participant');
  await press('Sign out');
  await see('Welcome back');
  await press('Continue with Google');
  await see('The Google sign-in window closed');
  await press('Continue with Google');
  await see('What are you working toward?');
  assert.equal(await page.evaluate(() => document.querySelector('input[name=name]')?.value), '');
  await finishSetup('Synthetic Google Participant');
  await pageRoute('#export', 'Prepare a private export');
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('input[name=password]'))), false);
  await press('Confirm with Google');
  await see('Download JSON page 1');
  assert.deepEqual(page.exceptions, []);
  console.log('Participant browser check passed: sign-in, role denial, setup, training, nutrition, library, recipes, groceries, check-in, weight, archive, export, narrow dark layout, reload and account isolation.');
} finally {
  socket?.close();
  await Promise.all([dev?.close(), ...children.map(stop)]);
  await rm(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
