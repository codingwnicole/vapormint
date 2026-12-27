const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { app, BrowserWindow } = require('electron');

const profile = mkdtempSync(join(tmpdir(), 'vapormint-retune-'));
const cache = mkdtempSync(join(process.cwd(), '.retune-fixture-cache-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);

async function exerciseRenderer() {
  const { defaultRecipe } = await import('/src/shared.ts');
  const { version } = (await import('/package.json')).default;
  const title = 'LongSyntheticClip'.repeat(25);
  const sourceAnalysis = {
    duration: 30, width: 640, height: 360, fps: 30, codec: 'h264', format: 'mp4',
    pixelFormat: 'yuv420p', bitDepth: 8, bitrate: 0, colorSpace: '', colorTransfer: '',
    hdr: 'SDR', scanType: 'Progressive', fieldOrder: '', variableFrameRate: false,
    qualitySummary: '',
  };
  const source = {
    id: 'source', sourcePath: 'synthetic.mp4', fileUrl: undefined, displayName: 'Synthetic',
    episodeLabel: '', progress: 0, finished: false, missing: false, sourceAnalysis,
  };
  const ids = ['first', 'second', 'third'];
  const clips = ids.map((id, index) => ({
    id, name: index === 0 ? title : id, sourceId: source.id, start: index, end: index + 1,
    // An edited recipe is eligible for manual batch retune but skips automatic startup tuning.
    recipe: { ...defaultRecipe(), denoise: 'Balanced' },
  }));
  const session = {
    version: 6, id: 'fixture', name: 'Synthetic fixture', sources: [source],
    clips, watchFolders: [], activeSourceId: source.id,
  };
  const calls = [];
  let failLast = false;
  let cancelled = 0;
  let failSubscription = false;
  const pending = [];
  const unsubscribe = () => () => {};
  window.cuttingFloor = {
    loadWorkspace: async () => ({
      session, projects: [],
      preferences: { onboardingComplete: true, lastUpdatedVersion: version },
    }),
    loadReelClips: async () => [],
    runtimeStatus: async () => ({}),
    saveSession: async () => {},
    checkForUpdates: async () => ({ status: 'current' }),
    onExportProgress: unsubscribe,
    onTaskProgress: unsubscribe,
    onWatchSources: unsubscribe,
    onUpdateProgress: unsubscribe,
    onPreviewTuneProgress: () => {
      if (failSubscription) throw new Error('Synthetic batch setup failure');
      return unsubscribe();
    },
    cancelTune: async () => { cancelled++; },
    tunePreview: ({ clip }) => new Promise((resolve, reject) => {
      calls.push(clip.id);
      pending.push(() => {
        if (failLast && clip.id === 'third') reject(new Error('Synthetic preview failure'));
        else resolve({ combPixels: 0, distinctLumaLevels: 256, neighborDiff: 0 });
      });
    }),
  };
  const until = async (predicate) => {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for renderer: ' + calls.join(','));
  };
  const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent === label);
  await import('/src/renderer.tsx');
  (await until(() => button('Process clips'))).click();
  const buttons = () => [...document.querySelectorAll('.process-header-export, .export-row button.primary')];
  const footer = document.querySelector('.app-statusbar [role="status"]');
  const batchText = (current) => `Now tuning clip ${current} of 3`;
  const explanation = 'You can export when this batch finishes.';
  const check = (condition, message) => { if (!condition) throw new Error(message); };

  for (const fail of [false, true]) {
    failLast = fail;
    const retune = await until(() => button('Re-tune 3 unfinished clips'));
    retune.click();
    retune.click();
    for (const [index, id] of ids.entries()) {
      await until(() => pending.length);
      check(footer?.textContent.includes(batchText(index + 1)), 'Missing footer progress: ' + batchText(index + 1));
      check(footer.textContent.includes(explanation), 'Missing export explanation');
      check(footer.getBoundingClientRect().right <= innerWidth, 'Footer text overflows viewport');
      // Select a different clip, including a previously tuned clip during the second batch.
      const selected = (index + 1) % ids.length;
      document.querySelectorAll('.process-clip-item')[selected].click();
      await until(() => document.querySelectorAll('.process-clip-item')[selected].classList.contains('active'));
      for (const item of buttons()) {
        check(item.disabled && item.textContent === 'Export after tuning', 'Incorrect batch export control');
        check(document.getElementById(item.getAttribute('aria-describedby'))?.textContent === explanation, 'Missing accessible export reason');
        check(item.scrollWidth <= item.clientWidth && item.getBoundingClientRect().right <= innerWidth, 'Export button overflows');
        item.focus();
        check(document.activeElement !== item, 'Disabled export can receive keyboard focus');
        item.click();
      }
      check(calls.at(-1) === id, 'Unexpected clip tuning order');
      pending.shift()();
    }
    await until(() => !footer.textContent.trim() && buttons().every((item) => !item.disabled && item.textContent === 'Export clip →'));
  }
  failSubscription = true;
  (await until(() => button('Re-tune 3 unfinished clips'))).click();
  await until(() => document.querySelector('.app-notice[role="alert"]')?.textContent.includes('Synthetic batch setup failure'));
  check(!footer.textContent.trim() && buttons().every((item) => !item.disabled), 'Export controls stay locked after a batch error');
  return { calls, remaining: pending.length, cancelled };

}

async function run() {
  await app.whenReady();
  const { createServer } = await import('vite');
  const server = await createServer({
    cacheDir: cache,
    configLoader: 'native',
    configFile: 'vite.renderer.config.mts',
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{
      name: 'retune-fixture',
      configureServer(vite) {
        vite.middlewares.use('/retune-fixture', async (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(await vite.transformIndexHtml('/retune-fixture', '<div id="root"></div>'));
        });
      },
    }],
  });
  await server.listen();
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false }, width: 680, height: 800 });
  try {
    await win.loadURL(server.resolvedUrls.local[0] + 'retune-fixture');
    const result = await win.webContents.executeJavaScript('(' + exerciseRenderer + ')()');
    assert.deepEqual(result, {
      calls: ['first', 'second', 'third', 'first', 'second', 'third'],
      remaining: 0,
      cancelled: 0,
    });
    console.log('Retune renderer regression passed');
  } finally {
    win.destroy();
    await server.close();
  }
}

run().then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
process.on('exit', () => {
  rmSync(cache, { recursive: true, force: true, maxRetries: 3 });
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
});
