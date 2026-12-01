// Smoke test: starts the *built* app (dist/) in a real Electron window and drives it.
//   npm run smoke            (builds first)
// On headless Linux: xvfb-run -a npx electron scripts/smoke.js --no-sandbox
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();

const win32 = process.platform === 'win32';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vyrnex-smoke-'));
const userData = path.join(root, 'userData');
const dir = path.join(root, 'project');
fs.mkdirSync(userData);
fs.mkdirSync(path.join(dir, '.vyrnex'), { recursive: true });
app.setPath('userData', userData);

const file = path.join(dir, 'hello.txt');
const jsonFile = path.join(dir, 'broken.json');
const jsFile = path.join(dir, 'run_me.js');
const pyFile = path.join(dir, 'run_me.py');
fs.writeFileSync(file, 'first line\nneedle in a haystack\n');
fs.writeFileSync(jsonFile, '{"a": }');
fs.writeFileSync(jsFile, "console.log('vyrnex-js-ok');\n");
fs.writeFileSync(pyFile, "print('vyrnex-py-ok')\n");
fs.writeFileSync(
  path.join(dir, '.vyrnex', 'run.json'),
  JSON.stringify({
    configurations: [
      {
        name: 'Say hi',
        command: win32 ? 'echo "config-$env:VYRNEX_TEST"' : 'echo "config-$VYRNEX_TEST"',
        env: { VYRNEX_TEST: 'envval' },
      },
    ],
  }),
);
// Pre-seed the shared settings file: open the project and preselect the config
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ folder: dir, run: { selected: 'Say hi' } }));

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hasPython = spawnSync(win32 ? 'python' : 'python3', ['--version']).status === 0;

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message) => {
    if (level >= 2) console.log('[renderer error]', message);
  });
  win.webContents.once('did-finish-load', () => setTimeout(() => run(win), 2500));
});

require('../dist/electron/main/main.js');

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const action = (a) => win.webContents.send('menu:action', a);
  const screen = () => js(`document.querySelector('.term-instance.active .xterm-rows')?.textContent ?? ''`);
  try {
    check('preload API exposed', await js(`typeof window.api === 'object' && typeof window.api.termCreate === 'function'`));
    check('project folder restored from shared settings', (await js(`document.getElementById('st-folder').textContent`)) === dir);
    check('run configuration loaded from .vyrnex/run.json', (await js(`document.getElementById('run-config').textContent`)) === 'Say hi');

    action('new-file');
    await sleep(300);
    check('new file opens a tab', await js(`document.querySelectorAll('.tab').length === 1`));

    action('command-palette');
    await sleep(300);
    const items = await js(`document.querySelectorAll('.palette-item').length`);
    check('command palette opens and lists commands', (await js(`!document.getElementById('palette').hidden`)) && items > 10, `(${items} items)`);
    await js(`document.getElementById('palette-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(200);
    check('palette closes with Escape', await js(`document.getElementById('palette').hidden`));

    win.webContents.send('app:open-paths', [jsFile]);
    await sleep(600);
    check('open file by path replaces the empty untitled tab', await js(`document.title.startsWith('run_me.js') && document.querySelectorAll('.tab').length === 1`));
    check('Monaco renders text', await js(`!!document.querySelector('.monaco-editor .view-lines')`));

    win.webContents.send('app:open-paths', [jsonFile]);
    await sleep(3000);
    check('JSON worker runs from file:// (error squiggle shown)', await js(`!!document.querySelector('.squiggly-error')`));

    win.webContents.send('app:open-paths', [jsFile]);
    await sleep(400);

    // --- Run configurations -------------------------------------------------------------
    action('run');
    await sleep(3500);
    const s1 = await screen();
    check('run: selected configuration runs with env var', s1.includes('config-envval'), `(${JSON.stringify(s1.trim().slice(-60))})`);
    check('run: terminal tab is titled after the configuration', await js(`document.querySelector('.term-tab.active')?.textContent.includes('Say hi')`));

    action('select-run-config');
    await sleep(300);
    await js(`document.querySelector('.palette-item').click()`); // "Current File"
    await sleep(300);
    check('run: switch back to "Current File"', (await js(`document.getElementById('run-config').textContent`)) === 'Current File');

    action('run');
    await sleep(3500);
    const s2 = await screen();
    check('run: current .js file runs with node', s2.includes('vyrnex-js-ok'), `(${JSON.stringify(s2.trim().slice(-60))})`);
    check('run: only one run terminal is kept', await js(`document.querySelectorAll('.term-tab').length === 1`));

    if (hasPython) {
      win.webContents.send('app:open-paths', [pyFile]);
      await sleep(500);
      action('run');
      await sleep(3500);
      const s3 = await screen();
      check('run: current .py file runs with python', s3.includes('vyrnex-py-ok'), `(${JSON.stringify(s3.trim().slice(-60))})`);
    } else {
      console.log('SKIP  run: python not installed');
    }

    action('stop-run');
    await sleep(300);
    check('stop sends Ctrl+C first', (await js(`document.getElementById('st-msg').textContent`)).includes('Ctrl+C'));

    action('add-run-config');
    await sleep(300);
    const templates = await js(`document.querySelectorAll('.palette-item').length`);
    check('add configuration lists templates', templates > 15, `(${templates})`);
    await js(`document.querySelector('.palette-item').click()`);
    await sleep(1500);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, '.vyrnex', 'run.json'), 'utf-8'));
    check('add configuration appends to run.json', saved.configurations.length === 2 && saved.configurations[1].name.startsWith('Python'), `(${saved.configurations.map((c) => c.name).join(', ')})`);
    check('new configuration is selected', (await js(`document.getElementById('run-config').textContent`)).startsWith('Python'));

    // --- Terminal -----------------------------------------------------------------------
    action('new-terminal');
    await sleep(3000);
    const prompt = await screen();
    check('new terminal starts in the project directory', prompt.includes(path.basename(dir)), `(${JSON.stringify(prompt.trim().slice(0, 70))})`);

    // --- File API -----------------------------------------------------------------------
    const found = await js(`window.api.searchInFiles(${JSON.stringify(dir)}, 'need\\\\w+', { matchCase: false, regex: true })`);
    check('search in files (regex)', found.ok && found.matches.length === 1 && found.matches[0].line === 2);
    const listed = await js(`window.api.listFiles(${JSON.stringify(dir)})`);
    check('list files', listed.ok && listed.files.length >= 5);

    const newFile = path.join(dir, 'created.txt');
    check('create file', (await js(`window.api.createFile(${JSON.stringify(newFile)})`)).ok);
    check('create file refuses to overwrite', !(await js(`window.api.createFile(${JSON.stringify(newFile)})`)).ok);
    const renamed = path.join(dir, 'renamed.txt');
    check('rename file', (await js(`window.api.renamePath(${JSON.stringify(newFile)}, ${JSON.stringify(renamed)})`)).ok && fs.existsSync(renamed));

    const cp = path.join(dir, 'latin.txt');
    const saveRes = await js(`window.api.saveFile(${JSON.stringify(cp)}, 'ä€', 'windows1252')`);
    check('save as Windows-1252', saveRes.ok && [...fs.readFileSync(cp)].join() === '228,128');
    const readRes = await js(`window.api.readFile(${JSON.stringify(cp)})`);
    check('read detects Windows-1252', readRes.ok && readRes.file.encoding === 'windows1252' && readRes.file.content === 'ä€');

    const found2 = await js(`window.api.findExecutable(['definitely-not-installed-xyz', 'node'])`);
    check('findExecutable skips missing programs', found2 === 'node');

    // --- Settings & logging ---------------------------------------------------------------
    await js(`window.api.log('warn', 'smoke-log-line')`);
    await sleep(600); // settings are written after a short debounce
    const settings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf-8'));
    check('settings persisted by the main process', settings.folder === dir && settings.run?.selected?.startsWith('Python'));
    const log = fs.readFileSync(path.join(userData, 'logs', 'main.log'), 'utf-8');
    check('renderer messages are written to the log file', log.includes('smoke-log-line') && log.includes('Starting Vyrnex Studio'));
  } catch (err) {
    check('no exception during test', false, String(err));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
    app.exit(failures ? 1 : 0);
  }
}

setTimeout(() => {
  console.log('FAIL  timeout');
  app.exit(2);
}, 150000);
