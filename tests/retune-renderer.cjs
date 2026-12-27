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
    onPreviewTuneProgress: unsubscribe,
    tunePreview: ({ clip }) => new Promise((resolve) => {
      calls.push(clip.id);
      pending.push(() => resolve({ combPixels: 0, distinctLumaLevels: 256, neighborDiff: 0 }));
    }),
  };
  const until = async (predicate) => {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for renderer: ' + document.body.textContent.slice(-240) + ' calls=' + calls.join(','));
  };
  const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent === label);
  await import('/src/renderer.tsx');
  (await until(() => button('Process clips'))).click();
  const retune = await until(() => button('Re-tune 3 unfinished clips'));
  // Two entry attempts in the same turn, before React publishes the active clip.
  retune.click();
  retune.click();
  await until(() => document.querySelector('.process-clip-item .clip-status')?.textContent === 'SELF-TUNING\u2026');
  document.querySelectorAll('.process-clip-item')[1].click();
  const waiting = {
    message: document.querySelector('[role="status"]#retune-export-status')?.textContent,
    buttons: [...document.querySelectorAll('.process-header-export, .export-row button.primary')].map((item) => [item.textContent, item.disabled]),
  };
  const message = await until(() => {
    const element = document.querySelector('.tune-strip-copy b');
    return element?.textContent.includes(title) && element;
  });
  const titleRange = document.createRange();
  titleRange.selectNodeContents(message);
  const titleFits = titleRange.getBoundingClientRect().right <= message.getBoundingClientRect().right + 1;
  for (let i = 0; i < ids.length; i++) {
    await until(() => pending.length);
    pending.shift()();
  }
  if (!pending.length) await until(() => document.querySelector('.export-row')?.textContent.includes('Re-tuned 3 unfinished clips'));
  return {
    calls, titleFits, remaining: pending.length, waiting, resumed: !document.querySelector('.process-header-export').disabled && !document.querySelector('#retune-export-status'),
    statuses: [...document.querySelectorAll('.process-clip-item .clip-status')].map((item) => item.textContent),
  };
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
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false }, width: 1100, height: 800 });
  try {
    await win.loadURL(server.resolvedUrls.local[0] + 'retune-fixture');
    const result = await win.webContents.executeJavaScript('(' + exerciseRenderer + ')()');
    assert.deepEqual(result, {
      calls: ['first', 'second', 'third'], titleFits: true, remaining: 0, resumed: true,
      waiting: { message: 'Still tuning clips. You can export when this batch finishes.', buttons: [['Export after tuning', true], ['Export after tuning', true]] },
      statuses: ['AUTO-TUNED', 'AUTO-TUNED', 'AUTO-TUNED'],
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
