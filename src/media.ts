import { app } from 'electron';
import { access, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { selectYtDlpAsset, newerVersion, type YtDlpRelease } from './tool-updates';
import { assertPublicVideoUrl, downloadCookieArguments, downloadFailureMessage, frameTimingEvidence, outputDimensions, scanEvidenceFromSamples, type ClipRecipe, type DownloadBrowser, type ExportRequest, type FrameTimingEvidence, type GuidanceConfidence, type PixelEvidence, type PreviewSettings, type RuntimeStatus, type SourceAnalysis, type StudioSource, type TaskProgress } from './shared';

export interface ProcessingResult {
  engine: 'VapourSynth' | 'FFmpeg compatibility';
  fallbackReason?: string;
  pngFramesPath?: string;
  warnings?: string[];
}

const children = new Set<ReturnType<typeof spawn>>();

function stopChild(child: ReturnType<typeof spawn>) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, shell: false }).unref();
  else child.kill();
}

function spawnTool(command: string, args: string[], signal?: AbortSignal) {
  const child = spawn(command, args, { windowsHide: true, shell: false, signal, env: environmentFor(command) });
  const stop = () => stopChild(child);
  children.add(child);
  signal?.addEventListener('abort', stop, { once: true });
  child.once('close', () => { children.delete(child); signal?.removeEventListener('abort', stop); });
  return child;
}

export function stopMediaProcesses() {
  for (const child of children) stopChild(child);
  children.clear();
}

const executableName = (name: string) => process.platform === 'win32' ? `${name}.exe` : name;

export async function executable(name: string) {
  const file = executableName(name);
  const roots = [
    path.join(process.resourcesPath, 'runtime', `${process.platform}-${process.arch}`),
    path.join(app.getAppPath(), 'runtime', `${process.platform}-${process.arch}`),
  ];
  const candidates = roots.flatMap((root) => name === 'vspipe'
    ? [path.join(root, 'Lib', 'site-packages', 'vapoursynth', file), path.join(root, file)]
    : [path.join(root, file)]);
  if (process.platform === 'darwin' && name === 'yt-dlp') candidates.unshift(path.join(app.getPath('userData'), 'tools', `${process.platform}-${process.arch}`, file));
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch { /* Try the next packaged location. */ }
  }
  if (process.platform === 'darwin') {
    for (const directory of ['/opt/homebrew/bin', '/usr/local/bin']) {
      const candidate = path.join(directory, file);
      try { await access(candidate, constants.X_OK); return candidate; } catch { /* Try the next location. */ }
    }
  }
  return file;
}

function environmentFor(command: string) {
  const folder = path.dirname(command);
  if (folder === '.') return process.env;
  const marker = `${path.sep}lib${path.sep}site-packages${path.sep}vapoursynth`;
  const markerIndex = command.toLowerCase().indexOf(marker);
  if (markerIndex < 0) return { ...process.env, PATH: `${folder}${path.delimiter}${process.env.PATH ?? ''}` };
  const root = command.slice(0, markerIndex);
  return { ...process.env, PATH: [folder, root, process.env.PATH ?? ''].join(path.delimiter), PYTHONHOME: root, PYTHONPATH: path.join(root, 'Lib', 'site-packages') };
}

export function capture(command: string, args: string[], signal?: AbortSignal) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawnTool(command, args, signal);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr.trim() || `${path.basename(command)} exited with code ${code}`)));
  });
}

async function latestYtDlp() {
  const response = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
  return selectYtDlpAsset(await response.json() as YtDlpRelease);
}

export async function checkMacToolUpdates() {
  if (process.platform !== 'darwin') return [];
  const current = (await capture(await executable('yt-dlp'), ['--version'])).stdout.trim();
  try {
    const latest = await latestYtDlp();
    return [{name:'yt-dlp',current,latest:latest.version,updateAvailable:newerVersion(latest.version,current),checkFailed:false,note:'FFmpeg, FFprobe, and VapourSynth update with Vapormint.'}];
  } catch (error) {
    return [{name:'yt-dlp',current,latest:'',updateAvailable:false,checkFailed:true,note:error instanceof Error ? error.message : String(error)}];
  }
}

export async function updateMacTool(name:string) {
  if (process.platform !== 'darwin' || name !== 'yt-dlp') throw new Error('This tool cannot be updated independently on this platform.');
  const asset = await latestYtDlp();
  const directory = path.join(app.getPath('userData'), 'tools', `${process.platform}-${process.arch}`);
  await mkdir(directory,{recursive:true});
  const temp = await mkdtemp(path.join(directory, 'update-'));
  try {
    const response = await fetch(asset.url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length !== asset.size || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw new Error('Downloaded yt-dlp did not match the official checksum.');
    const binary = path.join(temp, 'yt-dlp');
    await writeFile(binary,bytes,{mode:0o755});
    const version = (await capture(binary,['--version'])).stdout.trim();
    if (version !== asset.version) throw new Error('The downloaded yt-dlp reported an unexpected version.');
    await rename(binary,path.join(directory,'yt-dlp'));
    return {ok:true,message:`yt-dlp updated to ${version}.`,version};
  } finally { await rm(temp,{recursive:true,force:true}); }
}

const pluginProbe = `import sys, vapoursynth as vs
from vsdeinterlace import QTempGaussMC
core = vs.core
required = {"BestSource": (core.bs, "VideoSource"), "BM3D": (core.bm3d, "Basic"), "Bwdif": (core.bwdif, "Bwdif"), "CAS": (core.cas, "CAS"), "Descale": (core.descale, "Debilinear"), "MVTools": (core.mv, "FlowFPS"), "MVUtensils": (core.mvu, "Super"), "Resize2": (core.resize2, "Bob"), "VIVTC": (core.vivtc, "VFM"), "ZNEDI3": (core.znedi3, "nnedi3")}
missing = [name for name, (plugin, function) in required.items() if not hasattr(plugin, function)]
if missing: raise RuntimeError("Missing VapourSynth plugins: " + ", ".join(missing))
core.std.BlankClip(width=64, height=64, length=1, format=vs.YUV420P8).set_output()
# Report the core version on its own line so the host can read it without
# parsing the --info clip metadata above.
print("VAPORMINT_VS_CORE=R" + str(core.core_version.release_major))
`;

async function verifyPlugins(vspipe: string): Promise<string | null> {
  const folder = await mkdtemp(path.join(tmpdir(), 'vapormint-runtime-'));
  const script = path.join(folder, 'probe.vpy');
  try {
    await writeFile(script, pluginProbe, 'utf8');
    const { stdout } = await capture(vspipe, ['--info', script, '-']);
    const m = stdout.match(/VAPORMINT_VS_CORE=(R\d+)/);
    return m ? m[1] : null;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

// Locate the bundled ffprobe + the cf_analysis.py brain script. The brain lives
// next to the app source (scripts/cf_analysis.py) in dev and is copied into
// resources/ at build time (forge extraResource).
function brainPaths() {
  return path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'scripts', 'cf_analysis.py');
}

interface BrainResult {
  scanType?: 'Interlaced' | 'Progressive';
  scanEvidence?: Record<string, unknown>;
  frameTiming?: Record<string, unknown>;
  banding?: number;
  bandingNote?: string;
  noise?: number;
  combPixels?: number;
  distinctLumaLevels?: number;
  openingIssue?: string;
}

// Run the pure-Python pixel-analysis brain (scripts/cf_analysis.py) against the
// source. It decodes luma frames with ffmpeg and measures interlace comb, luma
// banding, sensor noise, and telecine cadence — richer than the idet/freezedetect
// probe — and returns the parts probeMedia should let override its fallback.
// Best-effort: any failure (missing runtime/python/ffmpeg) returns {} so the
// ffprobe+idet analysis still stands on its own.
async function runBrain(sourcePath: string, probe: Record<string, unknown>, signal?: AbortSignal): Promise<BrainResult> {
  const script = brainPaths();
  if (!existsSync(script)) return {}; // brain script not present; use the classic probe.
  try {
    const { stdout } = await capture(await executable(process.platform === 'win32' ? 'python' : 'python3'), [script, '--input', sourcePath, '--probe', JSON.stringify(probe), '--ffmpeg', await executable('ffmpeg')], signal);
    const parsed = JSON.parse(stdout) as { ok: boolean; error?: string; analysis?: BrainResult };
    if (!parsed.ok || !parsed.analysis) return {};
    return parsed.analysis;
  } catch (error) {
    if (signal?.aborted) throw error;
    return {}; // brain is an enhancement, never a hard dependency.
  }
}

export async function getRuntimeStatus(): Promise<RuntimeStatus> {
  const tools = [['ffmpeg', 'ffmpeg'], ['ffprobe', 'ffprobe'], ['vspipe', 'vspipe'], ['ytDlp', 'yt-dlp']] as const;
  // Parse a concise version token from a tool's `-version` output.
  // ffmpeg/ffprobe: "ffmpeg version n9.0.1-29-gad500d59cb-20260913 Copyright ..."
  // yt-dlp:         "2026.08.19" (bare)
  const parseVersion = (name: string, out: string): string => {
    const line = out.split(/\r?\n/).find((l) => l.trim()) ?? '';
    if (name === 'yt-dlp') return line.trim();
    const m = line.match(/version\s+(\S+)/);
    return m ? m[1] : '';
  };
  const entries = await Promise.all(tools.map(async ([key, name]) => {
    try {
      const { stdout } = await capture(await executable(name), [name === 'ffmpeg' || name === 'ffprobe' ? '-version' : '--version']);
      return [key, true, parseVersion(name, stdout)] as const;
    } catch {
      return [key, false, ''] as const;
    }
  }));
  const status = Object.fromEntries(entries.map(([key, ok]) => [key, ok])) as Pick<RuntimeStatus, 'ffmpeg' | 'ffprobe' | 'vspipe' | 'ytDlp'>;
  const versions = Object.fromEntries(entries.map(([key, ok, version]) => ok && version ? [key, version] : [key, undefined])) as Record<string, string | undefined>;
  try {
    if (!status.vspipe) throw new Error('VSPipe is unavailable.');
    const core = await verifyPlugins(await executable('vspipe'));
    if (core) versions.vapourSynth = core;
    return { ...status, vapourSynthPlugins: true, versions };
  } catch (error) {
    return { ...status, vapourSynthPlugins: false, versions, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function probeMedia(sourcePath: string, signal?: AbortSignal): Promise<SourceAnalysis> {
  const { stdout } = await capture(await executable('ffprobe'), [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'format=duration,bit_rate,format_name:stream=width,height,avg_frame_rate,r_frame_rate,codec_name,pix_fmt,bits_per_raw_sample,bits_per_sample,color_space,color_transfer,color_primaries,color_range,chroma_location,field_order',
    '-of', 'json', sourcePath,
  ], signal);
  const result = JSON.parse(stdout) as { format?: Record<string, string>; streams?: Array<Record<string, string | number>> };
  const stream = result.streams?.[0] ?? {};
  const rate = (value: unknown) => { const [n, d] = String(value ?? '0/1').split('/').map(Number); return d ? n / d : 0; };
  const fps = rate(stream.avg_frame_rate);
  const duration = Number(result.format?.duration ?? 0);
  const pixelFormat = String(stream.pix_fmt ?? 'unknown');
  const colorTransfer = String(stream.color_transfer ?? 'unknown');
  const fieldOrder = String(stream.field_order ?? 'unknown');
  const bitDepth = Number(stream.bits_per_raw_sample || stream.bits_per_sample || pixelFormat.match(/(?:p|yuv)\D*(10|12|16)/i)?.[1] || 8);
  const hdr = /smpte2084|pq/i.test(colorTransfer) ? 'HDR PQ' : /arib-std-b67|hlg/i.test(colorTransfer) ? 'HDR HLG' : colorTransfer === 'unknown' ? 'Unknown' : 'SDR';
  const scanType = /^(tt|bb|tb|bt)$/i.test(fieldOrder) ? 'Interlaced' : fieldOrder === 'progressive' ? 'Progressive' : 'Unknown';
  const starts = [...new Set([0, Math.max(0, duration / 2 - 1.5), Math.max(0, duration - 3)].map((value) => Number(value.toFixed(3))))].filter((value) => value < Math.max(duration, 0.001));
  const scanOutputs: string[] = [];
  const timestampSamples: number[][] = [];
  let failedSamples = 0;
  let frozenSamples = 0;
  // The three sample scans and the pixel-analysis brain are independent: run them together.
  const ffmpeg = await executable('ffmpeg');
  const brainRun = runBrain(sourcePath, { duration, fps }, signal);
  const scans = await Promise.allSettled(starts.map((start) => capture(ffmpeg, ['-hide_banner', '-v', 'info', '-ss', String(start), '-t', '3', '-i', sourcePath, '-map', '0:v:0', '-vf', 'idet,freezedetect=n=-50dB:d=1,showinfo', '-an', '-f', 'null', '-'], signal)));
  if (signal?.aborted) { await brainRun.catch(() => {}); throw signal.reason ?? new Error('AbortError'); }
  for (const scan of scans) {
    if (scan.status === 'rejected') { failedSamples += 1; continue; }
    scanOutputs.push(scan.value.stderr);
    if (/freeze_start:/i.test(scan.value.stderr)) frozenSamples += 1;
    timestampSamples.push([...scan.value.stderr.matchAll(/\bpts_time:([\d.-]+)/g)].map((match) => Number(match[1])).filter(Number.isFinite));
  }
  const scanEvidence = scanEvidenceFromSamples(scanOutputs, scanOutputs.length * 3);
  const frameTiming = frameTimingEvidence(timestampSamples);
  const analysis: SourceAnalysis = {
    duration,
    width: Number(stream.width ?? 0),
    height: Number(stream.height ?? 0),
    fps,
    codec: String(stream.codec_name ?? 'unknown'),
    format: String(result.format?.format_name ?? 'unknown'),
    pixelFormat,
    bitDepth,
    bitrate: Number(result.format?.bit_rate ?? 0),
    colorSpace: String(stream.color_space ?? 'unknown'),
    colorTransfer,
    colorPrimaries: String(stream.color_primaries ?? 'unknown'),
    colorRange: String(stream.color_range ?? 'unknown'),
    chromaLocation: String(stream.chroma_location ?? 'unknown'),
    hdr,
    scanType,
    fieldOrder,
    variableFrameRate: frameTiming.kind === 'Variable sample',
    frameTiming,
    scanEvidence,
    decodeIssue: failedSamples ? `${failedSamples} of ${starts.length} distributed sample decodes failed.` : undefined,
    freezeSample: frozenSamples ? `${frozenSamples} of ${scanOutputs.length} sampled windows contained at least one low-motion interval.` : undefined,
    qualitySummary: '',
  };
  // Run the pure-Python pixel-analysis brain: it measures interlace comb,
  // luma banding, sensor noise, and telecine cadence directly from decoded
  // luma frames — richer than the idet/freezedetect probe above. Strong
  // evidence overrides the metadata-only scan type and upgrades frame timing;
  // any failure degrades gracefully to the idet/ffprobe analysis.
  const brain = await brainRun;
  const brainTiming = brain.frameTiming as FrameTimingEvidence | undefined;
  const brainConfidence = (brain.scanEvidence as Record<string, unknown> | undefined)?.confidence as GuidanceConfidence | undefined;
  if (brain.scanType === 'Interlaced' && brainConfidence === 'High') {
    analysis.scanType = 'Interlaced';
  } else if (brain.scanType === 'Progressive' && brainConfidence === 'High' && analysis.scanType !== 'Interlaced') {
    analysis.scanType = 'Progressive';
  }
  // Frame timing is its own high-confidence signal — merge it independently of
  // the scan-type verdict (cadence evidence applies even when the scan type
  // stays as the metadata already reported).
  if (brainTiming && brainTiming.confidence === 'High') {
    analysis.frameTiming = brainTiming;
  }
  // Carry the brain's measured luma defects onto the analysis so the evidence
  // recipe (suggestedRecipePatch) and the renderer can act on them. banding is
  // a 0-255 palette-collapse score, noise a neighbor-diff median.
  if (typeof brain.banding === 'number') analysis.banding = brain.banding;
  if (typeof brain.noise === 'number') analysis.noise = brain.noise;
  if (typeof brain.combPixels === 'number') analysis.combPixels = brain.combPixels;
  if (typeof brain.distinctLumaLevels === 'number') analysis.distinctLumaLevels = brain.distinctLumaLevels;
  if (brain.bandingNote) analysis.bandingNote = brain.bandingNote;
  const details = [`${analysis.width}×${analysis.height}`, `${analysis.fps.toFixed(3)} fps`, `${analysis.bitDepth}-bit ${analysis.pixelFormat}`, analysis.hdr, analysis.scanType, `banding ${brain.banding ?? 'n/a'}`, `noise ${brain.noise ?? 'n/a'}`];
  analysis.qualitySummary = details.join(' · ');
  return analysis;
}

function playbackCopy(sourcePath: string, analysis: SourceAnalysis): 'remux' | 'encode' | undefined {
  const codec = analysis.codec.toLowerCase();
  if (!['h264', 'vp8', 'vp9', 'av1'].includes(codec) || analysis.width > 3840) return 'encode';
  if (['.mp4', '.m4v', '.mov', '.webm'].includes(path.extname(sourcePath).toLowerCase())) return undefined;
  return codec === 'vp8' ? 'encode' : 'remux'; // VP8 has no MP4 mapping.
}

export async function prepareSource(sourcePath: string, episodeLabel: string, projectFolder: string, onProgress: (progress: TaskProgress) => void = () => {}, signal?: AbortSignal) {
  await access(sourcePath, constants.R_OK);
  onProgress({ percent: 5, message: `Analyzing ${path.basename(sourcePath)}` });
  const sourceAnalysis = await probeMedia(sourcePath, signal);
  const id = crypto.randomUUID();
  const thumbnails = path.join(projectFolder, 'Thumbnails');
  const playback = path.join(projectFolder, 'Playback Copies');
  await mkdir(thumbnails, { recursive: true });
  const thumbnailPath = path.join(thumbnails, `${id}.jpg`);
  const ffmpeg = await executable('ffmpeg');
  // The thumbnail is one frame: grab it alongside the playback copy instead of before it.
  const thumbnail = capture(ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-ss', Math.min(30, sourceAnalysis.duration / 3).toFixed(3), '-i', sourcePath, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '3', thumbnailPath], signal)
    .then(() => pathToFileURL(thumbnailPath).href, (error) => { if (signal?.aborted) throw error; return undefined; /* A missing thumbnail must not block source import. */ });
  let playbackPath: string | undefined;
  const copy = playbackCopy(sourcePath, sourceAnalysis);
  if (copy) {
    await mkdir(playback, { recursive: true });
    playbackPath = path.join(playback, `${id}.mp4`);
    onProgress({ percent: 35, message: `Creating playback copy for ${path.basename(sourcePath)}` });
    // ponytail: a playable codec in the wrong container (e.g. H.264 in .mkv) is rewrapped, not re-encoded; audio is always re-encoded to AAC so any source track fits MP4.
    const make = (video: string[]) => runFfmpeg(ffmpeg, ['-hide_banner', '-y', '-i', sourcePath, '-map', '0:v:0', '-map', '0:a:0?', ...video, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-progress', 'pipe:2', playbackPath!], sourceAnalysis.duration, signal ?? new AbortController().signal, (percent, message) => onProgress({ percent: 35 + percent * 0.6, message }), 'Creating playback copy');
    const encode = ['-vf', 'scale=w=min(1920\\,iw):h=-2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p'];
    try {
      if (copy === 'remux') await make(['-c:v', 'copy']).catch((error) => { if (signal?.aborted) throw error; return make(encode); });
      else await make(encode);
    } catch (error) {
      if (signal?.aborted) { await thumbnail.catch(() => {}); throw error; }
      await rm(playbackPath, { force: true });
      throw new Error(`A playback copy could not be created for ${path.basename(sourcePath)}. The original is safe. Check available disk space and try importing it again. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const thumbnailUrl = await thumbnail;
  queueSourceIndex(sourcePath);
  onProgress({ percent: 100, message: `Ready: ${episodeLabel}` });
  return {
    id, sourcePath, playbackPath, thumbnailPath, fileUrl: pathToFileURL(playbackPath ?? sourcePath).href.replace('file://', 'local-media://local'),
    thumbnailUrl: thumbnailUrl?.replace('file://', 'local-media://local'), displayName: path.basename(sourcePath, path.extname(sourcePath)),
    episodeLabel, progress: 0, finished: false, missing: false, sourceAnalysis,
  } satisfies StudioSource;
}

export async function downloadPublicVideo(value: string, downloadFolder: string, signal: AbortSignal, onProgress: (progress: TaskProgress) => void, browser: DownloadBrowser = 'none') {
  const url = assertPublicVideoUrl(value);
  await mkdir(downloadFolder, { recursive: true });
  const command = await executable('yt-dlp');
  const ffmpegFolder = path.dirname(await executable('ffmpeg'));
  const args = ['--no-playlist', '--newline', '--progress', '--restrict-filenames', '--no-overwrites', '--continue', '--ffmpeg-location', ffmpegFolder, ...downloadCookieArguments(browser), '-f', 'bv*+ba/b', '--merge-output-format', 'mkv', '-P', downloadFolder, '-o', '%(title).180B [%(id)s].%(ext)s', '--print', 'after_move:filepath', url];
  return new Promise<string>((resolve, reject) => {
    const child = spawnTool(command, args, signal);
    let output = '';
    let errors = '';
    const collect = (chunk: Buffer) => {
      const text = chunk.toString();
      output += text;
      errors = `${errors}${text}`.slice(-12000);
      const percent = Number(text.match(/\[download\]\s+([\d.]+)%/)?.[1]);
      if (Number.isFinite(percent)) onProgress({ percent, message: 'Downloading source master' });
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', reject);
    child.on('close', async (code) => {
      if (code !== 0) return reject(new Error(downloadFailureMessage(errors, browser)));
      const candidates = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).reverse();
      for (const candidate of candidates) {
        try { if ((await stat(candidate)).isFile()) return resolve(candidate); } catch { /* Keep searching output lines. */ }
      }
      reject(new Error('The download finished but the source master could not be located.'));
    });
  });
}

// BestSource decodes the whole file once to build its index. That now runs in the
// background after import, one source at a time, so the source is usable right away.
// Anything that opens the source in VapourSynth awaits sourceIndexed() first so two
// processes never index the same file at once.
const indexing = new Map<string, Promise<void>>();
let indexQueue: Promise<void> = Promise.resolve();
function queueSourceIndex(sourcePath: string) {
  if (indexing.has(sourcePath)) return;
  const job = indexQueue.then(() => preIndexSource(sourcePath, () => {})).catch(() => { /* Export builds the index instead — not fatal. */ });
  indexQueue = job;
  indexing.set(sourcePath, job);
  void job.then(() => indexing.delete(sourcePath));
}
export function sourceIndexed(sourcePath: string) {
  return indexing.get(sourcePath) ?? Promise.resolve();
}

async function preIndexSource(sourcePath: string, onProgress: (progress: TaskProgress) => void, signal?: AbortSignal) {
  const vspipeCommand = await executable('vspipe');
  const script = `import vapoursynth as vs\nclip = vs.core.bs.VideoSource(source=${JSON.stringify(sourcePath)}, cachemode=1)\nclip.set_output()`;
  const scriptPath = path.join(tmpdir(), `vapormint-index-${crypto.randomUUID()}.vpy`);
  await writeFile(scriptPath, script);
  try {
    // --info evaluates the script (which builds the index) without rendering every frame.
    const child = spawnTool(vspipeCommand, ['--info', scriptPath, '-'], signal);
    child.stdout.resume();
    await new Promise<void>((resolve, reject) => {
      child.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        const m = text.match(/index progress\s*(\d+)%/i);
        if (m) onProgress({ percent: Math.min(99, Number(m[1])), message: `Indexing ${path.basename(sourcePath)} — first import is slow, next ones are fast` });
      });
      child.once('error', reject);
      child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`BestSource indexing failed (code ${code})`)));
    });
    onProgress({ percent: 100, message: `Indexed ${path.basename(sourcePath)}` });
  } finally {
    rm(scriptPath, { force: true }).catch(() => {});
  }
}

const py = (value: string) => JSON.stringify(value);

function resolvedColor(recipe: ClipRecipe, sourceColor: string) {
  if (recipe.colorManagement !== 'Auto') return recipe.colorManagement;
  if (/pq|smpte2084/i.test(sourceColor)) return 'HDR PQ to SDR';
  if (/hlg|arib-std-b67/i.test(sourceColor)) return 'HDR HLG to SDR';
  if (/601|170m/i.test(sourceColor)) return 'Convert 601 to 709';
  return 'SDR Rec.709';
}

function colorPipeline(recipe: ClipRecipe, sourceColor: string) {
  const choice = resolvedColor(recipe, sourceColor);
  const enc709 = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'] as const;
  if (choice === 'Preserve') {
    if (/pq|smpte2084/i.test(sourceColor)) return { filters: ['setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=smpte2084:range=limited'], encoding: ['-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-color_range', 'tv'] as const };
    if (/hlg|arib-std-b67/i.test(sourceColor)) return { filters: ['setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=arib-std-b67:range=limited'], encoding: ['-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-color_range', 'tv'] as const };
    if (/601|170m/i.test(sourceColor)) return { filters: ['setparams=colorspace=smpte170m:color_primaries=smpte170m:color_trc=bt709:range=limited'], encoding: ['-color_primaries', 'smpte170m', '-color_trc', 'bt709', '-colorspace', 'smpte170m', '-color_range', 'tv'] as const };
    if (/709/i.test(sourceColor)) return { filters: ['setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited'], encoding: enc709 };
    return { filters: [] as string[], encoding: enc709 };
  }
  if (choice === 'Convert 601 to 709') return { filters: ['zscale=matrixin=smpte170m:transferin=bt709:primariesin=smpte170m:rangein=limited:matrix=bt709:transfer=bt709:primaries=bt709:range=limited:dither=error_diffusion'], encoding: enc709 };
  if (choice === 'HDR PQ to SDR') return { filters: ['zscale=matrixin=bt2020nc:transferin=smpte2084:primariesin=bt2020:rangein=limited:matrix=gbr:transfer=linear:primaries=bt2020:npl=100', 'format=gbrpf32le', 'tonemap=hable:desat=2', 'zscale=matrix=bt709:transfer=bt709:primaries=bt709:range=limited:dither=error_diffusion'], encoding: enc709 };
  if (choice === 'HDR HLG to SDR') return { filters: ['zscale=matrixin=bt2020nc:transferin=arib-std-b67:primariesin=bt2020:rangein=limited:matrix=gbr:transfer=linear:primaries=bt2020:npl=100', 'format=gbrpf32le', 'tonemap=hable:desat=2', 'zscale=matrix=bt709:transfer=bt709:primaries=bt709:range=limited:dither=error_diffusion'], encoding: enc709 };
  return { filters: ['setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited'], encoding: enc709 };
}

export function compileVapourSynthScript(request: ExportRequest) {
  const { source, clip } = request;
  const recipe = clip.recipe;
  const analysis = source.sourceAnalysis;
  const size = outputDimensions(recipe, analysis.width, analysis.height);
  const matrix = analysis.hdr === 'HDR PQ' || analysis.hdr === 'HDR HLG' || /2020/i.test(analysis.colorSpace) ? '2020ncl' : /601|170m/i.test(analysis.colorSpace) ? '170m' : '709';
  const topField = recipe.fieldOrder !== 'Bottom first';
  const widthRatio = Math.max(0.02, 1 - recipe.cropLeft - recipe.cropRight);
  const heightRatio = Math.max(0.02, 1 - recipe.cropTop - recipe.cropBottom);
  const lines = [
    "# Vapormint — generated VapourSynth recipe",
    '# Plugins: BestSource, QTGMC, VIVTC, BM3D, Bwdif, CAS, MVTools, Descale, core.resize',
    'import vapoursynth as vs',
  ];
  if (recipe.deinterlace.startsWith('QTGMC')) lines.push('from vsdeinterlace import QTempGaussMC');
  // ponytail: VapourSynth's default frame cache is 4 GB; a quarter of RAM (1–4 GB) keeps low-RAM PCs out of swap.
  const cacheMb = Math.min(4096, Math.max(1024, Math.round(totalmem() / 4 / 2 ** 20)));
  lines.push('core = vs.core', `core.max_cache_size = ${cacheMb}`, `clip = core.bs.VideoSource(source=${py(source.sourcePath)}, cachemode=1)`, 'if clip.format.color_family == vs.RGB:', `    clip = core.resize.Spline36(clip, format=vs.YUV444P16, matrix_s=${py(matrix)})`, '# Cadence/deinterlace runs before trimming so neighboring frames remain available.');
  if (recipe.deinterlace === 'Off') lines.push('# Progressive workflow: deinterlacing is disabled.');
  if (recipe.deinterlace === 'Bwdif') lines.push(`clip = core.bwdif.Bwdif(clip, field=${topField ? 1 : 0})`);
  if (recipe.deinterlace === 'Bwdif 2×') lines.push(`clip = core.bwdif.Bwdif(clip, field=${topField ? 3 : 2})`);
  // Single rate (tutorials' "QTGMC 30"): the light preset, every other field-frame kept.
  if (recipe.deinterlace === 'QTGMC 30') lines.push(`clip = QTempGaussMC(prefilter_tr=1, analyze_refine=0, basic_tr=1, final_tr=0).deinterlace(clip, tff=${topField ? 'True' : 'False'})[::2]`);
  if (recipe.deinterlace === 'QTGMC Balanced') lines.push(`clip = QTempGaussMC(prefilter_tr=1, analyze_refine=0, basic_tr=1, final_tr=0).deinterlace(clip, tff=${topField ? 'True' : 'False'})`);
  if (recipe.deinterlace === 'QTGMC Quality') lines.push(`clip = QTempGaussMC().deinterlace(clip, tff=${topField ? 'True' : 'False'})`);
  if (recipe.deinterlace === 'Inverse Telecine') lines.push('original = clip', 'match_input = core.resize.Bicubic(original, format=vs.YUV420P8)', `matched = core.vivtc.VFM(match_input, order=${topField ? 1 : 0}, field=2, mode=1, clip2=original)`, 'clip = core.vivtc.VDecimate(matched)');
  if (recipe.rotation === 90) lines.push('clip = core.std.Transpose(clip)', 'clip = core.std.FlipHorizontal(clip)');
  if (recipe.rotation === 180) lines.push('clip = core.std.FlipVertical(core.std.FlipHorizontal(clip))');
  if (recipe.rotation === 270) lines.push('clip = core.std.Transpose(clip)', 'clip = core.std.FlipVertical(clip)');
  lines.push(
    'fps = clip.fps_num / clip.fps_den',
    `first = max(0, int(round(${clip.start.toFixed(9)} * fps)))`,
    `last = min(clip.num_frames, max(first + 1, int(round(${clip.end.toFixed(9)} * fps))))`,
    'clip = clip[first:last]',
    // Float (2× the memory of 16-bit) only where Descale needs it.
    `clip = core.resize.Spline36(clip, format=vs.YUV444P${recipe.restoration === 'Off' ? '16' : 'S'})`,
    `crop_left = clip.width * ${recipe.cropLeft.toFixed(9)}`,
    `crop_top = clip.height * ${recipe.cropTop.toFixed(9)}`,
    `crop_width = max(2, int(round(clip.width * ${widthRatio.toFixed(9)})) // 2 * 2)`,
    `crop_height = max(2, int(round(clip.height * ${heightRatio.toFixed(9)})) // 2 * 2)`,
    `target_width = ${size.width}`,
    `target_height = ${size.height}`,
  );
  if (recipe.restoration === 'Off') lines.push('clip = core.resize.Lanczos(clip, width=target_width, height=target_height, src_left=crop_left, src_top=crop_top, src_width=crop_width, src_height=crop_height)');
  else lines.push(
    'if target_width <= crop_width and target_height <= crop_height:',
    `    descale_width = max(target_width, int(round(target_width / max(0.02, ${widthRatio.toFixed(9)}))))`,
    `    descale_height = max(target_height, int(round(target_height / max(0.02, ${heightRatio.toFixed(9)}))))`,
    `    clip = core.descale.${recipe.restoration}(clip, width=descale_width, height=descale_height${recipe.restoration === 'Debicubic' ? ', b=0.0, c=0.5' : ''})`,
    `    crop_left_px = max(0, int(round(clip.width * ${recipe.cropLeft.toFixed(9)})))`,
    `    crop_top_px = max(0, int(round(clip.height * ${recipe.cropTop.toFixed(9)})))`,
    '    crop_right_px = max(0, clip.width - crop_left_px - target_width)',
    '    crop_bottom_px = max(0, clip.height - crop_top_px - target_height)',
    '    clip = core.std.CropRel(clip, left=crop_left_px, top=crop_top_px, right=crop_right_px, bottom=crop_bottom_px)',
    'else:',
    '    clip = core.resize.Lanczos(clip, width=target_width, height=target_height, src_left=crop_left, src_top=crop_top, src_width=crop_width, src_height=crop_height)',
  );
  lines.push('clip = core.resize.Spline36(clip, format=vs.YUV444P16)');
  if (recipe.denoise !== 'Off' && recipe.denoiseStrength > 0.01) {
    const luma = Math.max(0.1, recipe.denoiseStrength * 2);
    const chroma = Math.max(0.05, recipe.denoiseStrength);
    lines.push(`basic = core.bm3d.Basic(clip, profile="fast", sigma=[${luma.toFixed(3)}, ${chroma.toFixed(3)}, ${chroma.toFixed(3)}])`, recipe.denoise === 'Fine detail' ? `clip = core.bm3d.Final(clip, ref=basic, profile="fast", sigma=[${luma.toFixed(3)}, ${chroma.toFixed(3)}, ${chroma.toFixed(3)}])` : 'clip = basic');
  } else lines.push('# BM3D disabled for this recipe.');
  if (recipe.sharpen !== 'Off' && recipe.sharpenStrength > 0.01) lines.push(`clip = core.cas.CAS(clip, sharpness=${Math.min(1, recipe.sharpenStrength * (recipe.sharpen === 'Natural' ? 0.55 : 1)).toFixed(3)})`);
  else lines.push('# CAS sharpening disabled for this recipe.');
  if (recipe.motion !== 'Original') {
    const fps = recipe.motion === '60 fps' ? 60 : 30;
    lines.push('super_clip = core.mv.Super(clip, pel=2)', 'backward = core.mv.Analyse(super_clip, isb=True, delta=1, overlap=4)', 'forward = core.mv.Analyse(super_clip, isb=False, delta=1, overlap=4)', `clip = core.mv.FlowFPS(clip, super_clip, backward, forward, num=${fps}, den=1, blend=True)`);
  }
  if (recipe.reverse) lines.push('clip = clip[::-1]');
  const format = recipe.outputFormat === 'MP4' ? 'vs.YUV420P8' : recipe.outputFormat === 'ProRes 422' ? 'vs.YUV422P10' : 'vs.YUV444P10';
  lines.push(`clip = core.resize.Lanczos(clip, format=${format})`, 'clip.set_output()', '');
  return lines.join('\n');
}

function codecArguments(recipe: ClipRecipe) {
  // Clips never carry the source's chapters (MKV chapters became a QuickTime text track) or
  // surround audio: Photoshop masters get plain stereo.
  const clean = ['-map_chapters', '-1', '-ac', '2'];
  if (recipe.outputFormat === 'MP4') return [...clean, '-c:v', 'libx264', '-preset', 'medium', '-crf', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'];
  if (recipe.outputFormat === 'ProRes 4444') return [...clean, '-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuv444p10le', '-c:a', 'pcm_s16le'];
  return [...clean, '-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le', '-c:a', 'pcm_s16le'];
}

const debandFilter = 'deband=1thr=0.02:2thr=0.02:3thr=0.02:4thr=0.02:range=16:blur=1';

function vapourSynthFfmpegArguments(request: ExportRequest, outputPath: string) {
  const { clip, source } = request;
  const color = colorPipeline(clip.recipe, source.sourceAnalysis.colorSpace);
  const filters = [...color.filters];
  if (clip.recipe.deband) filters.push(debandFilter);
  if (clip.recipe.fade) filters.push('fade=t=in:st=0:d=0.20', `fade=t=out:st=${Math.max(0, clip.end - clip.start - 0.25).toFixed(3)}:d=0.25`);
  const args = ['-hide_banner', '-y', '-f', 'yuv4mpegpipe', '-i', 'pipe:0', '-ss', clip.start.toFixed(6), '-t', (clip.end - clip.start).toFixed(6), '-i', source.sourcePath, '-map', '0:v:0', '-map', '1:a:0?'];
  if (filters.length) args.push('-vf', filters.join(','));
  if (clip.recipe.reverse) args.push('-af', 'areverse');
  args.push(...codecArguments(clip.recipe), ...color.encoding, '-shortest', '-progress', 'pipe:2', outputPath);
  return args;
}

function compatibilityFilters(request: ExportRequest) {
  const { recipe } = request.clip;
  const { width, height, colorSpace } = request.source.sourceAnalysis;
  const filters: string[] = [];
  const cropWidth = Math.max(0.02, 1 - recipe.cropLeft - recipe.cropRight);
  const cropHeight = Math.max(0.02, 1 - recipe.cropTop - recipe.cropBottom);
  // Same order as the VapourSynth script: cadence → rotate → crop (crop fractions are of the rotated frame).
  const parity = recipe.fieldOrder === 'Bottom first' ? 'bff' : recipe.fieldOrder === 'Top first' ? 'tff' : 'auto';
  if (recipe.deinterlace === 'Bwdif' || recipe.deinterlace === 'QTGMC 30') filters.push(`bwdif=mode=send_frame:parity=${parity}:deint=all`);
  if (['Bwdif 2×', 'QTGMC Balanced', 'QTGMC Quality'].includes(recipe.deinterlace)) filters.push(`bwdif=mode=send_field:parity=${parity}:deint=all`);
  if (recipe.deinterlace === 'Inverse Telecine') filters.push(`fieldmatch=order=${parity === 'bff' ? 'bff' : 'tff'}`, 'decimate');
  if (recipe.rotation === 90) filters.push('transpose=clock');
  if (recipe.rotation === 180) filters.push('hflip', 'vflip');
  if (recipe.rotation === 270) filters.push('transpose=cclock');
  if (cropWidth < 0.999 || cropHeight < 0.999) filters.push(`crop=trunc(iw*${cropWidth.toFixed(5)}/2)*2:trunc(ih*${cropHeight.toFixed(5)}/2)*2:trunc(iw*${recipe.cropLeft.toFixed(5)}/2)*2:trunc(ih*${recipe.cropTop.toFixed(5)}/2)*2`);
  const size = outputDimensions(recipe, width, height);
  filters.push(`scale=${size.width}:${size.height}:flags=lanczos`);
  if (recipe.denoise === 'Balanced' && recipe.denoiseStrength > 0.01) filters.push(`hqdn3d=${recipe.denoiseStrength.toFixed(2)}:${recipe.denoiseStrength.toFixed(2)}:${(recipe.denoiseStrength * 4).toFixed(2)}:${(recipe.denoiseStrength * 4).toFixed(2)}`);
  if (recipe.denoise === 'Fine detail' && recipe.denoiseStrength > 0.01) filters.push(`nlmeans=s=${Math.max(1, recipe.denoiseStrength * 2.4).toFixed(2)}:p=5:r=9`);
  if (recipe.sharpen === 'Natural' && recipe.sharpenStrength > 0.01) filters.push(`unsharp=5:5:${recipe.sharpenStrength.toFixed(2)}:5:5:0`);
  if (recipe.sharpen === 'Adaptive' && recipe.sharpenStrength > 0.01) filters.push(`cas=${Math.min(1, recipe.sharpenStrength).toFixed(2)}`);
  const color = colorPipeline(recipe, colorSpace);
  filters.push(...color.filters);
  if (recipe.deband) filters.push(debandFilter);
  if (recipe.motion !== 'Original') filters.push(`minterpolate=fps=${recipe.motion === '60 fps' ? 60 : 30}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
  if (recipe.fade) filters.push('fade=t=in:st=0:d=0.20', `fade=t=out:st=${Math.max(0, request.clip.end - request.clip.start - 0.25).toFixed(3)}:d=0.25`);
  if (recipe.reverse) filters.push('reverse');
  return filters;
}

function compatibilityArguments(request: ExportRequest, outputPath: string) {
  const { clip, source } = request;
  // -noautorotate: rotation is the recipe's job, as in VapourSynth (BestSource ignores rotation metadata).
  const args = ['-hide_banner', '-y', '-noautorotate', '-ss', clip.start.toFixed(6), '-t', (clip.end - clip.start).toFixed(6), '-i', source.sourcePath, '-vf', compatibilityFilters(request).join(',')];
  if (clip.recipe.reverse) args.push('-af', 'areverse');
  args.push(...codecArguments(clip.recipe), ...colorPipeline(clip.recipe, source.sourceAnalysis.colorSpace).encoding, '-progress', 'pipe:2', outputPath);
  return args;
}

function compatibilityReason(recipe: ClipRecipe, failure: string) {
  return [failure,
    recipe.deinterlace.startsWith('QTGMC') && `QTGMC was replaced by FFmpeg Bwdif at ${recipe.deinterlace === 'QTGMC 30' ? 'single' : 'double'} field rate.`,
    recipe.deinterlace === 'Inverse Telecine' && 'VFM/VDecimate was replaced by fieldmatch/decimate.',
    recipe.restoration !== 'Off' && 'Descale restoration was replaced by Lanczos.',
    recipe.denoise !== 'Off' && 'BM3D was replaced by HQDN3D/NLMeans.',
    recipe.sharpen !== 'Off' && 'VapourSynth CAS was replaced by FFmpeg sharpening.',
    recipe.motion !== 'Original' && 'MVTools FlowFPS was replaced by minterpolate.',
  ].filter(Boolean).join(' ');
}

function runFfmpeg(command: string, args: string[], duration: number, signal: AbortSignal, onProgress: (percent: number, message: string) => void, message: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawnTool(command, args, signal);
    let errors = '';
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      errors = `${errors}${text}`.slice(-16000);
      const matches = [...text.matchAll(/out_time_ms=(\d+)/g)];
      const elapsed = Number(matches.at(-1)?.[1] ?? 0);
      if (elapsed) onProgress(Math.min(99, elapsed / 10_000 / Math.max(0.01, duration)), message);
    });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(errors.trim() || `ffmpeg exited with code ${code}`)));
  });
}

async function runVapourSynth(request: ExportRequest, scriptPath: string, outputPath: string, signal: AbortSignal, onProgress: (percent: number, message: string) => void, ffmpegArgs = vapourSynthFfmpegArguments(request, outputPath)) {
  const vspipeCommand = await executable('vspipe');
  const ffmpegCommand = await executable('ffmpeg');
  const vspipe = spawnTool(vspipeCommand, ['-c', 'y4m', '--progress', scriptPath, '-'], signal);
  let errors = '';
  let indexingDone = false;
  const collect = (chunk: Buffer, message: string) => {
    const text = chunk.toString();
    errors = `${errors}${text}`.slice(-16000);
    const matches = [...text.matchAll(/out_time_ms=(\d+)/g)];
    const elapsed = Number(matches.at(-1)?.[1] ?? 0);
    const frames = text.match(/Frame:\s*(\d+)\/(\d+)/i);
    const indexProgress = text.match(/index progress\s*(\d+)%/i);
    if (elapsed) onProgress(Math.min(99, elapsed / 10_000 / Math.max(0.01, request.clip.end - request.clip.start)), message);
    else if (frames) { indexingDone = true; onProgress(Math.min(99, Number(frames[1]) / Math.max(1, Number(frames[2])) * 100), message); }
    else if (indexProgress && !indexingDone) onProgress(Math.min(3, Number(indexProgress[1]) / 100 * 3), `Indexing source (${indexProgress[1]}%) — first export is slow, next ones are fast`);
  };
  vspipe.stderr.on('data', (chunk: Buffer) => collect(chunk, 'VapourSynth is filtering'));
  // ponytail: defer ffmpeg spawn until vspipe emits y4m data — BestSource indexing can stall the pipe for minutes, and ffmpeg fails probing an empty pipe ("Header too large")
  const ffmpegReady = new Promise<ReturnType<typeof spawnTool>>((resolve, reject) => {
    let launched = false;
    vspipe.stdout.once('data', (firstChunk: Buffer) => {
      launched = true;
      const ffmpeg = spawnTool(ffmpegCommand, ffmpegArgs, signal);
      ffmpeg.stdin.on('error', (error: NodeJS.ErrnoException) => { if (error.code !== 'EPIPE') errors = `${errors}${error.message}`.slice(-16000); });
      ffmpeg.stderr.on('data', (chunk: Buffer) => collect(chunk, 'FFmpeg is encoding'));
      ffmpeg.stdin.write(firstChunk);
      vspipe.stdout.pipe(ffmpeg.stdin);
      resolve(ffmpeg);
    });
    vspipe.once('close', (code) => { if (!launched) reject(new Error(errors || `vspipe exited with code ${code} before producing output`)); });
    vspipe.once('error', (error) => { if (!launched) reject(error); });
  });
  const ffmpeg = await ffmpegReady;
  const wait = (child: ReturnType<typeof spawnTool>, name: string) => new Promise<void>((resolve, reject) => {
    child.once('error', (error) => { stopChild(vspipe); stopChild(ffmpeg); reject(error); });
    child.once('close', (code) => {
      if (code === 0) resolve();
      else { stopChild(vspipe); stopChild(ffmpeg); reject(new Error(errors || `${name} exited with code ${code}`)); }
    });
  });
  await Promise.all([wait(vspipe, 'vspipe'), wait(ffmpeg, 'ffmpeg')]);
}

async function validateVideo(outputPath: string, expectedDuration: number, signal: AbortSignal) {
  if ((await stat(outputPath)).size <= 1024) throw new Error('The encoder produced an empty or incomplete output.');
  const analysis = await probeMedia(outputPath, signal);
  const tolerance = Math.max(0.35, Math.min(1, expectedDuration * 0.15));
  if (!analysis.width || !analysis.height || Math.abs(analysis.duration - expectedDuration) > tolerance) throw new Error('The encoded file failed duration or dimension validation.');
  await capture(await executable('ffmpeg'), ['-v', 'error', '-sseof', '-0.25', '-i', outputPath, '-frames:v', '1', '-f', 'null', '-'], signal);
}

async function uniqueFrameFolder(outputPath: string) {
  const base = path.join(path.dirname(outputPath), `${path.basename(outputPath, path.extname(outputPath))} PNG Frames`);
  for (let suffix = 0; ; suffix += 1) {
    const candidate = suffix ? `${base} ${suffix + 1}` : base;
    try { await access(candidate); } catch { await mkdir(candidate, { recursive: true }); return candidate; }
  }
}

async function extractFrames(request: ExportRequest, outputPath: string, signal: AbortSignal, onProgress: (percent: number, message: string) => void) {
  const folder = await uniqueFrameFolder(outputPath);
  const args = ['-hide_banner', '-y', '-i', outputPath, '-map', '0:v:0'];
  if (request.clip.recipe.frameExtraction === 'Custom frame rate') args.push('-vf', `fps=${Math.max(0.01, request.clip.recipe.frameFps).toFixed(3)}`);
  else args.push('-fps_mode', 'passthrough');
  args.push('-progress', 'pipe:2', path.join(folder, 'frame-%06d.png'));
  try {
    await runFfmpeg(await executable('ffmpeg'), args, request.clip.end - request.clip.start, signal, onProgress, 'Extracting processed PNG frames');
    if (!(await readdir(folder)).some((name) => name.toLowerCase().endsWith('.png'))) throw new Error('PNG extraction completed without producing frames.');
    return folder;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

export async function processClip(request: ExportRequest, outputPath: string, signal: AbortSignal, onProgress: (percent: number, message: string) => void): Promise<ProcessingResult> {
  onProgress(1, 'Preparing export workspace');
  const work = await mkdtemp(path.join(tmpdir(), 'vapormint-'));
  const script = compileVapourSynthScript(request);
  const scriptPath = path.join(work, `${request.clip.id}.vpy`);
  const extension = path.extname(outputPath);
  const partialPath = path.join(path.dirname(outputPath), `${path.basename(outputPath, extension)}.partial-${request.clip.id}${extension}`);
  await writeFile(scriptPath, script, 'utf8');
  let engine: ProcessingResult['engine'] = 'VapourSynth';
  let fallbackReason: string | undefined;
  try {
    try {
      if (indexing.has(request.source.sourcePath)) {
        onProgress(2, 'Finishing the source index — only the first export of a new video waits for this');
        await Promise.race([sourceIndexed(request.source.sourcePath), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))]);
      }
      onProgress(4, 'Starting VapourSynth pipeline');
      await runVapourSynth(request, scriptPath, partialPath, signal, (percent, message) => onProgress(4 + percent * 0.74, message));
    } catch (error) {
      if (signal.aborted) throw error;
      const failure = error instanceof Error ? error.message : String(error);
      if (request.clip.recipe.fallbackMode === 'Strict VapourSynth') throw new Error(`Strict VapourSynth export stopped: ${failure} No compatibility file was substituted.`);
      await rm(partialPath, { force: true });
      engine = 'FFmpeg compatibility';
      fallbackReason = compatibilityReason(request.clip.recipe, failure);
      onProgress(4, 'VapourSynth failed; running labeled compatibility export');
      await runFfmpeg(await executable('ffmpeg'), compatibilityArguments(request, partialPath), request.clip.end - request.clip.start, signal, (percent, message) => onProgress(4 + percent * 0.74, message), 'Compatibility export');
    }
    onProgress(80, 'Validating completed video');
    await validateVideo(partialPath, request.clip.end - request.clip.start, signal);
    onProgress(84, 'Finalizing output file');
    await rename(partialPath, outputPath);
    const warnings: string[] = [];
    if (request.clip.recipe.saveVapourSynthScript) try {
      await writeFile(path.join(path.dirname(outputPath), `${path.basename(outputPath, extension)}.vpy`), script, 'utf8');
    } catch (error) {
      warnings.push(`The master was saved, but its VapourSynth script could not be written: ${error instanceof Error ? error.message : String(error)}`);
    }
    let pngFramesPath: string | undefined;
    if (request.clip.recipe.extractFrames) try {
      pngFramesPath = await extractFrames(request, outputPath, signal, (percent, message) => onProgress(86 + percent * 0.13, message));
    } catch (error) {
      warnings.push(signal.aborted ? 'The master was saved; PNG extraction was cancelled and partial frames were removed.' : `The master was saved, but PNG extraction failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const completeMessage = engine === 'VapourSynth' ? 'VapourSynth export complete' : 'Compatibility export complete';
    onProgress(100, warnings.length ? `${completeMessage} with a warning` : completeMessage);
    return { engine, fallbackReason, pngFramesPath, warnings };
  } finally {
    await rm(partialPath, { force: true });
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * M3: render a short preview of the clip range with the candidate PreviewSettings
 * applied (via the FFmpeg compatibility filter chain, which is fast and needs no VS
 * plugin bundle), then run the analysis brain on that preview and return the
 * measured pixel evidence. This is the `renderAndAnalyze` closure for the
 * self-tuning loop.
 */
export async function tunePreview(request: ExportRequest, settings: PreviewSettings, signal: AbortSignal, onProgress: (percent: number, message: string) => void): Promise<PixelEvidence> {
  const { clip, source } = request;
  const duration = Math.max(0, clip.end - clip.start);
  const previewSeconds = Math.min(3, Math.max(0.2, duration));
  const candidate: ClipRecipe = {
    ...clip.recipe,
    deinterlace: settings.deinterlace ? 'Bwdif' : 'Off',
    denoise: settings.denoise ? 'Balanced' : 'Off',
    denoiseStrength: settings.denoise ? 0.8 : clip.recipe.denoiseStrength,
    deband: settings.deband,
    // Sharpening is a look, not a defect fix; keep it out of the measured preview so it can't read as noise.
    sharpen: 'Off',
    // Measure the processing at source resolution, not after shrinking to e.g. 268×150:
    // downscaling inflates neighbour-diff, so tiny outputs always read "noisy" → denoise only.
    masterSize: 'Source',
  };
  const candidateRequest: ExportRequest = { ...request, clip: { ...clip, recipe: candidate } };
  const work = await mkdtemp(path.join(tmpdir(), 'lq-tune-preview-'));
  const previewPath = path.join(work, 'preview.mp4');
  try {
    onProgress(5, 'Rendering short preview with candidate settings');
    const args = [
      '-hide_banner', '-y', '-noautorotate',
      '-ss', clip.start.toFixed(6), '-t', previewSeconds.toFixed(6),
      '-i', source.sourcePath,
      '-vf', compatibilityFilters(candidateRequest).join(','),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-an', '-progress', 'pipe:2', previewPath,
    ];
    await runFfmpeg(await executable('ffmpeg'), args, previewSeconds, signal, (pct, msg) => onProgress(Math.min(70, 5 + Math.round(pct * 0.65)), msg), 'Preview render');
    if (!existsSync(previewPath)) throw new Error('The preview render did not produce a file.');
    onProgress(75, 'Analyzing preview pixels');
    const brain = await runBrain(previewPath, { duration: previewSeconds, fps: source.sourceAnalysis.fps }, signal);
    return {
      combPixels: typeof brain.combPixels === 'number' ? brain.combPixels : 0,
      distinctLumaLevels: typeof brain.distinctLumaLevels === 'number' ? brain.distinctLumaLevels : 256,
      neighborDiff: typeof brain.noise === 'number' ? brain.noise : 0,
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Script for one processed frame at `time` (source seconds): the export recipe, cut to that frame. */
export function compileStillScript(request: ExportRequest, time: number) {
  const { clip } = request;
  // ponytail: a still skips motion interpolation and reverse; they change timing, not how one frame looks.
  const still: ExportRequest = { ...request, clip: { ...clip, recipe: { ...clip.recipe, motion: 'Original', reverse: false } } };
  const offset = Math.max(0, Math.min(clip.end, time) - clip.start);
  return compileVapourSynthScript(still).replace('clip.set_output()', `clip = clip[min(clip.num_frames - 1, int(round(${offset.toFixed(6)} * clip.fps_num / clip.fps_den)))]\nclip.set_output()`);
}

/** Renders one processed PNG through the real VapourSynth recipe, for the before/after compare. */
export async function renderStill(request: ExportRequest, time: number, signal: AbortSignal) {
  await sourceIndexed(request.source.sourcePath); // a fresh import may still be indexing in the background
  const work = path.join(tmpdir(), 'vapormint-stills');
  await mkdir(work, { recursive: true });
  const scriptPath = path.join(work, `${request.clip.id}.vpy`);
  const outputPath = path.join(work, `${request.clip.id}.png`);
  await writeFile(scriptPath, compileStillScript(request, time), 'utf8');
  const filters = [...colorPipeline(request.clip.recipe, request.source.sourceAnalysis.colorSpace).filters, ...(request.clip.recipe.deband ? [debandFilter] : [])];
  const args = ['-hide_banner', '-y', '-f', 'yuv4mpegpipe', '-i', 'pipe:0', ...(filters.length ? ['-vf', filters.join(',')] : []), '-frames:v', '1', outputPath];
  await runVapourSynth(request, scriptPath, outputPath, signal, () => undefined, args);
  return outputPath;
}
