export const deinterlaceChoices = ['Off', 'Bwdif', 'Bwdif 2×', 'QTGMC 30', 'QTGMC Balanced', 'QTGMC Quality', 'Inverse Telecine'] as const;
export const outputFormats = ['MP4', 'ProRes 422', 'ProRes 4444'] as const;
export const aspectPresets = [
  'Free',
  'One-column landscape · 540×304',
  'One-column square · 540×540',
  'One-column portrait · 540×675',
  'One-column tall portrait · 540×810',
  'Two-column landscape · 268×151',
  'Two-column square · 268×268',
  'Two-column portrait · 268×350',
  'Two-column tall portrait · 268×400',
  'Three-column landscape · 177×100',
  'Three-column square · 177×177',
  'Three-column portrait · 177×250',
  'RP standard · 268×150',
  'Gif icon · 250×250',
  'RP icon · 100×100',
  'Custom',
] as const;
export const masterSizes = ['Source', '1920', '2560', '3840', 'Custom'] as const;
export const looks = ['Natural', 'Crisp', 'Soft / noisy source', 'Native VS detail recovery', 'Custom'] as const;

export type DeinterlaceChoice = typeof deinterlaceChoices[number];
export type OutputFormat = typeof outputFormats[number];
export type AspectPreset = typeof aspectPresets[number];
export type MasterSize = typeof masterSizes[number];
export type StudioLook = typeof looks[number];
export type ViewName = 'home' | 'find' | 'process' | 'settings';
export type DownloadBrowser = 'none' | 'edge' | 'chrome' | 'firefox' | 'brave';

export type GuidanceConfidence = 'High' | 'Medium' | 'Low';

export interface ScanEvidence {
  sampledWindows: number;
  sampledSeconds: number;
  topFirst: number;
  bottomFirst: number;
  progressive: number;
  uncertain: number;
  repeatedFields: number;
  classification: 'Progressive' | 'Interlaced' | 'Mixed or uncertain';
  confidence: GuidanceConfidence;
}

export interface FrameTimingEvidence {
  sampledWindows: number;
  frames: number;
  kind: 'Constant sample' | 'Variable sample' | 'Telecine' | 'Unknown';
  confidence: GuidanceConfidence;
  detail: string;
}

export interface SourceGuidanceItem {
  title: string;
  confidence: GuidanceConfidence;
  evidence: string;
  recommendation: string;
  check: string;
}

export interface SourceAnalysis {
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  format: string;
  pixelFormat: string;
  bitDepth: number;
  bitrate: number;
  colorSpace: string;
  colorTransfer: string;
  colorPrimaries?: string;
  colorRange?: string;
  chromaLocation?: string;
  hdr: 'SDR' | 'HDR PQ' | 'HDR HLG' | 'Unknown';
  scanType: 'Progressive' | 'Interlaced' | 'Unknown';
  fieldOrder: string;
  variableFrameRate: boolean;
  scanEvidence?: ScanEvidence;
  frameTiming?: FrameTimingEvidence;
  scanSample?: string;
  decodeIssue?: string;
  openingIssue?: string;
  freezeSample?: string;
  banding?: number;
  bandingNote?: string;
  noise?: number;
  // Raw luma evidence the self-tuning preview loop reads (mirrors the Rust
  // PixelEvidence). combPixels = median interlaced comb count; distinctLumaLevels
  // = median distinct luma byte levels (low = collapsed palette / banding).
  combPixels?: number;
  distinctLumaLevels?: number;
  qualitySummary: string;
}

export interface StudioSource {
  id: string;
  sourcePath: string;
  playbackPath?: string;
  thumbnailPath?: string;
  fileUrl: string;
  thumbnailUrl?: string;
  displayName: string;
  episodeLabel: string;
  progress: number;
  finished: boolean;
  missing: boolean;
  sourceAnalysis: SourceAnalysis;
}

export interface ClipRecipe {
  cropTop: number;
  cropBottom: number;
  cropLeft: number;
  cropRight: number;
  aspectPreset: AspectPreset;
  customRatioWidth: number;
  customRatioHeight: number;
  masterSize: MasterSize;
  masterWidth: number;
  masterHeight?: number;
  look: StudioLook;
  deinterlace: DeinterlaceChoice;
  fieldOrder: 'Auto' | 'Top first' | 'Bottom first';
  restoration: 'Off' | 'Debilinear' | 'Debicubic';
  rotation: 0 | 90 | 180 | 270;
  motion: 'Original' | '30 fps' | '60 fps';
  denoise: 'Off' | 'Balanced' | 'Fine detail';
  denoiseStrength: number;
  sharpen: 'Off' | 'Natural' | 'Adaptive';
  sharpenStrength: number;
  deband: boolean;
  reverse: boolean;
  fade: boolean;
  extractFrames: boolean;
  frameExtraction: 'Every processed frame' | 'Custom frame rate';
  frameFps: number;
  outputFormat: OutputFormat;
  saveVapourSynthScript: boolean;
  fallbackMode: 'Strict VapourSynth' | 'Allow FFmpeg fallback';
  colorManagement: 'Auto' | 'SDR Rec.709' | 'Convert 601 to 709' | 'HDR PQ to SDR' | 'HDR HLG to SDR' | 'Preserve';
}

export interface SessionClip {
  preserveImportedRecipe?: boolean;
  id: string;
  sourceId: string;
  name: string;
  start: number;
  end: number;
  completed: boolean;
  thumbnailUrl?: string;
  /** The recipe patch the last self-tune applied; drives the AUTO tags. */
  selfTuned?: Partial<ClipRecipe>;
  outputPath?: string;
  processingEngine?: string;
  fallbackReason?: string;
  outputWarnings?: string[];
  pngFramesPath?: string;
  receiptPath?: string;
  recipe: ClipRecipe;
}

export interface StudioSession {
  version: 6;
  id: string;
  name: string;
  created: string;
  updated: string;
  sources: StudioSource[];
  activeSourceId?: string;
  clips: SessionClip[];
  watchFolders: string[];
  downloadPath?: string;
  exportPath?: string;
}

export interface ProjectCard {
  id: string;
  name: string;
  updated: string;
  thumbnailUrl?: string;
  sourceCount: number;
  clipCount: number;
  completedCount: number;
}

export interface StudioPreferences {
  libraryPath: string;
  downloadPath: string;
  exportPath: string;
  expertMode: boolean;
  /** Write a .receipt.json next to each export. Off unless true. */
  writeReceipts?: boolean;
  theme?: 'dark' | 'light';
  palette?: 'default' | 'cinema' | 'ocean';
  onboardingComplete?: boolean;
  activeProjectId?: string;
  /** App version the user last saw the changelog for. */
  lastUpdatedVersion?: string;
}

export interface WorkspaceState {
  session: StudioSession;
  projects: ProjectCard[];
  preferences: StudioPreferences;
}

export interface ExportProgress {
  clipId: string;
  percent: number;
  message: string;
}

export interface ExportRequest {
  source: StudioSource;
  clip: SessionClip;
  projectName: string;
  exportRoot: string;
}

export interface TaskProgress {
  percent: number;
  message: string;
}

export interface RuntimeStatus {
  ffmpeg: boolean;
  ffprobe: boolean;
  vspipe: boolean;
  ytDlp: boolean;
  vapourSynthPlugins: boolean;
  /** Parsed version strings for the tools that responded (empty/omitted if the tool
   *  was missing or the version line was unparseable). Displayed in Settings → Local
   *  pipeline so the user can see exactly what's bundled. Booleans stay the health
   *  signal; versions are the human-facing detail. */
  versions?: {
    ffmpeg?: string;
    ffprobe?: string;
    ytDlp?: string;
    vapourSynth?: string;
  };
  error?: string;
}

// A render receipt is the verifiable record of a completed export: the exact
// source, recipe, engine, and outputs — persisted as JSON next to the master so
// a finished job can be audited or reproduced later. Ported from the Rust
// rebuild's cf-domain Receipt model (M5).
export interface RenderReceipt {
  version: 1;
  clipId: string;
  clipName: string;
  rendered: string;
  sourcePath: string;
  sourceLabel: string;
  source: {
    width: number;
    height: number;
    fps: number;
    duration: number;
    codec: string;
    pixelFormat: string;
    bitDepth: number;
    hdr: string;
    scanType: string;
    fieldOrder: string;
    banding?: number;
    noise?: number;
  };
  recipe: ClipRecipe;
  engine: 'VapourSynth' | 'FFmpeg compatibility';
  fallbackReason?: string;
  outputs: {
    masterPath: string;
    vapourSynthScript?: string;
    pngFramesFolder?: string;
  };
  warnings: string[];
  clipRange: { start: number; end: number };
}

export function downloadCookieArguments(browser: DownloadBrowser = 'none') {
  if (!['none', 'edge', 'chrome', 'firefox', 'brave'].includes(browser)) throw new Error('That browser is not supported for video sign-in.');
  return browser === 'none' ? [] : ['--cookies-from-browser', browser];
}

export function downloadFailureMessage(stderr: string, browser: DownloadBrowser = 'none') {
  if (/sign in to confirm you.{0,8}re not a bot|use --cookies-from-browser|authentication.*cookies/i.test(stderr)) return browser === 'none'
    ? 'YouTube requires browser sign-in for this video. Retry and choose a browser where you are signed into YouTube.'
    : `YouTube did not accept the ${browser} sign-in. Confirm YouTube is signed in there, close the browser, and retry or choose another browser.`;
  if (/could not copy chrome cookie database|failed to decrypt|could not find.*cookies|cookie.*database.*locked/i.test(stderr)) return `The ${browser} sign-in could not be read. Close the browser completely and retry, or choose another signed-in browser.`;
  const detail = stderr.split(/\r?\n/).map((line) => line.trim()).reverse().find((line) => /^ERROR:/i.test(line))?.replace(/^ERROR:\s*/i, '');
  return `Download failed. ${detail || 'Check the public link and try again.'}`;
}

/** Parses an HTTP Range header for a file of `total` bytes. No header → whole file; unsatisfiable → null. */
export function byteRange(header: string | null | undefined, total: number) {
  if (!header) return { start: 0, end: total - 1 };
  const match = header.match(/bytes=(\d*)-(\d*)/);
  if (!match || (!match[1] && !match[2])) return null;
  // "bytes=-500" is a suffix range: the last 500 bytes.
  const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  return start < total && start <= end ? { start, end } : null;
}

export function assertPublicVideoUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('That is not a valid public video URL.'); }
  const host = url.hostname.toLowerCase();
  const privateHost = host === 'localhost' || host.endsWith('.local') || host === '::1' || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^(fc|fd|fe80):/i.test(host);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || privateHost) throw new Error('Only public HTTP or HTTPS video links can be downloaded.');
  return url.href;
}

export interface ReelClip {
  url: string;
  poster?: string;
  start: number;
  end: number;
}

export interface DesktopApi {
  loadWorkspace(): Promise<WorkspaceState>;
  loadReelClips(): Promise<ReelClip[]>;
  createProject(name: string): Promise<WorkspaceState>;
  openProject(id: string): Promise<WorkspaceState>;
  renameProject(id: string, name: string): Promise<WorkspaceState>;
  deleteProject(id: string): Promise<WorkspaceState | null>;
  saveSession(session: StudioSession): Promise<void>;
  importVideos(session: StudioSession, mode: 'files' | 'season' | 'watch'): Promise<{ sources: StudioSource[]; watchFolder?: string }>;
  reanalyzeSource(sourcePath: string): Promise<SourceAnalysis>;
  sourceWaveform(sourceId: string): Promise<number[]>;
  downloadVideo(session: StudioSession, url: string, downloadFolder?: string, browser?: DownloadBrowser): Promise<StudioSource>;
  savePreferences(preferences: StudioPreferences): Promise<StudioPreferences>;
  changeLibrary(session: StudioSession, libraryPath: string): Promise<WorkspaceState | null>;
  chooseLocation(kind: 'libraryPath' | 'downloadPath' | 'exportPath', current: string): Promise<string | null>;
  exportClip: (request: ExportRequest) => Promise<SessionClip>;
  readReceipt: (receiptPath: string) => Promise<RenderReceipt | null>;
  showInFolder: (filePath: string) => Promise<void>;
  tunePreview: (request: ExportRequest, settings: PreviewSettings) => Promise<PixelEvidence>;
  /** One processed frame at `time` through the real recipe; resolves to a local-media URL. */
  renderStill: (request: ExportRequest, time: number) => Promise<string>;
  onPreviewTuneProgress: (callback: (prog: { percent: number; message: string }) => void) => () => void;
  cancelTask(): Promise<void>;
  cancelTune(): Promise<void>;
  runtimeStatus(): Promise<RuntimeStatus>;
  onExportProgress(callback: (progress: ExportProgress) => void): () => void;
  onTaskProgress(callback: (progress: TaskProgress) => void): () => void;
  onWatchSources(callback: (sources: StudioSource[]) => void): () => void;
  checkForUpdates(): Promise<UpdateInfo>;
  applyUpdate(): Promise<void>;
  restartUpdate(): Promise<void>;
  onUpdateProgress(callback: (info: UpdateInfo) => void): () => void;
  checkToolUpdates(): Promise<ToolVersionInfo[]>;
  updateTool(name: string): Promise<{ ok: boolean; message: string; version?: string }>;
}

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : fallback;

const finite = (value: unknown, fallback: number) => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const legacyAspectPresets: Record<string, AspectPreset> = {
  '16:9': 'One-column landscape · 540×304',
  Square: 'One-column square · 540×540',
  'Portrait 4:5': 'One-column portrait · 540×675',
  'Tall 2:3': 'One-column tall portrait · 540×810',
  Classic: 'Custom',
};

/** Fill every recipe field. A missing or unknown value keeps the default instead of `undefined`, which used to crash the Process screen. */
export function normalizeRecipe(raw?: (Partial<ClipRecipe> & { fadeIn?: boolean; fadeOut?: boolean }) | null): ClipRecipe {
  const base = defaultRecipe();
  const legacy = raw ?? {};
  const aspectRaw = typeof legacy.aspectPreset === 'string' ? legacyAspectPresets[legacy.aspectPreset] ?? legacy.aspectPreset : undefined;
  const outputRaw = legacy.outputFormat === ('PNG Sequence' as OutputFormat) ? 'ProRes 422' : legacy.outputFormat;
  const denoiseRaw = legacy.denoise === ('Quality' as ClipRecipe['denoise']) ? 'Fine detail' : legacy.denoise;
  const rotation = ([0, 90, 180, 270] as const).find((value) => value === legacy.rotation);
  return {
    cropTop: finite(legacy.cropTop, base.cropTop),
    cropBottom: finite(legacy.cropBottom, base.cropBottom),
    cropLeft: finite(legacy.cropLeft, base.cropLeft),
    cropRight: finite(legacy.cropRight, base.cropRight),
    aspectPreset: oneOf(aspectRaw, aspectPresets, base.aspectPreset),
    customRatioWidth: Math.max(1, finite(legacy.customRatioWidth, base.customRatioWidth)),
    customRatioHeight: Math.max(1, finite(legacy.customRatioHeight, base.customRatioHeight)),
    masterSize: oneOf(legacy.masterSize, masterSizes, base.masterSize),
    masterWidth: Math.max(1, finite(legacy.masterWidth, base.masterWidth)),
    masterHeight: legacy.masterHeight == null ? undefined : finite(legacy.masterHeight, 0) || undefined,
    look: oneOf(legacy.look, looks, base.look),
    deinterlace: oneOf(legacy.deinterlace, deinterlaceChoices, base.deinterlace),
    fieldOrder: oneOf(legacy.fieldOrder, ['Auto', 'Top first', 'Bottom first'] as const, base.fieldOrder),
    restoration: oneOf(legacy.restoration, ['Off', 'Debilinear', 'Debicubic'] as const, base.restoration),
    rotation: rotation ?? base.rotation,
    motion: oneOf(legacy.motion, ['Original', '30 fps', '60 fps'] as const, base.motion),
    denoise: oneOf(denoiseRaw, ['Off', 'Balanced', 'Fine detail'] as const, base.denoise),
    denoiseStrength: finite(legacy.denoiseStrength, base.denoiseStrength),
    sharpen: oneOf(legacy.sharpen, ['Off', 'Natural', 'Adaptive'] as const, base.sharpen),
    sharpenStrength: finite(legacy.sharpenStrength, base.sharpenStrength),
    deband: typeof legacy.deband === 'boolean' ? legacy.deband : base.deband,
    reverse: typeof legacy.reverse === 'boolean' ? legacy.reverse : base.reverse,
    fade: typeof legacy.fade === 'boolean' ? legacy.fade : Boolean(legacy.fadeIn || legacy.fadeOut),
    extractFrames: typeof legacy.extractFrames === 'boolean' ? legacy.extractFrames : base.extractFrames,
    frameExtraction: oneOf(legacy.frameExtraction, ['Every processed frame', 'Custom frame rate'] as const, base.frameExtraction),
    frameFps: Math.max(0.01, finite(legacy.frameFps, base.frameFps)),
    outputFormat: oneOf(outputRaw, outputFormats, base.outputFormat),
    saveVapourSynthScript: typeof legacy.saveVapourSynthScript === 'boolean' ? legacy.saveVapourSynthScript : base.saveVapourSynthScript,
    fallbackMode: oneOf(legacy.fallbackMode, ['Strict VapourSynth', 'Allow FFmpeg fallback'] as const, base.fallbackMode),
    colorManagement: oneOf(legacy.colorManagement, ['Auto', 'SDR Rec.709', 'Convert 601 to 709', 'HDR PQ to SDR', 'HDR HLG to SDR', 'Preserve'] as const, base.colorManagement),
  };
}

export function normalizeSession(value?: (Partial<Omit<StudioSession, 'sources' | 'clips'>> & {
  sources?: Array<Partial<StudioSource> & { sourceAnalysis?: Partial<SourceAnalysis> }>;
  clips?: Array<Partial<SessionClip> & { recipe?: Partial<ClipRecipe> & { fadeIn?: boolean; fadeOut?: boolean } }>;
}) | null): StudioSession {
  const now = new Date().toISOString();
  const session = value ?? {};
  return {
    version: 6,
    id: session.id || crypto.randomUUID(),
    name: session.name?.trim() || 'Untitled Vapormint',
    created: session.created || now,
    updated: session.updated || session.created || now,
    activeSourceId: session.activeSourceId,
    watchFolders: Array.isArray(session.watchFolders) ? session.watchFolders.filter((folder): folder is string => typeof folder === 'string' && folder.length > 0) : [],
    downloadPath: session.downloadPath,
    exportPath: session.exportPath,
    sources: (session.sources ?? []).map((source) => {
      const analysis: Partial<SourceAnalysis> = source.sourceAnalysis ?? {};
      const width = finite(analysis.width, 0);
      const height = finite(analysis.height, 0);
      const fps = finite(analysis.fps, 0);
      return {
        id: source.id || crypto.randomUUID(),
        sourcePath: source.sourcePath || '',
        playbackPath: source.playbackPath,
        thumbnailPath: source.thumbnailPath,
        fileUrl: source.fileUrl || '',
        thumbnailUrl: source.thumbnailUrl,
        displayName: source.displayName || 'Untitled source',
        episodeLabel: source.episodeLabel || source.displayName || 'Untitled source',
        progress: finite(source.progress, 0),
        finished: source.finished ?? false,
        missing: source.missing ?? false,
        sourceAnalysis: {
          ...analysis,
          duration: finite(analysis.duration, 0),
          width,
          height,
          fps,
          codec: analysis.codec ?? 'unknown',
          format: analysis.format ?? 'unknown',
          pixelFormat: analysis.pixelFormat ?? 'unknown',
          bitDepth: finite(analysis.bitDepth, 8),
          bitrate: finite(analysis.bitrate, 0),
          colorSpace: analysis.colorSpace ?? 'unknown',
          colorTransfer: analysis.colorTransfer ?? 'unknown',
          hdr: oneOf(analysis.hdr, ['SDR', 'HDR PQ', 'HDR HLG', 'Unknown'] as const, 'Unknown'),
          scanType: oneOf(analysis.scanType, ['Progressive', 'Interlaced', 'Unknown'] as const, 'Unknown'),
          fieldOrder: analysis.fieldOrder ?? 'unknown',
          variableFrameRate: analysis.variableFrameRate ?? false,
          qualitySummary: analysis.qualitySummary ?? `${width}×${height} · ${fps.toFixed(3)} fps`,
        },
      };
    }),
    clips: (session.clips ?? []).map((clip) => ({
      preserveImportedRecipe: clip.preserveImportedRecipe,
      id: clip.id || crypto.randomUUID(),
      sourceId: clip.sourceId || '',
      name: clip.name?.trim() || 'Clip',
      start: finite(clip.start, 0),
      end: finite(clip.end, 0),
      completed: clip.completed ?? false,
      thumbnailUrl: clip.thumbnailUrl,
      selfTuned: clip.selfTuned,
      outputPath: clip.outputPath,
      processingEngine: clip.processingEngine,
      fallbackReason: clip.fallbackReason,
      outputWarnings: clip.outputWarnings,
      pngFramesPath: clip.pngFramesPath,
      receiptPath: clip.receiptPath,
      recipe: normalizeRecipe(clip.recipe),
    })),
  };
}

export const defaultRecipe = (): ClipRecipe => ({
  cropTop: 0,
  cropBottom: 0,
  cropLeft: 0,
  cropRight: 0,
  aspectPreset: 'Free',
  customRatioWidth: 540,
  customRatioHeight: 400,
  masterSize: 'Source',
  masterWidth: 1920,
  masterHeight: undefined,
  look: 'Custom',
  deinterlace: 'Off',
  fieldOrder: 'Auto',
  restoration: 'Off',
  rotation: 0,
  motion: 'Original',
  denoise: 'Off',
  denoiseStrength: 0,
  sharpen: 'Off',
  sharpenStrength: 0,
  deband: false,
  reverse: false,
  fade: false,
  extractFrames: false,
  frameExtraction: 'Every processed frame',
  frameFps: 30,
  outputFormat: 'ProRes 422',
  saveVapourSynthScript: false,
  fallbackMode: 'Strict VapourSynth',
  colorManagement: 'Auto',
});

export function scanEvidenceFromSamples(samples: string[], sampledSeconds = samples.length * 3): ScanEvidence | undefined {
  const parsed = samples.map((stderr) => [...stderr.matchAll(/Multi frame detection:\s*TFF:\s*(\d+)\s*BFF:\s*(\d+)\s*Progressive:\s*(\d+)\s*Undetermined:\s*(\d+)/g)].at(-1)).filter(Boolean);
  if (!parsed.length) return undefined;
  const totals = parsed.reduce((sum, match) => sum.map((value, index) => value + Number(match?.[index + 1] ?? 0)), [0, 0, 0, 0]);
  const repeatedFields = samples.reduce((sum, stderr) => {
    const match = [...stderr.matchAll(/Repeated Fields:\s*Neither:\s*(\d+)\s*Top:\s*(\d+)\s*Bottom:\s*(\d+)/g)].at(-1);
    return sum + (match ? Number(match[2]) + Number(match[3]) : 0);
  }, 0);
  const [topFirst, bottomFirst, progressive, uncertain] = totals;
  const total = topFirst + bottomFirst + progressive + uncertain;
  if (!total) return undefined;
  const interlaced = topFirst + bottomFirst;
  const dominant = Math.max(interlaced, progressive) / total;
  const classification = dominant < 0.65 ? 'Mixed or uncertain' : interlaced > progressive ? 'Interlaced' : 'Progressive';
  const confidence: GuidanceConfidence = total >= 120 && dominant >= 0.85 && uncertain / total <= 0.15 ? 'High' : total >= 45 && dominant >= 0.65 ? 'Medium' : 'Low';
  return { sampledWindows: parsed.length, sampledSeconds, topFirst, bottomFirst, progressive, uncertain, repeatedFields, classification, confidence };
}

export function frameTimingEvidence(samples: number[][]): FrameTimingEvidence {
  const deltas = samples.flatMap((timestamps) => timestamps.slice(1).map((time, index) => time - timestamps[index]).filter((delta) => delta > 0 && delta < 1));
  if (deltas.length < 12) return { sampledWindows: samples.length, frames: deltas.length + samples.length, kind: 'Unknown', confidence: 'Low', detail: 'Too few decoded timestamps were available to classify frame spacing.' };
  const ordered = [...deltas].sort((a, b) => a - b);
  const median = ordered[Math.floor(ordered.length / 2)];
  const tolerance = Math.max(0.0005, median * 0.02);
  const varying = deltas.filter((delta) => Math.abs(delta - median) > tolerance).length;
  const ratio = varying / deltas.length;
  const kind = ratio > 0.05 ? 'Variable sample' : 'Constant sample';
  const confidence: GuidanceConfidence = deltas.length >= 120 ? 'High' : deltas.length >= 45 ? 'Medium' : 'Low';
  return { sampledWindows: samples.length, frames: deltas.length + samples.length, kind, confidence, detail: `${varying} of ${deltas.length} sampled frame intervals differed from the ${median.toFixed(6)}s median by more than ${tolerance.toFixed(6)}s.` };
}

export function sourceGuidanceItems(analysis: SourceAnalysis): SourceGuidanceItem[] {
  const scan = analysis.scanEvidence;
  const metadataScan = analysis.scanType === 'Unknown' ? `Field-order metadata is unknown.` : `Field-order metadata says ${analysis.scanType.toLowerCase()} (${analysis.fieldOrder}).`;
  const scanEvidence = scan ? `${metadataScan} ${scan.sampledWindows} windows / ${scan.sampledSeconds}s measured ${scan.topFirst + scan.bottomFirst} interlaced, ${scan.progressive} progressive, and ${scan.uncertain} uncertain frames.` : `${metadataScan} ${analysis.scanSample ?? 'No distributed cadence sample is stored for this source.'}`;
  const cadenceAgrees = Boolean(scan && scan.classification === analysis.scanType && scan.confidence === 'High');
  const cadenceRecommendation = cadenceAgrees && analysis.scanType === 'Interlaced' ? 'QTGMC 30 (single rate) is the gif-maker default and is visibly sharper; Bwdif is the fast choice for low-RAM PCs, and QTGMC 60 suits fast stage clips. Compare on a moving edge before committing.' : 'Leave cadence processing off unless the self-tune preview measures combing on moving edges.';
  const items: SourceGuidanceItem[] = [{ title: scan?.classification === 'Mixed or uncertain' ? 'Cadence needs review' : `${scan?.classification ?? analysis.scanType} cadence`, confidence: scan?.confidence ?? 'Low', evidence: scanEvidence, recommendation: cadenceRecommendation, check: 'Inspect motion, diagonal edges, and scene changes for combing, judder, or cadence shifts.' }];
  if (scan?.repeatedFields) items.push({ title: 'Possible repeated-field cadence', confidence: 'Low', evidence: `${scan.repeatedFields} repeated fields appeared in sampled windows. This alone does not confirm telecine.`, recommendation: 'Keep inverse telecine off unless a dedicated VFM/VDecimate check and playback both show a stable film cadence.', check: 'Step through motion and cuts; look for a consistent repeated-frame pattern rather than isolated duplicates.' });
  const timing = analysis.frameTiming;
  items.push({ title: timing?.kind ?? (analysis.variableFrameRate ? 'Possible variable timing' : 'Frame timing not verified'), confidence: timing?.confidence ?? 'Low', evidence: timing?.detail ?? 'This older analysis only compared nominal and average frame-rate tags.', recommendation: timing?.kind === 'Telecine' ? 'A steady 3:2 repeated-frame pattern was measured: Inverse Telecine removes the duplicate frames and the judder they cause.' : timing?.kind === 'Variable sample' ? 'Preserve original timing and verify mark/export sync; motion interpolation is not a VFR repair.' : 'Preserve original motion unless playback shows a problem.', check: 'Check lip sync, cuts, and the exact in/out frames after export.' });
  const colorTags = `Transfer ${analysis.colorTransfer || 'unknown'}; primaries ${analysis.colorPrimaries || 'unknown'}; matrix ${analysis.colorSpace || 'unknown'}; range ${analysis.colorRange || 'unknown'}; chroma ${analysis.chromaLocation || 'unknown'}.`;
  items.push({ title: analysis.hdr === 'Unknown' ? 'Color tags incomplete' : analysis.hdr, confidence: analysis.hdr === 'Unknown' ? 'Low' : 'High', evidence: colorTags, recommendation: analysis.hdr === 'HDR PQ' || analysis.hdr === 'HDR HLG' ? `Use ${analysis.hdr} tone mapping for an SDR master.` : /601|smpte170m/i.test(analysis.colorSpace) ? 'Convert explicit Rec.601 matrix tags to Rec.709 for an HD SDR master.' : analysis.hdr === 'Unknown' ? 'Keep color treatment conservative and verify rather than assuming Rec.709.' : 'Keep SDR color unless the image visibly indicates bad or missing tags.', check: 'Review skin tones, neutral grays, shadows, and highlight roll-off.' });
  if (analysis.decodeIssue) items.push({ title: 'Sample decode warning', confidence: 'High', evidence: analysis.decodeIssue, recommendation: 'Do not treat freeze detection as corruption. Recheck the source or run a full decode-integrity scan before export.', check: 'Visit the reported regions and look for corruption, stalls, or missing frames.' });
  const freeze = analysis.freezeSample || analysis.openingIssue;
  if (freeze) items.push({ title: 'Low-motion section found', confidence: 'Medium', evidence: analysis.freezeSample ?? analysis.openingIssue ?? '', recommendation: 'Treat this as a review marker; intentional stills and title cards are common.', check: 'Play through the sampled region and confirm whether it is intentionally static.' });
  if (analysis.banding !== undefined || analysis.noise !== undefined) {
    const measured = [
      analysis.noise !== undefined ? `noise ${analysis.noise}` : '',
      analysis.banding !== undefined ? `banding ${analysis.banding}` : '',
    ].filter(Boolean).join(', ');
    const recommendation = analysis.banding !== undefined && analysis.banding >= 20 ? 'Strong banding was measured — self-tune enables Deband automatically. Verify in gradients and sky areas.' : analysis.banding !== undefined && analysis.banding >= 8 ? 'Mild banding was measured: enable Deband only if you can see it at full size.' : analysis.noise !== undefined && analysis.noise >= 12 ? 'High noise was measured: self-tune uses a stronger denoise (Balanced) for this source.' : analysis.noise !== undefined && analysis.noise >= 8 ? 'Moderate noise was measured: self-tune raises the denoise strength to match.' : 'Noise and banding are low: self-tune keeps just the light default denoise and sharpen.';
    items.push({ title: 'Detail treatment measured', confidence: 'Medium', evidence: `${measured} ${analysis.bandingNote ? `(${analysis.bandingNote})` : ''} from a distributed decode of ${analysis.width}x${analysis.height} frames.`, recommendation, check: 'Check faces, hair, text, gradients, and fast motion at 100%. Self-tune adds light denoise and sharpen by default; lower them if skin looks plastic or edges get bright halos.' });
  } else {
    items.push({ title: 'Detail treatment requires your eyes', confidence: 'High', evidence: 'Resolution and container bitrate do not measure noise, sharpness, blocking, or banding reliably across different scenes.', recommendation: 'Self-tune adds light denoise and sharpen (the gif-maker default). Deband and motion smoothing stay off until the shot visibly needs them.', check: 'Check faces, hair, text, gradients, and fast motion at 100%.' });
  }
  return items;
}

export function sourceVerdict(analysis: SourceAnalysis) {
  const scan = analysis.scanEvidence;
  const cadence = scan?.classification === 'Interlaced' && scan.confidence === 'High' && analysis.scanType === 'Interlaced' ? 'Interlacing confirmed — deinterlacing is enabled.' : scan?.classification === 'Progressive' && scan.confidence === 'High' && analysis.scanType === 'Progressive' ? 'Progressive (normal) footage — no deinterlacing needed.' : 'Cadence not confirmed by the source scan. Self-tune measures combing on the rendered preview and turns on QTGMC 30 if it finds any; Re-tune measures again.';
  const color = analysis.hdr === 'HDR PQ' || analysis.hdr === 'HDR HLG' ? ` ${analysis.hdr} transfer is explicitly tagged.` : '';
  return `${cadence}${color}`;
}

// Honest, plain-language callouts that reconcile the *container tag* with what the
// decoded pixels actually show. Ported from the Rust rebuild's cf-advisor `pixel_advice`.
// Each item is conservative: it states what was measured, not a command, and it only
// fires when there is a real disagreement or a high-confidence reading worth surfacing.
export function pixelAdvice(analysis: SourceAnalysis): string[] {
  const scan = analysis.scanEvidence;
  const cls = scan?.classification ?? analysis.scanType;
  const hc = scan?.confidence === 'High' || scan?.confidence === 'Medium';
  return ([
    analysis.scanType === 'Interlaced' && cls === 'Progressive' && hc && `Tagged interlaced, but the sampled frames look progressive. ${scan ? `${scan.progressive} of ${scan.progressive + scan.topFirst + scan.bottomFirst} sampled windows were progressive.` : ''} You may not need deinterlacing — verify in playback.`,
    analysis.scanType === 'Progressive' && cls === 'Interlaced' && scan?.confidence === 'High' && 'Tagged progressive, but the decoded pixels show interlacing. Combing is likely present; self-tune checks the preview and turns on QTGMC 30 if it sees it.',
    cls === 'Mixed or uncertain' && scan && 'The cadence mixes interlaced and progressive windows. Treat it as a review, not a defect: self-tune only deinterlaces if the preview shows combing; pick QTGMC 30 yourself if playback still does.',
    analysis.banding !== undefined && analysis.banding >= 20 && `Strong banding was measured in decoded gradients (${analysis.banding} on a 0–100 scale). Deband smooths sky, skin, and matte areas — self-tune enables it automatically for this level.`,
    analysis.banding !== undefined && analysis.banding >= 8 && analysis.banding < 20 && `Mild banding was measured (${analysis.banding}). It may be subtle in playback; enable Deband only if you can see it at full size.`,
    analysis.noise !== undefined && analysis.noise >= 12 && `Moderate-to-high noise was measured (${analysis.noise}). Self-tune uses a stronger denoise (Balanced) to tidy shadows and grain; lower it if skin looks plastic.`,
    analysis.noise !== undefined && analysis.noise >= 8 && analysis.noise < 12 && `Mild noise was measured (${analysis.noise}). Self-tune raises the denoise strength a little; turn denoise Off if you want the grain.`,
    (analysis.hdr === 'HDR PQ' || analysis.hdr === 'HDR HLG') && `${analysis.hdr} is explicitly tagged. Convert it to SDR for an SDR master, or keep the HDR signal if your target is HDR.`,
    analysis.height > 0 && analysis.height < 720 && `Source is ${analysis.width}×${analysis.height}. Processing cannot recover detail from a low-resolution original — keep sharpening gentle and avoid upscaling beyond the source dimensions.`,
    (analysis.openingIssue || analysis.freezeSample) && 'The decoder flagged a low-motion region. That is a review marker, not a defect: intentional stills and title cards are common. Play the region to confirm.',
    analysis.bitrate > 0 && analysis.bitrate < 1500 && analysis.height >= 720 && `The container bitrate is only ${Math.round(analysis.bitrate)} kbps for a ${analysis.height}p source. This may be a web rip or re-encode — expect compression artifacts; heavy cleanup can smear what little detail remains.`,
    analysis.noise !== undefined && analysis.noise >= 8 && 'Self-tune pairs light denoise with light sharpening, as most gif makers do. If small subjects or distant shots look rigid or haloed, lower Sharpen first.',
    analysis.scanType === 'Interlaced' && cls === 'Interlaced' && hc && 'This source is interlaced. Self-tune picks QTGMC 30 (the gif-maker default). Try QTGMC 60 for fast stage motion or tiny gifs, or Bwdif on a slow PC.',
  ] as const).filter((n): n is string => typeof n === 'string');
}

export interface SuggestedRecipe {
  name: string;
  confidence: 'High' | 'Medium';
  why: string;
  patch: Partial<ClipRecipe>;
  recommended?: boolean;
}

// Ranked recipe alternatives. Ported from the Rust rebuild's cf-advisor `suggest_recipes`.
// Honest, never random: the recommended plan comes from the measured evidence, and each
// alternative is a *genuinely different* strategy the editor might prefer:
//   * The recommended plan (evidence-based) is always first.
//   * A deinterlace alternative is offered only for a genuinely interlaced source —
//     the Electron model has no Weave, so the honest "hold-rate" option is Bwdif, and the
//     quality/interpolation option is QTGMC Quality. We offer whichever differs from the
//     recommended pick, so the two are never the same recipe in a different name.
//   * An "As-is (no cleanup)" alternative is offered only when the recommended plan
//     applies at least one fix — the editor may want the untouched source.
export function suggestedRecipes(analysis: SourceAnalysis | undefined, recipe?: ClipRecipe): SuggestedRecipe[] {
  if (!analysis) {
    return [{ name: 'Recommended', confidence: 'High', why: 'No source analysis available yet — run the source check to get evidence-based suggestions.', patch: {}, recommended: true }];
  }
  const primary: SuggestedRecipe = {
    name: 'Recommended',
    confidence: 'High',
    why: 'Derived from the measured cadence, banding, and noise evidence.',
    patch: suggestedRecipePatch(analysis, recipe),
    recommended: true,
  };
  const out = [primary];

  // A source is "genuinely interlaced" when the container tag and a high/medium
  // confidence decoded-pixel reading agree on interlacing.
  const scan = analysis.scanEvidence;
  const classification = scan?.classification ?? analysis.scanType;
  const genuinelyInterlaced = analysis.scanType === 'Interlaced' && classification === 'Interlaced' && scan?.confidence !== 'Low';

  const recommendedDeinterlace = (primary.patch.deinterlace ?? 'Off') as DeinterlaceChoice;
  if (genuinelyInterlaced && recommendedDeinterlace !== 'Off') {
    // Tumblr tutorials: QTGMC 30 by default, 60 for stages / small widths / very short clips.
    out.push({ name: 'QTGMC 60', confidence: 'High', why: 'Double rate: smoother motion for fast stage clips, 268/177-wide gifs, and very short clips. Twice the frames and more CPU.', patch: { deinterlace: 'QTGMC Quality' } });
    out.push({ name: 'Bwdif (fast)', confidence: 'High', why: 'Same-rate and much lighter than QTGMC — the pick for low-RAM or slow PCs. Slightly softer on moving edges.', patch: { deinterlace: 'Bwdif' } });
  }

  // The recommended plan "applies a fix" when it enables any cleanup beyond the load.
  const p = primary.patch;
  const appliesAFix = p.deinterlace !== undefined && p.deinterlace !== 'Off'
    || p.denoise !== undefined && p.denoise !== 'Off'
    || (p.sharpen !== undefined && p.sharpen !== 'Off')
    || p.deband === true
    || (p.colorManagement !== undefined && p.colorManagement !== 'Auto');
  if (appliesAFix) {
    out.push({ name: 'As-is (no cleanup)', confidence: 'Medium', why: 'Load and play the source exactly as tagged — skip the recommended cleanup if you want the untouched source.', patch: { deinterlace: 'Off', denoise: 'Off', denoiseStrength: 0, sharpen: 'Off', sharpenStrength: 0, deband: false, motion: 'Original', colorManagement: 'Preserve' } });
  }

  return out;
}

export function suggestedRecipePatch(analysis: SourceAnalysis, recipe?: ClipRecipe): Pick<ClipRecipe, 'look' | 'denoise' | 'denoiseStrength' | 'sharpen' | 'sharpenStrength' | 'deband' | 'motion' | 'deinterlace' | 'fieldOrder' | 'colorManagement'> {
  const confirmedInterlace = analysis.scanType === 'Interlaced' && analysis.scanEvidence?.classification === 'Interlaced' && analysis.scanEvidence.confidence === 'High';
  const banding = analysis.banding ?? 0;
  // Methodology (from the 13 footage-type tutorials): cleanup is only auto-enabled when the
  // brain's distributed decode measured the defect, so the auto recipe is evidence-based and
  // never over-processes a clean source.
  const deband = banding >= 20;
  // Tumblr tutorials (47 of 63 denoise by default, ~45 sharpen almost every gif): light BM3D
  // scaled by measured noise (sigma = 2x strength: ~1.5 clean, ~3 very noisy), plus light CAS
  // scaled down for small widths and after Debilinear (already sharp). Restoration is left to
  // the size choice (Tumblr presets pick Debilinear), so it isn't in this patch.
  const noise = analysis.noise;
  const denoise = noise !== undefined && noise >= 12 ? 'Balanced' : 'Fine detail';
  const width = recipe ? outputDimensions(recipe, analysis.width, analysis.height).width : Infinity;
  const sharpenStrength = (width <= 300 ? 0.3 : 0.45) * (recipe && recipe.restoration !== 'Off' ? 0.7 : 1);
  return {
    look: 'Custom',
    denoise,
    denoiseStrength: noise === undefined ? 0.9 : Math.round(Math.min(1.5, Math.max(0.75, 0.7 + noise / 20)) * 100) / 100,
    sharpen: 'Natural',
    sharpenStrength: Math.round(sharpenStrength * 100) / 100,
    deband,
    motion: 'Original',
    deinterlace: confirmedInterlace ? 'QTGMC 30' : analysis.frameTiming?.kind === 'Telecine' && analysis.frameTiming.confidence === 'High' ? 'Inverse Telecine' : 'Off',
    fieldOrder: /tt|tb/i.test(analysis.fieldOrder) ? 'Top first' : /bb|bt/i.test(analysis.fieldOrder) ? 'Bottom first' : 'Auto',
    colorManagement: analysis.hdr === 'HDR PQ' ? 'HDR PQ to SDR' : analysis.hdr === 'HDR HLG' ? 'HDR HLG to SDR' : /601|smpte170m/i.test(analysis.colorSpace) ? 'Convert 601 to 709' : 'Auto',
  };
}

// ── M3: self-tuning preview loop (ported from Rust cf-orchestration) ─────────────
// The loop measures the PREVIEW's pixels (not the source), derives fixes from what the
// preview still shows, and monotonically accumulates fixes until the preview is clean or
// stops changing. `renderAndAnalyze` is the host hook that renders a short preview clip
// with the candidate settings and re-analyzes its luma.

export interface PixelEvidence {
  /** Median count of interlaced comb pixels across sampled frames. */
  readonly combPixels: number;
  /** Median distinct luma byte levels (banding: a collapsed palette is far fewer). */
  readonly distinctLumaLevels: number;
  /** Median neighbor luma difference (sensor noise / grain). */
  readonly neighborDiff: number;
}

export interface PreviewSettings {
  readonly deinterlace: boolean;
  readonly deband: boolean;
  readonly denoise: boolean;
  readonly sharpen: boolean;
}

// Evidence thresholds. COMB_INTERLACED mirrors scripts/cf_analysis.py (comb pixels per 100k).
// ponytail: calibrated on a handful of real + synthetic clips; tune here if verdicts look off.
export const COMB_INTERLACED = 250;
const BANDED_LEVELS = 96;
const NOISY_DIFF = 4.5;
const SOFT_DIFF = 1.5;

const isCleanEvidence = (e: PixelEvidence) => e.combPixels < COMB_INTERLACED && e.distinctLumaLevels > BANDED_LEVELS && e.neighborDiff < NOISY_DIFF;

/**
 * Translate measured pixel evidence into candidate settings. Each defect is judged on its
 * own — noise no longer vetoes deinterlace/deband (the old logic did, so almost everything
 * ended up "denoise only").
 * `baseline` adds the safe default (light sharpen, plus light denoise unless soft) that the
 * first pick gets; later loop rounds measure an already-processed preview and only add fixes
 * the pixels still demand.
 */
export function previewSettingsForEvidence(evidence: PixelEvidence, baseline = true): PreviewSettings {
  const interlaced = evidence.combPixels >= COMB_INTERLACED;
  const banded = evidence.distinctLumaLevels < BANDED_LEVELS;
  const noisy = evidence.neighborDiff >= NOISY_DIFF;
  const soft = evidence.neighborDiff < SOFT_DIFF && !interlaced && !banded;
  return {
    deinterlace: interlaced,
    deband: banded,
    denoise: noisy || (baseline && !soft && !banded),
    sharpen: baseline,
  };
}

export interface PreviewLoopStep {
  readonly round: number;
  readonly evidence: PixelEvidence;
  readonly applied: PreviewSettings;
  readonly newFix: boolean;
}

export interface PreviewLoopResult {
  readonly rounds: readonly PreviewLoopStep[];
  readonly converged: boolean;
  readonly settings: PreviewSettings;
}

/**
 * Run the self-tuning preview loop. `renderAndAnalyze` renders a short preview
 * with the current settings and returns its measured pixel evidence.
 * Stops when the preview is clean, when no new fix fires, or at `maxRounds`.
 * Mirrors Rust `run_preview_loop` exactly (absorb = monotonic).
 */
export async function runPreviewLoop(
  start: PreviewSettings,
  maxRounds: number,
  renderAndAnalyze: (settings: PreviewSettings, round: number) => Promise<PixelEvidence>,
): Promise<PreviewLoopResult> {
  if (maxRounds <= 0) return { rounds: [], converged: false, settings: start };
  const rounds: PreviewLoopStep[] = [];
  let settings = start;
  for (let round = 1; round <= maxRounds; round++) {
    const evidence = await renderAndAnalyze(settings, round);
    const derived = previewSettingsForEvidence(evidence, false);
    const merged: PreviewSettings = { deinterlace: settings.deinterlace || derived.deinterlace, deband: settings.deband || derived.deband, denoise: settings.denoise || derived.denoise, sharpen: settings.sharpen || derived.sharpen };
    const changed = merged.deinterlace !== settings.deinterlace || merged.deband !== settings.deband || merged.denoise !== settings.denoise || merged.sharpen !== settings.sharpen;
    rounds.push({ round, evidence, applied: merged, newFix: changed });
    settings = merged;
    const clean = isCleanEvidence(evidence);
    if (clean || !changed) {
      return { rounds, converged: clean, settings };
    }
  }
  return { rounds, converged: false, settings };
}

/** Convert a converged PreviewSettings into the partial ClipRecipe patch to apply. */
/** `brain` (suggestedRecipePatch) supplies the strengths, so self-tune decides on/off only. */
export function previewSettingsToRecipePatch(settings: PreviewSettings, brain: Partial<ClipRecipe> = {}): Partial<ClipRecipe> {
  return {
    // Telecine leaves no combing for the preview to see, so the brain's Inverse Telecine pick survives tuning.
    deinterlace: settings.deinterlace ? 'QTGMC 30' : brain.deinterlace === 'Inverse Telecine' ? 'Inverse Telecine' : 'Off',
    deband: settings.deband,
    denoise: settings.denoise ? brain.denoise ?? 'Balanced' : 'Off',
    denoiseStrength: settings.denoise ? brain.denoiseStrength ?? 0.8 : 0,
    sharpen: settings.sharpen ? 'Natural' : 'Off',
    sharpenStrength: settings.sharpen ? brain.sharpenStrength ?? 0.45 : 0,
  };
}

function resolvedColor(recipe: ClipRecipe, transfer: string, matrix: string) {
  if (recipe.colorManagement !== 'Auto') return recipe.colorManagement;
  if (/pq|smpte2084/i.test(transfer)) return 'HDR PQ to SDR';
  if (/hlg|arib-std-b67/i.test(transfer)) return 'HDR HLG to SDR';
  if (/601|170m/i.test(matrix)) return 'Convert 601 to 709';
  return 'SDR Rec.709';
}

// HDR is tagged in the transfer (smpte2084 / arib-std-b67), Rec.601 in the matrix (smpte170m): read both.
export function colorPipeline(recipe: ClipRecipe, analysis: Pick<SourceAnalysis, 'colorTransfer' | 'colorSpace'>) {
  const { colorTransfer: transfer, colorSpace: matrix } = analysis;
  const choice = resolvedColor(recipe, transfer, matrix);
  const enc709 = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'] as const;
  if (choice === 'Preserve') {
    if (/pq|smpte2084/i.test(transfer)) return { filters: ['setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=smpte2084:range=limited'], encoding: ['-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-color_range', 'tv'] as const };
    if (/hlg|arib-std-b67/i.test(transfer)) return { filters: ['setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=arib-std-b67:range=limited'], encoding: ['-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-color_range', 'tv'] as const };
    if (/601|170m/i.test(matrix)) return { filters: ['setparams=colorspace=smpte170m:color_primaries=smpte170m:color_trc=bt709:range=limited'], encoding: ['-color_primaries', 'smpte170m', '-color_trc', 'bt709', '-colorspace', 'smpte170m', '-color_range', 'tv'] as const };
    if (/709/i.test(matrix)) return { filters: ['setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited'], encoding: enc709 };
    return { filters: [] as string[], encoding: enc709 };
  }
  if (choice === 'Convert 601 to 709') return { filters: ['zscale=matrixin=smpte170m:transferin=bt709:primariesin=smpte170m:rangein=limited:matrix=bt709:transfer=bt709:primaries=bt709:range=limited:dither=error_diffusion'], encoding: enc709 };
  if (choice === 'HDR PQ to SDR') return { filters: ['zscale=matrixin=bt2020nc:transferin=smpte2084:primariesin=bt2020:rangein=limited:matrix=gbr:transfer=linear:primaries=bt2020:npl=100', 'format=gbrpf32le', 'tonemap=hable:desat=2', 'zscale=matrix=bt709:transfer=bt709:primaries=bt709:range=limited:dither=error_diffusion'], encoding: enc709 };
  if (choice === 'HDR HLG to SDR') return { filters: ['zscale=matrixin=bt2020nc:transferin=arib-std-b67:primariesin=bt2020:rangein=limited:matrix=gbr:transfer=linear:primaries=bt2020:npl=100', 'format=gbrpf32le', 'tonemap=hable:desat=2', 'zscale=matrix=bt709:transfer=bt709:primaries=bt709:range=limited:dither=error_diffusion'], encoding: enc709 };
  return { filters: ['setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited'], encoding: enc709 };
}

export function normalizeClipRange(markIn: number, markOut: number, duration: number, fps: number) {
  const frame = 1 / Math.max(1, fps);
  const start = Math.max(0, Math.min(markIn, markOut, Math.max(0, duration - frame)));
  const end = Math.max(start + frame, Math.min(Math.max(markIn, markOut), duration));
  return { start: Math.round(start / frame) * frame, end: Math.round(end / frame) * frame };
}

export function createClip(source: StudioSource, markIn: number, markOut: number, number: number): SessionClip {
  const { start, end } = normalizeClipRange(markIn, markOut, source.sourceAnalysis.duration, source.sourceAnalysis.fps);
  return {
    id: crypto.randomUUID(),
    sourceId: source.id,
    name: `${source.episodeLabel || source.displayName} — Clip ${String(number).padStart(2, '0')}`,
    start,
    end,
    completed: false,
    recipe: defaultRecipe(),
  };
}

export function formatTime(seconds: number) {
  const safe = Math.max(0, seconds || 0);
  const minutes = Math.floor(safe / 60);
  return `${String(minutes).padStart(2, '0')}:${(safe % 60).toFixed(2).padStart(5, '0')}`;
}

export function applyLook(recipe: ClipRecipe, look: StudioLook, analysis?: SourceAnalysis): ClipRecipe {
  const next = { ...recipe, look };
  // Evidence-aware deband: a preset that *wants* deband (deband: true) only turns
  // it on if the brain actually measured banding (palette collapse >= 20). A preset
  // that intentionally skips deband (deband: false) is preserved as-is. When no
  // analysis is available (e.g. brain never ran), fall back to the preset's intent.
  const banding = analysis?.banding;
  const hasEvidence = typeof banding === 'number';
  const wantDeband = (patch: { deband?: boolean }) => (patch.deband === true && hasEvidence ? banding >= 20 : patch.deband ?? false);
  if (look === 'Natural') return { ...next, denoise: 'Balanced', denoiseStrength: 0.8, sharpen: 'Natural', sharpenStrength: 0.45, deband: wantDeband({ deband: false }) };
  if (look === 'Crisp') return { ...next, denoise: 'Balanced', denoiseStrength: 0.45, sharpen: 'Adaptive', sharpenStrength: 0.75, deband: wantDeband({ deband: false }) };
  if (look === 'Soft / noisy source') return { ...next, denoise: 'Fine detail', denoiseStrength: 1.7, sharpen: 'Natural', sharpenStrength: 0.3, deband: wantDeband({ deband: true }) };
  if (look === 'Native VS detail recovery') return { ...next, denoise: 'Off', denoiseStrength: 0, sharpen: 'Off', sharpenStrength: 0, deband: wantDeband({ deband: false }), restoration: 'Debilinear' };
  return next;
}

export function aspectRatio(recipe: ClipRecipe) {
  if (recipe.aspectPreset === 'Custom') return recipe.customRatioWidth > 0 && recipe.customRatioHeight > 0 ? recipe.customRatioWidth / recipe.customRatioHeight : undefined;
  const size = recipe.aspectPreset.match(/(\d+)×(\d+)$/);
  return size ? Number(size[1]) / Number(size[2]) : undefined;
}

export function fitCropToAspect(recipe: ClipRecipe, sourceWidth: number, sourceHeight: number): ClipRecipe {
  const ratio = aspectRatio(recipe);
  if (!ratio) return recipe;
  const sourceAspect = Math.max(1, sourceWidth) / Math.max(1, sourceHeight);
  const width = Math.max(0.02, 1 - recipe.cropLeft - recipe.cropRight);
  const height = Math.max(0.02, 1 - recipe.cropTop - recipe.cropBottom);
  const centerX = recipe.cropLeft + width / 2;
  const centerY = recipe.cropTop + height / 2;
  const nextWidth = sourceAspect * width / height > ratio ? height * ratio / sourceAspect : width;
  const nextHeight = sourceAspect * width / height > ratio ? height : width * sourceAspect / ratio;
  const left = Math.min(Math.max(0, centerX - nextWidth / 2), 1 - nextWidth);
  const top = Math.min(Math.max(0, centerY - nextHeight / 2), 1 - nextHeight);
  const presetSize = recipe.aspectPreset.match(/(\d+)×(\d+)$/);
  const pixels = presetSize ? [Number(presetSize[1]), Number(presetSize[2])] : [recipe.customRatioWidth, recipe.customRatioHeight];
  return {
    ...recipe,
    cropLeft: left,
    cropRight: Math.max(0, 1 - left - nextWidth),
    cropTop: top,
    cropBottom: Math.max(0, 1 - top - nextHeight),
    masterSize: 'Custom',
    masterWidth: pixels[0],
    masterHeight: pixels[1],
    // Tumblr tutorials shrink to gif size with Debilinear (whole frame, then crop), not Lanczos.
    // ponytail: at 4x+ shrink this is just a sharp downscaler that can alias; switch back per clip if edges stair-step.
    ...(presetSize && { restoration: 'Debilinear' as const }),
  };
}

export function setCropEdge(recipe: ClipRecipe, edge: 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom', inset: number, sourceWidth: number, sourceHeight: number): ClipRecipe {
  const next = { ...recipe, [edge]: Math.max(0, Math.min(0.98, inset)), look: 'Custom' as const };
  if (next.cropLeft + next.cropRight > 0.98) next[edge === 'cropLeft' ? 'cropRight' : 'cropLeft'] = 0.98 - next[edge];
  if (next.cropTop + next.cropBottom > 0.98) next[edge === 'cropTop' ? 'cropBottom' : 'cropTop'] = 0.98 - next[edge];
  const ratio = aspectRatio(next);
  if (!ratio) return next;
  const sourceAspect = Math.max(1, sourceWidth) / Math.max(1, sourceHeight);
  let width = 1 - next.cropLeft - next.cropRight;
  let height = 1 - next.cropTop - next.cropBottom;
  if (edge === 'cropLeft' || edge === 'cropRight') {
    const maxWidth = Math.min(1, ratio / sourceAspect);
    if (width > maxWidth) {
      width = maxWidth;
      if (edge === 'cropLeft') next.cropLeft = Math.max(0, 1 - next.cropRight - width);
      else next.cropRight = Math.max(0, 1 - next.cropLeft - width);
    }
    height = width * sourceAspect / ratio;
    const center = (next.cropTop + 1 - next.cropBottom) / 2;
    next.cropTop = Math.max(0, center - height / 2);
    next.cropBottom = Math.max(0, 1 - next.cropTop - height);
  } else {
    const maxHeight = Math.min(1, sourceAspect / ratio);
    if (height > maxHeight) {
      height = maxHeight;
      if (edge === 'cropTop') next.cropTop = Math.max(0, 1 - next.cropBottom - height);
      else next.cropBottom = Math.max(0, 1 - next.cropTop - height);
    }
    width = height * ratio / sourceAspect;
    const center = (next.cropLeft + 1 - next.cropRight) / 2;
    next.cropLeft = Math.max(0, center - width / 2);
    next.cropRight = Math.max(0, 1 - next.cropLeft - width);
  }
  return next;
}

export function moveCrop(recipe: ClipRecipe, deltaX: number, deltaY: number): ClipRecipe {
  const width = 1 - recipe.cropLeft - recipe.cropRight;
  const height = 1 - recipe.cropTop - recipe.cropBottom;
  const left = Math.max(0, Math.min(1 - width, recipe.cropLeft + deltaX));
  const top = Math.max(0, Math.min(1 - height, recipe.cropTop + deltaY));
  return { ...recipe, cropLeft: left, cropRight: 1 - left - width, cropTop: top, cropBottom: 1 - top - height, look: 'Custom' };
}

export function joinTouchingClips(clips: SessionClip[], frameTolerance: (sourceId: string) => number) {
  const joined: SessionClip[] = [];
  for (const clip of clips) {
    const previous = joined.at(-1);
    if (previous && previous.sourceId === clip.sourceId && clip.start <= previous.end + frameTolerance(clip.sourceId) && clip.end >= previous.start - frameTolerance(clip.sourceId)) {
      joined[joined.length - 1] = { ...previous, start: Math.min(previous.start, clip.start), end: Math.max(previous.end, clip.end), completed: false, outputPath: undefined, pngFramesPath: undefined, processingEngine: undefined, fallbackReason: undefined, outputWarnings: undefined };
    } else joined.push(clip);
  }
  return joined;
}

const evenDimension = (value: number) => Math.max(2, Math.round(value / 2) * 2);

export function outputDimensions(recipe: ClipRecipe, sourceWidth: number, sourceHeight: number) {
  const oriented = orientedSourceDimensions(sourceWidth, sourceHeight, recipe.rotation);
  const cropWidth = evenDimension(oriented.width * Math.max(0.02, 1 - recipe.cropLeft - recipe.cropRight));
  const cropHeight = evenDimension(oriented.height * Math.max(0.02, 1 - recipe.cropTop - recipe.cropBottom));
  if (recipe.masterSize === 'Source') return { width: cropWidth, height: cropHeight };
  const width = recipe.masterSize === 'Custom' ? evenDimension(recipe.masterWidth || cropWidth) : Number(recipe.masterSize);
  return { width, height: recipe.masterSize === 'Custom' && recipe.masterHeight ? evenDimension(recipe.masterHeight) : evenDimension(width * cropHeight / cropWidth) };
}

export function orientedSourceDimensions(width: number, height: number, rotation: ClipRecipe['rotation']) {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

export function readyWithRecipe(clip: SessionClip, recipe: ClipRecipe): SessionClip {
  if (JSON.stringify(clip.recipe) === JSON.stringify(recipe)) return clip;
  return { ...clip, recipe, completed: false, outputPath: undefined, pngFramesPath: undefined, processingEngine: undefined, fallbackReason: undefined, outputWarnings: undefined };
}

export function safeFileName(name: string) {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/g, '').trim() || 'clip';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? `_${cleaned}` : cleaned;
}

// Build a render receipt from the pieces a completed export produces. Pure — no I/O —
// so it is unit-testable. Ported from the Rust rebuild's receipt construction (M5).
export function buildReceipt(args: {
  clip: SessionClip;
  source: StudioSource;
  outputPath: string;
  engine: 'VapourSynth' | 'FFmpeg compatibility';
  fallbackReason?: string;
  pngFramesPath?: string;
  warnings: string[];
  vapourSynthScriptPath?: string;
}): RenderReceipt {
  const { clip, source, outputPath, engine, fallbackReason, pngFramesPath, warnings, vapourSynthScriptPath } = args;
  const a = source.sourceAnalysis;
  const receipt: RenderReceipt = {
    version: 1,
    clipId: clip.id,
    clipName: clip.name,
    rendered: new Date().toISOString(),
    sourcePath: source.sourcePath,
    sourceLabel: source.episodeLabel || source.displayName,
    source: {
      width: a.width,
      height: a.height,
      fps: a.fps,
      duration: a.duration,
      codec: a.codec,
      pixelFormat: a.pixelFormat,
      bitDepth: a.bitDepth,
      hdr: a.hdr,
      scanType: a.scanType,
      fieldOrder: a.fieldOrder,
    },
    recipe: clip.recipe,
    engine,
    outputs: { masterPath: outputPath },
    warnings,
    clipRange: { start: clip.start, end: clip.end },
  };
  if (a.banding !== undefined) receipt.source.banding = a.banding;
  if (a.noise !== undefined) receipt.source.noise = a.noise;
  if (fallbackReason) receipt.fallbackReason = fallbackReason;
  if (pngFramesPath) receipt.outputs.pngFramesFolder = pngFramesPath;
  if (vapourSynthScriptPath) receipt.outputs.vapourSynthScript = vapourSynthScriptPath;
  return receipt;
}

export interface ToolVersionInfo {
  /** Tool key: 'yt-dlp' | 'ffmpeg' | 'ffprobe'. */
  name: string;
  /** The version currently installed in the bundled runtime (empty if missing). */
  current: string;
  /** The latest version published upstream (empty if the check failed). */
  latest: string;
  /** True when a newer version is available. */
  updateAvailable: boolean;
  /** True when the version check itself failed (offline, etc.). */
  checkFailed: boolean;
  /** Human note explaining the current state. */
  note: string;
}

export interface UpdateInfo {
  status: 'current' | 'available' | 'downloading' | 'downloaded' | 'error';
  version: string;
  message: string;
  percent: number;
  /** Release notes body (markdown stripped to plain text) for the changelog popup. */
  notes?: string;
}
