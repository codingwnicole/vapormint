const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { app, BrowserWindow } = require('electron');

const profile = mkdtempSync(join(tmpdir(), 'vapormint-retune-'));
const cache = join(profile, 'vite-cache');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.on('window-all-closed', () => {});

async function exerciseRenderer() {
  const { defaultRecipe, normalizeSession } = await import('/src/shared.ts');
  const { version } = (await import('/package.json')).default;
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
  const ids = ['first', 'second'];
  const clips = ids.map((id, index) => ({
    id, name: id, sourceId: source.id, start: index, end: index + 1,
    // An edited recipe is eligible for manual batch retune but skips automatic startup tuning.
    recipe: { ...defaultRecipe(), denoise: 'Balanced', cropLeft: 0.1 + index * 0.1, masterSize: 'Custom', masterWidth: index === 0 ? 540 : 177 },
  }));
  const session = {
    version: 6, id: 'fixture', name: 'Synthetic fixture', sources: [source],
    clips, watchFolders: [], activeSourceId: source.id,
  };
  const calls = [];
  let saved;
  let failPreview = false;
  let noisySecond = false;
  const framing = ({ start, end, recipe }) => [start, end, recipe.cropLeft, recipe.cropRight, recipe.cropTop, recipe.cropBottom];
  const unsubscribe = () => () => {};
  window.cuttingFloor = {
    loadWorkspace: async () => ({
      session: saved ?? session, projects: [],
      preferences: { onboardingComplete: true, lastUpdatedVersion: version },
    }),
    loadReelClips: async () => [],
    runtimeStatus: async () => ({}),
    saveSession: async (value) => { saved = value; },
    checkForUpdates: async () => ({ status: 'current' }),
    onExportProgress: unsubscribe,
    onTaskProgress: unsubscribe,
    onWatchSources: unsubscribe,
    onUpdateProgress: unsubscribe,
    onPreviewTuneProgress: unsubscribe,
    tunePreview: async ({ clip }) => {
      calls.push(clip.id);
      if (failPreview) throw new Error('Synthetic preview failure');
      return { combPixels: 0, distinctLumaLevels: 256, neighborDiff: noisySecond && clip.id === "second" ? 14 : 0 };
    },
  };
  const until = async (predicate) => {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for renderer: ' + document.body.textContent.slice(-240));
  };
  const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent === label);
  await import('/src/renderer.tsx');
  (await until(() => button('Process clips'))).click();
  const singleButton = await until(() => button('↻ Re-tune this clip'));
  const card = () => document.querySelector('.tune-result');
  const select = (index) => document.querySelectorAll('.process-clip-item')[index].click();
  const read = () => card()?.textContent ?? '';
  const baselineMissing = !card();
  singleButton.click();
  const single = await until(() => read().includes('round') && read());
  failPreview = true;
  const batchStart = calls.length;
  button('Re-tune 2 unfinished clips').click();
  await until(() => document.querySelector('.export-row')?.textContent.includes('Re-tuned 2 unfinished clips'));
  await until(() => saved?.clips.every((clip) => clip.selfTuned));
  const batchCalls = calls.slice(batchStart);
  const badges = [...document.querySelectorAll('.process-clip-item')].map((item) => `${item.querySelector('.clip-status').textContent} ${/auto-tuned/.test(item.textContent) ? 'AUTO-TUNED' : ''}`.trim());
  const beforeSelection = calls.length;
  select(1);
  await until(() => document.querySelectorAll('.process-clip-item')[1].classList.contains('active'));
  const second = read();
  select(0);
  await until(() => document.querySelectorAll('.process-clip-item')[0].classList.contains('active'));
  const first = read();
  const selectionCalls = calls.length - beforeSelection;
  const reopened = normalizeSession(JSON.parse(JSON.stringify(saved)));
  failPreview = false;
  const snapshot = () => {
    const { selfTuned, recipe } = saved.clips[0];
    return { tuned: selfTuned, applied: Object.fromEntries(Object.keys(selfTuned).map((key) => [key, recipe[key]])) };
  };
  const beforeSingle = saved;
  (await until(() => {const b=document.querySelector(".tune-cta"); return b && !b.disabled && b;})).click();
  await until(() => saved !== beforeSingle && read().includes("round"));
  const singlePatch = snapshot(), singleCard = read();
  const beforeBatch = saved;
  noisySecond = true;
  (await until(() => {const b=button("Re-tune 2 unfinished clips"); return b && !b.disabled && b;})).click();
  await until(() => saved !== beforeBatch && document.querySelector(".export-row")?.textContent.includes("Re-tuned 2 unfinished clips"));
  const batchPatch = snapshot(), batchCard = read();
  const sourceNoiseAfterBatch = saved.sources[0].sourceAnalysis.noise;
  const beforeRepeat = saved;
  (await until(() => {const b=document.querySelector(".tune-cta"); return b && !b.disabled && b;})).click();
  await until(() => saved !== beforeRepeat && document.querySelector(".export-row")?.textContent.includes("Ready to export."));
  const repeatPatch = snapshot();
  return { single, baselineMissing, batchCalls, badges, first, second, selectionCalls, singlePatch, batchPatch, repeatPatch, sourceNoiseAfterBatch, singleCard, batchCard,
    framingBefore: clips.map(framing), framingAfter: reopened.clips.map(framing),
    strengths: reopened.clips.map((clip) => clip.selfTuned.sharpenStrength.toFixed(2)), reopened };
}

async function reopenRenderer(session) {
  const version = (await import('/package.json')).default.version;
  const unsubscribe = () => () => {};
  let calls = 0;
  window.cuttingFloor = {
    loadWorkspace: async () => ({ session, projects: [], preferences: { onboardingComplete: true, lastUpdatedVersion: version } }),
    loadReelClips: async () => [], runtimeStatus: async () => ({}), saveSession: async () => {},
    checkForUpdates: async () => ({ status: 'current' }), onExportProgress: unsubscribe,
    onTaskProgress: unsubscribe, onWatchSources: unsubscribe, onUpdateProgress: unsubscribe,
    onPreviewTuneProgress: unsubscribe, tunePreview: async () => { calls++; },
  };
  await import('/src/renderer.tsx');
  const waitFor = async (find) => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const value = find();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Reopened fixture did not render');
  };
  (await waitFor(() => [...document.querySelectorAll('button')].find((item) => item.textContent === 'Process clips'))).click();
  const items = () => document.querySelectorAll('.process-clip-item');
  await waitFor(() => items().length === 2);
  const cards = [];
  for (const index of [0, 1, 0]) {
    items()[index].click();
    await waitFor(() => items()[index].classList.contains('active'));
    cards.push(document.querySelector('.tune-result')?.textContent ?? '');
  }
  return { cards, calls };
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
    assert.deepEqual(result.batchPatch, result.singlePatch, "Previous clip preview must not change the next clip’s settings");
    assert.deepEqual(result.repeatPatch, result.batchPatch, "Retuning the same clip individually after the batch must not change its settings");
    assert.deepEqual(result.batchPatch.applied, result.batchPatch.tuned, "The recipe used for export must match the tune result");
    assert.equal(result.sourceNoiseAfterBatch, undefined, "Processed preview pixels must never overwrite source scan evidence");
    assert.equal(result.batchCard, result.singleCard, "Batch and single show the same settings for identical evidence");
    assert.match(result.batchCard, /deband\s*[^\w]*Off/i, "Results should include disabled filters, not just round metadata");
    assert.equal(result.baselineMissing, true);
    assert.match(result.single, /Self-tune set this recipe/);
    assert.deepEqual(result.batchCalls, ['first', 'second']);
    assert.deepEqual(result.badges, ['TO EXPORT AUTO-TUNED', 'TO EXPORT AUTO-TUNED']);
    assert.deepEqual(result.framingAfter, result.framingBefore);
    assert.equal(result.selectionCalls, 0);
    const [firstStrength, secondStrength] = result.strengths;
    assert.notEqual(firstStrength, secondStrength);
    assert.ok(result.second.includes('sharpen ' + secondStrength), 'Second batch clip should show its saved sharpening');
    assert.ok(!result.second.includes('sharpen ' + firstStrength));
    assert.ok(result.first.includes('sharpen ' + firstStrength));
    assert.ok(!result.first.includes('round'), 'Fallback must not reuse the earlier single preview result');
    await win.loadURL(server.resolvedUrls.local[0] + 'retune-fixture');
    const reopened = await win.webContents.executeJavaScript('(' + reopenRenderer + ')(' + JSON.stringify(result.reopened) + ')');
    assert.deepEqual(reopened.cards, [result.first, result.second, result.first]);
    assert.equal(reopened.calls, 0);
    console.log('Batch retune settings renderer regression passed');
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
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
});
