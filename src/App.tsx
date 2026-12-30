import { version as appVersion } from '../package.json';
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import appIcon from '../assets/icon.png';
import {
  aspectPresets,
  aspectRatio,
  applyLook,
  assertPublicVideoUrl,
  createClip,
  defaultRecipe,
  deinterlaceChoices,
  formatTime,
  fitCropToAspect,
  joinTouchingClips,
  looks,
  masterSizes,
  moveCrop,
  outputDimensions,
  outputFormats,
  orientedSourceDimensions,
  pixelAdvice,
  previewSettingsForEvidence,
  previewSettingsToRecipePatch,
  runPreviewLoop,
  safeFileName,
  readyWithRecipe,
  setCropEdge,
  suggestedRecipePatch,
  suggestedRecipes,
  sourceGuidanceItems,
  sourceVerdict,
  type ClipRecipe,
  type DownloadBrowser,
  type ExportProgress,
  type ProjectCard,
  type PreviewSettings,
  type RuntimeStatus,
  type RenderReceipt,
  type SessionClip,
  type StudioSession,
  type StudioSource,
  type StudioLook,
  type StudioPreferences,
  type TaskProgress,
  type ToolVersionInfo,
  type UpdateInfo,
  type ViewName,
} from './shared';

const nav: Array<[ViewName, string]> = [
  ['home', 'Home'],
  ['find', 'Find moments'],
  ['process', 'Process clips'],
  ['settings', 'Settings'],
];

const welcomeSteps = [
  { title: 'The moments worth keeping.', body: 'Vapormint turns long videos into gif-ready clips. Add a file, a folder, or a link. Your originals are never touched, and every edit lives in the project.', note: 'Processing uses the bundled VapourSynth toolchain.' },
  { title: 'Find a moment.', body: 'Play the video and find a moment you want to keep. Mark its start and end, then choose Add clip. Choose Open in Process clips when you\u2019re ready to check it.', note: 'Space plays, I marks the start, O marks the end, Enter adds the clip.' },
  { title: 'Check the framing.', body: 'Play the clip to check the cut. You can change the frame shape or drag the crop box to adjust what stays in view. Vapormint prepares processing settings while you work.', note: 'Turn on Expert mode for manual processing controls.' },
  { title: 'Export your clip.', body: 'Choose an export format and folder, then select Export clip. If you stop an export, Vapormint keeps finished files and removes incomplete output.', note: 'In Find moments, use Export all clips to export every clip in the list.' },
] as const;

const workflow = ['Add a video', 'Mark moments (I / O)', 'Process and export'] as const;
const shortcuts: Array<[string, string]> = [['Space', 'Play or pause'], ['← →', 'One frame back or forward'], ['Shift + ← →', 'One second back or forward'], ['I', 'Mark clip start'], ['O', 'Mark clip end'], ['Enter', 'Add the marked clip'], ['Ctrl + ← →', 'Previous or next video'], ['Ctrl + ↑ ↓', 'Previous or next clip']];
function Steps() { return <ol className="workflow-steps">{workflow.map((step, index) => <li key={step}><b>{index + 1}</b>{step}</li>)}</ol>; }
type Palette = 'sage' | 'amber' | 'coral' | 'ice';
type Density = 'comfortable' | 'compact' | 'dense';
interface Appearance { palette: Palette; reduceTransparency: boolean; findDensity: Density; processDensity: Density }
const palettes: Array<[Palette, string]> = [['sage', 'Sage'], ['amber', 'Amber'], ['coral', 'Coral'], ['ice', 'Ice']];
const densities: Density[] = ['comfortable', 'compact', 'dense'];
// ponytail: look-only settings live in renderer storage, so preferences.json and projects are never touched.
const appearanceKey = 'vapormint.appearance';
function loadAppearance(legacy?: StudioPreferences['palette']): Appearance {
  const fallback: Appearance = { palette: legacy === 'cinema' ? 'coral' : legacy === 'ocean' ? 'ice' : 'sage', reduceTransparency: false, findDensity: 'comfortable', processDensity: 'comfortable' };
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(appearanceKey) ?? '{}') }; } catch { return fallback; }
}
const sentence = (value: string) => value[0].toUpperCase() + value.slice(1);

// One hand-drawn 24px stroke set, so every icon shares the type's weight.
const iconPaths = {
  play: 'M8 5.5v13l10.5-6.5z', pause: 'M8 5.5h2.5v13H8zM13.5 5.5H16v13h-2.5z',
  frameBack: 'M7 6v12M18 6l-8 6 8 6z', frameNext: 'M17 6v12M6 6l8 6-8 6z',
  soundOff: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5', soundOn: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  link: 'M10 14l4-4M9 7.5l2-2a3.5 3.5 0 0 1 5 5l-2 2M15 16.5l-2 2a3.5 3.5 0 0 1-5-5l2-2', folder: 'M3.5 6.5h6l2 2h9v10h-17z',
  watch: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  plus: 'M12 5v14M5 12h14', down: 'M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14', railIn: 'M9 6l6 6-6 6', railOut: 'M15 6l-6 6 6 6',
  up: 'M12 19V5M6 11l6-6 6 6', downArrow: 'M12 5v14M6 13l6 6 6-6', close: 'M6 6l12 12M18 6 6 18', undo: 'M8 8H14a5 5 0 0 1 0 10h-4M8 8l3.5-3.5M8 8l3.5 3.5',
  help: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 16.5v.5',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z', check: 'M5 12.5l4.5 4.5L19 7.5',
} as const;
function Icon({ name, size = 16 }: { name: keyof typeof iconPaths; size?: 16 | 20 | 24 }) {
  const filled = name === 'play' || name === 'pause';
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={iconPaths[name]} /></svg>;
}

// Clip names are "<video> — Clip 07": lists lead with "Clip 07" and show the video second.
const clipLabel = (name: string) => { const at = name.lastIndexOf(' — '); return at < 0 ? { title: name, source: '' } : { title: name.slice(at + 3), source: name.slice(0, at) }; };
const clipLength = (clip: SessionClip) => `${(clip.end - clip.start).toFixed(1)}s`;
const formatNote: Record<string, string> = {
  MP4: 'Smaller, high-quality video. Good for sharing or for a gif maker that takes MP4.',
  'ProRes 422': 'Large video you can edit in Photoshop. The usual pick for making gifs.',
  'ProRes 4444': 'Largest file, keeps every color detail. Only needed if 422 shows color loss.',
};
const shapeNote = (preset: string) => preset === 'Free' ? 'Crop any shape. Export size sets the pixels.'
  : preset === 'Custom' ? 'Type your own width-to-height ratio.'
  : preset.startsWith('One-column') ? 'Tumblr gif at full post width.'
  : preset.startsWith('Two-column') ? 'Tumblr gif at half width, two side by side.'
  : preset.startsWith('Three-column') ? 'Tumblr gif at a third of the width, three in a row.'
  : preset.startsWith('RP standard') ? 'The usual gif size on Tumblr roleplay blogs.'
  : 'Square icon size.';

const framingKeys = new Set(['cropTop', 'cropBottom', 'cropLeft', 'cropRight', 'aspectPreset', 'customRatioWidth', 'customRatioHeight', 'masterSize', 'masterWidth', 'masterHeight', 'restoration', 'rotation']);
const lookOnly = (recipe: ClipRecipe) => JSON.stringify(Object.entries(recipe).filter(([key]) => !framingKeys.has(key)));
/** A clip nobody tuned or styled gets the brain's recipe from the source scan; anything touched is left alone. */
const untouched = (clip: SessionClip) => !clip.completed && !clip.selfTuned && !clip.preserveImportedRecipe && lookOnly(clip.recipe) === lookOnly(defaultRecipe());
const withBrain = (clip: SessionClip, source: StudioSource): SessionClip => {
  if (!untouched(clip)) return clip;
  const patch = suggestedRecipePatch(source.sourceAnalysis, clip.recipe);
  return { ...clip, recipe: { ...clip.recipe, ...patch }, selfTuned: patch };
};

// Why each self-tune result is on; shown in the result list.
const fixWhy: Record<string, string> = {
  deinterlace: 'QTGMC 30, because the preview showed combing on moving edges',
  deband: 'the preview showed banding in smooth gradients',
  denoise: 'light BM3D, stronger when the source measures grainy',
  sharpen: 'light CAS, the gif-maker default, gentler for 268 and 177 gifs',
};

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const pathSeparator = navigator.userAgent.includes('Windows') ? '\\' : '/';
// Electron only forwards an IPC error's message ("Error invoking remote method …: AbortError: …"), never its name.
const isAbort = (error: unknown) => /AbortError|operation was aborted/i.test(errorMessage(error));
type SaveState = 'saving' | 'saved' | 'error';

function useElapsed(startedAt?: number) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!startedAt) { setElapsed(0); return; }
    const update = () => setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return elapsed;
}

export default function App() {
  const [session, setSession] = useState<StudioSession>();
  const [view, setView] = useState<ViewName>('home');
  const [markIn, setMarkIn] = useState<number>();
  const [markOut, setMarkOut] = useState<number>();
  const [playhead, setPlayhead] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(true);
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [queueFilter, setQueueFilter] = useState<'all' | 'ready' | 'completed'>('all');
  const [selectedClipId, setSelectedClipId] = useState<string>();
  const [status, setStatus] = useState('Ready');
  const [progress, setProgress] = useState<ExportProgress>();
  const [taskProgress, setTaskProgress] = useState<TaskProgress>();
  const [runtime, setRuntime] = useState<RuntimeStatus>({ ffmpeg: false, ffprobe: false, vspipe: false, ytDlp: false, vapourSynthPlugins: false });
  const [toolsChecked, setToolsChecked] = useState(false);
  // Import and export need these; yt-dlp only matters for public links, so it is left out.
  const missingTools = toolsChecked ? ([['FFmpeg', runtime.ffmpeg], ['FFprobe', runtime.ffprobe], ['VSPipe', runtime.vspipe], ['VapourSynth plugins', runtime.vapourSynthPlugins]] as Array<[string, boolean]>).filter(([, ok]) => !ok).map(([name]) => name) : [];
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [preferences, setPreferences] = useState<StudioPreferences>();
  const [appearance, setAppearanceState] = useState<Appearance>(() => loadAppearance());
  const setAppearance = (patch: Partial<Appearance>) => setAppearanceState((current) => {
    const next = { ...current, ...patch };
    try { localStorage.setItem(appearanceKey, JSON.stringify(next)); } catch { /* Look-only; the session keeps it in memory. */ }
    return next;
  });
  const [exportRootOverride, setExportRootOverride] = useState<string>();
  const [exportStartedAt, setExportStartedAt] = useState<number>();
  // The clip self-tune is working on (background queue or Re-tune); one at a time keeps low-RAM PCs responsive.
  const [tuningClipId, setTuningClipId] = useState<string>();
  const tuneOwner = useRef<'clip' | 'batch' | undefined>(undefined);
  const [retuneProgress, setRetuneProgress] = useState<{ current: number; total: number }>();
  const tuneAttempted = useRef(new Set<string>());
  const [tuneStatus, setTuneStatus] = useState('');
  const [tuneResults, setTuneResults] = useState<Record<string, { converged: boolean; rounds: number }>>({});
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; message: string } | null>(null);
  const [taskStartedAt, setTaskStartedAt] = useState<number>();
  const [taskKind, setTaskKind] = useState<'download' | 'import'>();
  const [downloadSetup, setDownloadSetup] = useState<{ url: string; name: string; downloadPath: string; exportPath: string; browser: DownloadBrowser; projectId?: string }>();
  const [projectDialog, setProjectDialog] = useState<{ mode: 'create' | 'rename'; id?: string; name: string }>();
  const [deleteDialog, setDeleteDialog] = useState<{ id: string; name: string }>();
  const [showWelcome, setShowWelcome] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [welcomeStep, setWelcomeStep] = useState(0);
  const [loadingError, setLoadingError] = useState<string>();
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; message: string }>();
  const [undo, setUndo] = useState<{ session: StudioSession; selectedClipId?: string }>();
  const [saveState, setSaveState] = useState<SaveState>('saved');
  // Update notify: set by the background check on launch and by any manual check.
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo>();
  const [updateDismissed, setUpdateDismissed] = useState(false);
  // Changelog popup: shown once per version after an update.
  const [changelog, setChangelog] = useState<{ version: string; notes: string }>();
  const video = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<StudioSession | undefined>(undefined);
  const modal = useRef<HTMLElement | null>(null);
  const modalReturnFocus = useRef<HTMLElement | null>(null);
  const loaded = useRef(false);
  const exportElapsed = useElapsed(exportStartedAt);
  const taskElapsed = useElapsed(taskStartedAt);
  const busy = Boolean(exportStartedAt || taskStartedAt);
  const retuning = Boolean(retuneProgress);
  sessionRef.current = session;

  const reportError = useCallback((error: unknown) => {
    const message = errorMessage(error);
    setStatus(message);
    setUndo(undefined);
    setNotice({ kind: 'error', message });
  }, []);

  useEffect(() => {
    // Only Settings shows the tool check (it starts every tool + VapourSynth), so it doesn't hold up the first screen.
    window.cuttingFloor.runtimeStatus().then((status) => { setRuntime(status); setToolsChecked(true); }).catch(() => { /* Settings keeps showing tools as missing. */ });
    window.cuttingFloor.loadWorkspace().then((workspace) => {
      setSession(workspace.session);
      setProjects(workspace.projects);
      setPreferences(workspace.preferences);
      if (!localStorage.getItem(appearanceKey)) setAppearanceState(loadAppearance(workspace.preferences.palette));
      setShowWelcome(!workspace.preferences.onboardingComplete);
      setSelectedClipId(workspace.session.clips[0]?.id);
      loaded.current = true;
    }).catch((error: Error) => { setLoadingError(error.message); reportError(error); });
    const stopExport = window.cuttingFloor.onExportProgress(setProgress);
    const stopTask = window.cuttingFloor.onTaskProgress((next) => { setTaskProgress(next); setStatus(next.message); });
    const stopWatch = window.cuttingFloor.onWatchSources((sources) => setSession((current) => current ? { ...current, sources: [...current.sources, ...sources.filter((source) => !current.sources.some((item) => item.sourcePath === source.sourcePath))] } : current));
    return () => { stopExport(); stopTask(); stopWatch(); };
  }, [reportError]);

  // Update notify: once the app is open, quietly ask the GitHub Releases API whether
  // a newer release exists. If one does, a banner appears (below the titlebar). The
  // check is fire-and-forget; a failure (offline, etc.) is surfaced only if the user
  // later clicks "Check for updates". We delay ~2.5s so the check doesn't compete
  // with the initial workspace/runtime load for bandwidth and CPU.
  useEffect(() => {
    if (!loaded.current) return;
    const stopUpdate = window.cuttingFloor.onUpdateProgress((info) => setUpdateInfo(info));
    const timer = window.setTimeout(() => { void window.cuttingFloor.checkForUpdates(); }, 2500);
    return () => { stopUpdate(); window.clearTimeout(timer); };
  }, [loaded.current]);

  // Changelog popup: once per version, after an update lands.
  useEffect(() => {
    if (!loaded.current || !preferences || !appVersion) return;
    const last = preferences.lastUpdatedVersion;
    if (last === appVersion) return;
    void window.cuttingFloor.checkForUpdates().then((info) => {
      // Only show the changelog once the user is on the latest release.
      if (info.status === 'current') {
        const notes = info.notes;
        if (notes) setChangelog({ version: appVersion, notes });
      }
    }).catch(() => { /* changelog is optional; silence failures */ });
  }, [loaded.current, preferences, appVersion]);

  useEffect(() => {
    if (!session || !loaded.current || (!projects.length && !session.sources.length && !session.clips.length && session.name === 'Untitled Vapormint')) return;
    setSaveState('saving');
    const timer = window.setTimeout(() => window.cuttingFloor.saveSession(session).then(() => setProjects((current) => {
      const card: ProjectCard = { id: session.id, name: session.name, updated: new Date().toISOString(), thumbnailUrl: session.sources.find((source) => source.thumbnailUrl)?.thumbnailUrl, sourceCount: session.sources.length, clipCount: session.clips.length, completedCount: session.clips.filter((clip) => clip.completed).length };
      setSaveState('saved');
      return [card, ...current.filter((item) => item.id !== card.id)];
    })).catch((error) => { setSaveState('error'); reportError(error); }), 250);
    return () => window.clearTimeout(timer);
  }, [projects.length, reportError, session]);

  const activeSource = useMemo(
    () => session?.sources.find((source) => source.id === session.activeSourceId) ?? session?.sources[0],
    [session],
  );
  const selectedClip = session?.clips.find((clip) => clip.id === selectedClipId) ?? session?.clips[0];
  const selectedSource = session?.sources.find((source) => source.id === selectedClip?.sourceId);
  const duration = activeSource?.sourceAnalysis.duration ?? 0;
  const fps = activeSource?.sourceAnalysis.fps || 30;

  useEffect(() => {
    setMarkIn(undefined);
    setMarkOut(undefined);
    setPlayhead(0);
  }, [activeSource?.id, duration]);

  useEffect(() => { setExportRootOverride(undefined); }, [session?.id]);

  const seekRaf = useRef(0);
  const scrubbing = useRef(false);
  const seek = useCallback((seconds: number) => {
    const next = Math.max(0, Math.min(duration, seconds));
    setPlayhead(next);
    cancelAnimationFrame(seekRaf.current);
    seekRaf.current = requestAnimationFrame(() => { if (video.current) video.current.currentTime = next; });
  }, [duration]);

  const queueClip = useCallback(() => {
    if (!session || !activeSource) return;
    if (markIn === undefined || markOut === undefined) {
      setStatus('Mark the start and end before adding the clip.');
      return;
    }
    const clip = createClip(activeSource, markIn, markOut, session.clips.length + 1);
    setSession({ ...session, clips: [...session.clips, clip] });
    setSelectedClipId(clip.id);
    setStatus(`${clip.name} added to the queue`);
    setQueueCollapsed(false);
    setMarkIn(undefined);
    setMarkOut(undefined);
  }, [activeSource, markIn, markOut, session]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (view !== 'find' || !activeSource) return;
      const target = event.target as HTMLElement;
      const isEditing = target.matches('input:not([type="range"]), select, textarea, [contenteditable="true"]');
      if (isEditing) return;
      if (event.code === 'KeyI') { event.preventDefault(); if (target.matches('button')) target.blur(); setMarkIn(playhead); setStatus(`Clip start set at ${formatTime(playhead)}`); }
      else if (event.code === 'KeyO') { event.preventDefault(); if (target.matches('button')) target.blur(); setMarkOut(playhead); setStatus(`Clip end set at ${formatTime(playhead)}`); }
      else if (event.code === 'Enter') {
        if (target.matches('button, summary, a')) return;
        event.preventDefault();
        queueClip();
      }
      else if (event.ctrlKey && (event.code === 'ArrowLeft' || event.code === 'ArrowRight') && session) {
        event.preventDefault();
        const index = session.sources.findIndex((source) => source.id === activeSource.id);
        const next = Math.max(0, Math.min(session.sources.length - 1, index + (event.code === 'ArrowLeft' ? -1 : 1)));
        setSession({ ...session, activeSourceId: session.sources[next]?.id });
      } else if (event.ctrlKey && (event.code === 'ArrowUp' || event.code === 'ArrowDown') && session && session.clips.length) {
        event.preventDefault();
        const index = Math.max(0, session.clips.findIndex((clip) => clip.id === selectedClipId));
        const next = Math.max(0, Math.min(session.clips.length - 1, index + (event.code === 'ArrowUp' ? -1 : 1)));
        setSelectedClipId(session.clips[next].id);
      }
      else if (event.code === 'Space') {
        if (target.matches('button, summary, a')) return;
        event.preventDefault();
        if (video.current?.paused) void video.current.play(); else video.current?.pause();
      } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        event.preventDefault();
        if (target.matches('button')) target.blur();
        seek(playhead + (event.code === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : 1 / fps));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSource, fps, playhead, queueClip, seek, selectedClipId, session, view]);

  const importVideos = async (mode: 'files' | 'season' | 'watch' = 'files') => {
    if (!session || busy) return;
    setTaskKind('import');
    setTaskStartedAt(Date.now());
    setTaskProgress({ percent: 0, message: mode === 'watch' ? 'Choosing a watched folder' : 'Choosing source video' });
    try {
      setStatus('Inspecting source metadata…');
      const { sources, watchFolder } = await window.cuttingFloor.importVideos(session, mode);
      if (!sources.length && !watchFolder) return setStatus('Import cancelled');
      setSession((current) => current?.id === session.id ? { ...current, sources: [...current.sources, ...sources], activeSourceId: current.activeSourceId ?? sources[0]?.id, watchFolders: watchFolder ? [...new Set([...current.watchFolders, watchFolder])] : current.watchFolders } : current);
      if (sources.length) setView('find');
      if (sources.length && missingTools.length) setNotice({ kind: 'error', message: `Some video tools are missing: ${missingTools.join(', ')}. Export won't work until they are installed. Open Settings → About to see what is missing.` });
      setStatus(sources.length ? `${sources.length} source${sources.length === 1 ? '' : 's'} imported` : 'Watch folder enabled');
    } catch (error) {
      if (!(isAbort(error))) reportError(error);
      else setStatus('Import cancelled; original files were not changed.');
    } finally { setTaskStartedAt(undefined); setTaskKind(undefined); }
  };

  // Sources imported from the old Mac app (and failed probes) carry an empty 0×0 / 0s analysis.
  const hasEmptyAnalysis = (source: StudioSource) => !source.missing && !(source.sourceAnalysis.width && source.sourceAnalysis.duration);
  const emptySources = session?.sources.filter(hasEmptyAnalysis) ?? [];

  const reanalyzeSources = async (targets: StudioSource[]) => {
    if (!session || !targets.length || busy) return;
    const projectId = session.id;
    const failed: string[] = [];
    let done = 0;
    setTaskKind('import');
    setTaskStartedAt(Date.now());
    try {
      for (const [index, target] of targets.entries()) {
        const label = targets.length > 1 ? `${target.episodeLabel} (${index + 1} of ${targets.length})` : target.episodeLabel;
        setTaskProgress({ percent: 0, message: `Analyzing ${label}` });
        try {
          const sourceAnalysis = await window.cuttingFloor.reanalyzeSource(target.sourcePath);
          done += 1;
          // Saved per source, so stopping halfway keeps what already finished.
          setSession((current) => current?.id === projectId ? { ...current, sources: current.sources.map((source) => source.id === target.id ? { ...source, sourceAnalysis } : source) } : current);
        } catch (error) {
          if (isAbort(error)) throw error;
          failed.push(target.episodeLabel);
        }
      }
      if (failed.length) reportError(`Analyzed ${done} of ${targets.length} sources. Could not read: ${failed.join(', ')}.`);
      else setStatus(targets.length > 1 ? `${done} sources analyzed` : 'Source guidance updated');
    } catch (error) {
      if (!(isAbort(error))) reportError(error);
      else setStatus(`Source analysis stopped after ${done} of ${targets.length}. Finished sources were kept.`);
    } finally { setTaskStartedAt(undefined); setTaskKind(undefined); }
  };
  const reanalyzeActiveSource = () => activeSource ? reanalyzeSources([activeSource]) : Promise.resolve();

  // An empty analysis breaks the timeline, clip ranges and export sizes. Probe it once when opened.
  // ponytail: once per source per app run, so a file ffprobe can't read doesn't retry forever.
  const autoAnalyzed = useRef(new Set<string>());
  useEffect(() => {
    if (!activeSource || busy || !hasEmptyAnalysis(activeSource)) return;
    if (autoAnalyzed.current.has(activeSource.id)) return;
    autoAnalyzed.current.add(activeSource.id);
    void reanalyzeActiveSource();
  }, [activeSource?.id, activeSource?.missing, activeSource?.sourceAnalysis.width, activeSource?.sourceAnalysis.duration, busy]);

  const prepareDownload = (url: string) => {
    if (!preferences || busy) return false;
    try {
      const publicUrl = assertPublicVideoUrl(url);
      setDownloadSetup({ url: publicUrl, name: 'Downloaded Video', downloadPath: preferences.downloadPath, exportPath: preferences.exportPath, browser: 'none' });
      return true;
    } catch (error) { reportError(error); return false; }
  };

  const chooseDownloadFolder = async (kind: 'downloadPath' | 'exportPath') => {
    if (!downloadSetup) return;
    try {
      const path = await window.cuttingFloor.chooseLocation(kind, downloadSetup[kind]);
      if (path) setDownloadSetup((current) => current && { ...current, [kind]: path });
    } catch (error) { reportError(error); }
  };

  const downloadVideo = async () => {
    if (!downloadSetup || !downloadSetup.name.trim()) return;
    const setup = downloadSetup;
    const { url, name, downloadPath, exportPath, browser, projectId } = setup;
    setDownloadSetup(undefined);
    setTaskProgress({ percent: 0, message: 'Preparing download' });
    setTaskKind('download');
    setTaskStartedAt(Date.now());
    let project = projectId && session?.id === projectId ? { ...session, downloadPath, exportPath } : undefined;
    try {
      if (!project) {
        const workspace = await window.cuttingFloor.createProject(name.trim());
        project = { ...workspace.session, downloadPath, exportPath };
        setProjects(workspace.projects);
        setPreferences(workspace.preferences);
      }
      setSession(project);
      await window.cuttingFloor.saveSession(project);
      setTaskProgress({ percent: 0, message: 'Preparing download' });
      setStatus('Starting source download…');
      const source = await window.cuttingFloor.downloadVideo(project, url, downloadPath, browser);
      setSession({ ...project, sources: [source], activeSourceId: source.id });
      setView('find');
      setStatus(`${source.displayName} downloaded and imported`);
    } catch (error) {
      if (isAbort(error)) setStatus('Download cancelled; the new project remains available.');
      else {
        const message = errorMessage(error);
        if (/browser sign-in|sign-in could not be read/i.test(message)) {
          setDownloadSetup({ ...setup, projectId: project?.id });
          setStatus('Download needs browser sign-in');
          setUndo(undefined);
          setNotice({ kind: 'info', message: message.replace(/^.*?Error:\s*/i, '') });
        } else reportError(error);
      }
    } finally { setTaskStartedAt(undefined); setTaskKind(undefined); }
  };

  const applyWorkspace = (workspace: Awaited<ReturnType<typeof window.cuttingFloor.loadWorkspace>>) => {
    setUndo(undefined); setNotice(undefined); setSession(workspace.session); setProjects(workspace.projects); setPreferences(workspace.preferences); setSelectedClipId(workspace.session.clips.find((clip) => !clip.completed)?.id ?? workspace.session.clips[0]?.id); setView('home');
  };

  const createProject = async (name: string) => {
    try { applyWorkspace(await window.cuttingFloor.createProject(name)); }
    catch (error) { reportError(error); }
  };

  const openProject = async (id: string) => {
    try {
      const workspace = await window.cuttingFloor.openProject(id);
      applyWorkspace(workspace);
      setView(workspace.session.sources.length ? 'find' : 'home');
    }
    catch (error) { reportError(error); }
  };

  const renameProject = async (id: string, name: string) => {
    try { applyWorkspace(await window.cuttingFloor.renameProject(id, name.trim())); }
    catch (error) { reportError(error); }
  };

  const deleteProject = async (id: string) => {
    try {
      const workspace = await window.cuttingFloor.deleteProject(id);
      if (workspace) applyWorkspace(workspace);
    } catch (error) { reportError(error); }
  };

  const updateClip = (clipId: string, patch: Partial<SessionClip>) => {
    if (!session) return;
    setSession((current) => current ? { ...current, clips: current.clips.map((clip) => clip.id === clipId ? { ...clip, ...patch } : clip) } : current);
  };

  const updateRecipe = (patch: Partial<ClipRecipe>, clipId = selectedClip?.id) => {
    if (!clipId) return;
    setSession((current) => current ? { ...current, clips: current.clips.map((clip) => {
      if (clip.id !== clipId) return clip;
      let recipe = { ...clip.recipe, ...patch };
      let selfTuned = clip.selfTuned;
      // Self-tuned sharpen follows crop/size/rotation changes until the user sets it by hand.
      const source = current.sources.find((item) => item.id === clip.sourceId);
      const followsSize = source && clip.recipe.sharpen !== 'Off' && selfTuned?.sharpenStrength === clip.recipe.sharpenStrength && (patch.sharpenStrength ?? clip.recipe.sharpenStrength) === clip.recipe.sharpenStrength;
      if (followsSize) {
        const sharpenStrength = suggestedRecipePatch(source.sourceAnalysis, recipe).sharpenStrength;
        recipe = { ...recipe, sharpenStrength };
        selfTuned = { ...selfTuned, sharpenStrength };
      }
      return { ...readyWithRecipe(clip, recipe), selfTuned };
    }) } : current);
  };

  // Clips never opened in Process (so never self-tuned) still export with the brain's recipe.
  const ensureBrain = (clips: SessionClip[]) => {
    const out = clips.map((clip) => { const source = session?.sources.find((item) => item.id === clip.sourceId); return source ? withBrain(clip, source) : clip; });
    const changed = new Map(out.filter((clip, index) => clip !== clips[index]).map((clip) => [clip.id, clip]));
    if (changed.size) setSession((current) => current ? { ...current, clips: current.clips.map((clip) => changed.get(clip.id) ?? clip) } : current);
    return out;
  };

  // Each clip gets its own self-tune, measured on its own preview. Nothing is copied between clips,
  // so framing and crop are never carried over. One clip at a time: tuneClip is the only tuner.
  const retuneUnfinished = async () => {
    if (!session || busy || tuneOwner.current) return;
    const ids = session.clips.filter((clip) => !clip.completed).map((clip) => clip.id);
    if (!ids.length) return;
    tuneOwner.current = 'batch';
    try {
      let tuned = 0;
      for (const [index, id] of ids.entries()) {
        if (sessionRef.current?.id !== session.id) return;
        setRetuneProgress({ current: index + 1, total: ids.length });
        if (await tuneClip(id, false, true)) tuned += 1;
      }
      if (sessionRef.current?.id === session.id) {
        setStatus(`Re-tuned ${tuned === ids.length ? tuned : `${tuned} of ${ids.length}`} unfinished clip${ids.length === 1 ? '' : 's'}`);
      }
    } catch (error) {
      reportError(error);
    } finally {
      tuneOwner.current = undefined;
      setRetuneProgress(undefined);
    }
  };

  const removeClip = (clipId: string) => {
    if (!session || busy) return;
    const clips = session.clips.filter((clip) => clip.id !== clipId);
    setUndo({ session, selectedClipId });
    setSession({ ...session, clips });
    setSelectedClipId(clips[0]?.id);
    setNotice({ kind: 'info', message: 'Clip removed from the project queue.' });
  };

  const moveClip = (clipId: string, delta: number) => {
    if (!session || busy) return;
    const clips = [...session.clips];
    const from = clips.findIndex((clip) => clip.id === clipId);
    const to = Math.max(0, Math.min(clips.length - 1, from + delta));
    if (from === to) return;
    [clips[from], clips[to]] = [clips[to], clips[from]];
    setSession((current) => current?.id === session.id ? { ...current, clips } : current);
  };

  const markUnfinished = (clipId: string) => { if (!session || busy) return; setUndo({ session, selectedClipId }); updateClip(clipId, { completed: false, outputPath: undefined, pngFramesPath: undefined, processingEngine: undefined, fallbackReason: undefined, outputWarnings: undefined }); setNotice({ kind: 'info', message: 'Clip moved back to To export. Its earlier export stays on disk.' }); setStatus('Clip moved back to To export. Its earlier export stays on disk.'); };
  const resetCompleted = () => { if (!session || busy) return; setUndo({ session, selectedClipId }); setSession({ ...session, clips: session.clips.map((clip) => clip.completed ? { ...clip, completed: false, outputPath: undefined, pngFramesPath: undefined, processingEngine: undefined, fallbackReason: undefined, outputWarnings: undefined } : clip) }); setNotice({ kind: 'info', message: 'Exported clips moved back to To export. Earlier exports stay on disk.' }); };
  const clearUnfinished = () => {
    if (!session || busy) return;
    const clips = session.clips.filter((clip) => clip.completed);
    if (clips.length === session.clips.length) return;
    setUndo({ session, selectedClipId });
    setSession({ ...session, clips });
    if (!clips.some((clip) => clip.id === selectedClipId)) setSelectedClipId(clips[0]?.id);
    setNotice({ kind: 'info', message: 'Clips not exported yet were removed from the project.' });
  };
  const joinRanges = () => {
    if (!session || busy) return;
    const clips = joinTouchingClips(session.clips, (sourceId) => 1 / (session.sources.find((source) => source.id === sourceId)?.sourceAnalysis.fps || 30));
    if (clips.length === session.clips.length) return setStatus('No touching clips to join.');
    setUndo({ session, selectedClipId });
    setSession({ ...session, clips });
    if (!clips.some((clip) => clip.id === selectedClipId)) setSelectedClipId(clips[0]?.id);
    setNotice({ kind: 'info', message: 'Touching clips joined.' });
  };

  // One place that records an export on its clip (single and batch). A clip whose recipe was
  // edited mid-render keeps its new recipe and stays Ready.
  const applyExportResult = (projectId: string, clipId: string, exportedRecipe: ClipRecipe, result: SessionClip) => setSession((current) => {
    if (!current || current.id !== projectId) return current;
    return { ...current, clips: current.clips.map((clip) => clip.id !== clipId ? clip : { ...clip, completed: JSON.stringify(clip.recipe) === JSON.stringify(exportedRecipe), outputPath: result.outputPath, processingEngine: result.processingEngine, fallbackReason: result.fallbackReason, pngFramesPath: result.pngFramesPath, receiptPath: result.receiptPath, outputWarnings: result.outputWarnings }) };
  });

  const exportSelected = async () => {
    if (!selectedClip || !preferences || !session || busy || tuneOwner.current === 'batch') return;
    const source = session?.sources.find((item) => item.id === selectedClip.sourceId);
    if (!source) return setStatus('The source for this clip is unavailable.');
    if (tuningClipId) await window.cuttingFloor.cancelTune(); // untuned clips export with the brain recipe
    const projectId = session.id;
    const clipId = selectedClip.id;
    const [clip] = ensureBrain([selectedClip]);
    const exportedRecipe = clip.recipe;
    try {
      setProgress({ clipId: selectedClip.id, percent: 0, message: 'Preparing export' });
      setExportStartedAt(Date.now());
      setStatus('Starting VapourSynth…');
      const completed = await window.cuttingFloor.exportClip({ source, clip, projectName: session.name, exportRoot: exportRootOverride ?? session.exportPath ?? preferences.exportPath });
      if (completed) {
        const latestClip = sessionRef.current?.id === projectId ? sessionRef.current.clips.find((clip) => clip.id === clipId) : undefined;
        const recipeChanged = Boolean(latestClip && JSON.stringify(latestClip.recipe) !== JSON.stringify(exportedRecipe));
        applyExportResult(projectId, clipId, exportedRecipe, completed);
        setExportRootOverride(undefined);
        const warning = completed.outputWarnings?.[0];
        setStatus(recipeChanged ? `Exported ${completed.name} with the previous recipe; current changes remain Ready.` : warning ?? `Exported ${completed.name}`);
        if (warning) { setUndo(undefined); setNotice({ kind: 'info', message: warning }); }
        const index = session.clips.findIndex((clip) => clip.id === completed.id);
        const next = [...session.clips.slice(index + 1), ...session.clips.slice(0, index)].find((clip) => !clip.completed);
        if (next) setSelectedClipId(next.id);
      } else setStatus('Export cancelled');
    } catch (error) {
      if (isAbort(error)) setStatus('Export cancelled; incomplete output removed and completed work preserved.');
      else reportError(error);
    } finally { setExportStartedAt(undefined); }
  };

  const tuneClip = async (clipId: string, manual: boolean, batch = false) => {
    const project = sessionRef.current;
    const target = project?.clips.find((clip) => clip.id === clipId);
    if (!target || !preferences || !project || busy || (batch ? tuneOwner.current !== 'batch' : Boolean(tuneOwner.current))) return false;
    const projectId = project.id;
    const source = project.sources.find((item) => item.id === target.sourceId);
    if (!source || source.missing) { if (manual) setStatus('The source for this clip is unavailable.'); return false; }
    if (!batch) tuneOwner.current = 'clip';
    tuneAttempted.current.add(clipId);
    const initialEvidence = { combPixels: source.sourceAnalysis.combPixels ?? 0, distinctLumaLevels: source.sourceAnalysis.distinctLumaLevels ?? 256, neighborDiff: source.sourceAnalysis.noise ?? 0 };
    // Strengths use the recipe as it is when tuning finishes (the size may change mid-tune).
    const brainNow = () => suggestedRecipePatch(source.sourceAnalysis, sessionRef.current?.clips.find((clip) => clip.id === clipId)?.recipe ?? target.recipe);
    let stop: (() => void) | undefined;
    try {
      stop = window.cuttingFloor.onPreviewTuneProgress((prog) => setTuneStatus(prog.message));
      setTuningClipId(clipId);
      setTuneStatus('Rendering first preview');
      let round = 0;
      const renderAndAnalyze = async (settings: PreviewSettings) => {
        round += 1;
        setTuneStatus(`Round ${round} · rendering preview`);
        return window.cuttingFloor.tunePreview({ source, clip: target, projectName: project.name, exportRoot: exportRootOverride ?? project.exportPath ?? preferences.exportPath }, settings);
      };
      const result = await runPreviewLoop(previewSettingsForEvidence(initialEvidence), 5, renderAndAnalyze);
      if (!sessionRef.current?.clips.some((clip) => clip.id === clipId) || sessionRef.current.id !== projectId) return false;
      const patch = previewSettingsToRecipePatch(result.settings, brainNow());
      updateRecipe(patch, clipId);
      updateClip(clipId, { selfTuned: patch });
      // Processed preview pixels are clip-specific; keep the source scan unchanged for later retunes.
      const fixes = Object.entries({ deinterlace: result.settings.deinterlace, deband: result.settings.deband, denoise: result.settings.denoise, sharpen: result.settings.sharpen }).filter(([, on]) => on).map(([k]) => k);
      setTuneResults((current) => ({ ...current, [clipId]: { converged: result.converged, rounds: result.rounds.length } }));
      setTuneStatus(result.converged ? `Converged after ${result.rounds.length} round${result.rounds.length === 1 ? '' : 's'}` : `Stopped after ${result.rounds.length} rounds (no further improvement)`);
      if (manual) setStatus(fixes.length ? `Self-tune set: ${fixes.join(', ')}. Ready to export.` : 'Self-tune found nothing to add. Ready to export.');
    } catch (error) {
      if (isAbort(error) || sessionRef.current?.id !== projectId || !sessionRef.current.clips.some((clip) => clip.id === clipId)) return false;
      if (!stop) { if (batch) throw error; if (manual) reportError(error); return false; }
      // Never leave the clip unprocessed: fall back to the source scan's recipe.
      const patch = previewSettingsToRecipePatch(previewSettingsForEvidence(initialEvidence), brainNow());
      updateRecipe(patch, clipId);
      updateClip(clipId, { selfTuned: patch });
      setTuneResults((current) => {
        const next = { ...current };
        delete next[clipId];
        return next;
      });
      if (manual) reportError(`Self-tune couldn't render a preview, so the recipe was set from the source scan instead. ${errorMessage(error)}`);
      else console.warn('[self-tune] preview failed; used the source-scan recipe', error);
    } finally {
      try { stop?.(); } finally {
        if (!batch) tuneOwner.current = undefined;
        setTuningClipId(undefined);
        setTuneStatus('');
      }
    }
    return true;
  };

  // Background self-tune: every untouched clip gets tuned as soon as it lands in the queue, one at a
  // time, the selected clip first, paused while an export or import runs. Size picked later is
  // handled by updateRecipe (self-tuned sharpen follows the size).
  useEffect(() => {
    if (!session || !preferences || busy || tuneOwner.current) return;
    const candidates = session.clips.filter((clip) => untouched(clip) && !tuneAttempted.current.has(clip.id) && session.sources.some((item) => item.id === clip.sourceId && !item.missing));
    const next = candidates.find((clip) => clip.id === selectedClipId) ?? candidates[0];
    if (next) void tuneClip(next.id, false);
  }, [session?.clips, busy, tuningClipId, selectedClipId, preferences, retuning]);

  const exportAll = async () => {
    if (!session || !preferences || busy || tuneOwner.current === 'batch') return;
    if (tuningClipId) await window.cuttingFloor.cancelTune();
    const readyClips = ensureBrain(session.clips.filter((clip) => !clip.completed));
    if (!readyClips.length) return;
    const projectId = session.id;
    const failed: string[] = [];
    let done = 0;
    setExportStartedAt(Date.now()); // marks the app busy: no tab switches, no second export cancelling this one
    try {
      for (const clip of readyClips) {
        const source = session.sources.find((item) => item.id === clip.sourceId);
        if (!source) { failed.push(clip.name); continue; }
        setBatchProgress({ done, total: readyClips.length, message: `Rendering ${clip.name}` });
        try {
          const result = await window.cuttingFloor.exportClip({ source, clip, projectName: session.name, exportRoot: exportRootOverride ?? session.exportPath ?? preferences.exportPath });
          done += 1;
          applyExportResult(projectId, clip.id, clip.recipe, result);
        } catch (error) {
          if (isAbort(error)) throw error;
          failed.push(clip.name); // one bad clip must not stop the rest of the queue
        }
      }
      if (failed.length) reportError(`Batch export finished — ${done} of ${readyClips.length} rendered. Failed: ${failed.join(', ')}. Open each one in Process clips to see why.`);
      else setStatus(`Batch export finished — ${done} of ${readyClips.length} clips rendered.`);
    } catch (error) {
      if (isAbort(error)) setStatus(`Batch export stopped — ${done} of ${readyClips.length} clips completed.`);
      else reportError(error);
    } finally {
      setBatchProgress(null);
      setExportStartedAt(undefined);
    }
  };

  const chooseExportFolder = async () => {
    if (!preferences) return;
    try {
    const folder = await window.cuttingFloor.chooseLocation('exportPath', exportRootOverride ?? session?.exportPath ?? preferences.exportPath);
      if (folder) setExportRootOverride(folder);
    } catch (error) { reportError(error); }
  };

  const savePreferences = async (next: StudioPreferences) => {
    setSaveState('saving');
    try { setPreferences(await window.cuttingFloor.savePreferences(next)); setSaveState('saved'); }
    catch (error) { setSaveState('error'); reportError(error); }
  };

  const closeWelcome = () => {
    setShowWelcome(false);
    setWelcomeStep(0);
    void savePreferences({ ...preferences!, onboardingComplete: true });
  };

  const submitProjectDialog = async () => {
    if (!projectDialog?.name.trim()) return;
    const dialog = projectDialog;
    setProjectDialog(undefined);
    if (dialog.mode === 'create') await createProject(dialog.name.trim());
    else if (dialog.id) await renameProject(dialog.id, dialog.name.trim());
  };

  const modalKey = showWelcome ? 'welcome' : showHelp ? 'help' : downloadSetup ? 'download' : projectDialog ? 'project' : deleteDialog ? 'delete' : undefined;

  useEffect(() => {
    if (!modalKey) return;
    modalReturnFocus.current = document.activeElement as HTMLElement;
    window.setTimeout(() => modal.current?.querySelector<HTMLElement>('[autofocus], input, button, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (showWelcome) closeWelcome();
        else if (showHelp) setShowHelp(false);
        else if (downloadSetup) setDownloadSetup(undefined);
        else if (deleteDialog) setDeleteDialog(undefined);
        else setProjectDialog(undefined);
        return;
      }
      if (event.key !== 'Tab' || !modal.current) return;
      const focusable = [...modal.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); modalReturnFocus.current?.focus(); };
  }, [modalKey]);

  if (loadingError) return <div className="startup-error" role="alert"><img src={appIcon} alt="" /><h1>Vapormint could not open</h1><p>{loadingError}</p><button className="primary" onClick={() => window.location.reload()}>Try again</button><small>Your projects remain saved.</small></div>;
  if (!session || !preferences) return <div className="loading" role="status" aria-live="polite">Opening Vapormint…</div>;
  const modalOpen = Boolean(modalKey);
  const dark = preferences.theme !== 'light';
  const newProject = () => setProjectDialog({ mode: 'create', name: 'Untitled Vapormint' });

  return <div className={`app-shell theme-${dark ? 'dark' : 'light'}${appearance.reduceTransparency ? ' solid' : ''}`} data-palette={appearance.palette}>
    <div className="atmo" aria-hidden="true" />
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="titlebar" aria-hidden={modalOpen} inert={modalOpen ? true : undefined}>
      <div className="wordmark"><i className="wordmark-strip" aria-hidden="true" />Vapormint</div>
      <nav className="nav-links" aria-label="Main navigation">{nav.map(([name, label]) => <button key={name} disabled={busy || retuning} className={view === name ? 'active' : ''} aria-current={view === name ? 'page' : undefined} onClick={() => setView(name)}>{label}</button>)}</nav>
      <div className="nav-side">
        <span className="project-name" title={session.name}>{session.name}</span>
        <button className="nav-text" disabled={retuning} title="Start a new, empty project. The current one stays saved." onClick={newProject}>New project</button>
        <button className="icon-btn" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'} onClick={() => void savePreferences({ ...preferences, theme: dark ? 'light' : 'dark' })}><Icon name={dark ? 'sun' : 'moon'} /></button>
        <button className="icon-btn help-button" aria-label="Help" title="How Vapormint works" onClick={() => setShowHelp(true)}><Icon name="help" /></button>
      </div>
    </header>

    {updateInfo && !updateDismissed && updateInfo.status !== 'current' && <div className={`update-banner${updateInfo.status === 'error' ? ' update-banner-error' : ''}`} role="status" aria-live="polite"><div className="update-banner-copy"><b>{updateInfo.status === 'error' ? 'Update problem' : updateInfo.status === 'available' ? `Version ${updateInfo.version} is available` : updateInfo.status === 'downloading' ? `Updating to ${updateInfo.version}` : `Version ${updateInfo.version} is ready`}</b><small>{updateInfo.status === 'available' ? 'A new release of Vapormint is out.' : updateInfo.message}</small>{updateInfo.status === 'downloading' && <div className="update-banner-progress"><span style={{ width: `${Math.max(0, Math.min(100, updateInfo.percent))}%` }} /></div>}</div>{updateInfo.status === 'error' ? <button className="ghost" onClick={() => { setUpdateDismissed(false); setUpdateInfo(undefined); void window.cuttingFloor.checkForUpdates(); }}>Retry</button> : updateInfo.status === 'available' ? <button className="primary" onClick={() => void window.cuttingFloor.applyUpdate()}>Install update</button> : updateInfo.status === 'downloaded' ? <button className="primary" onClick={() => void window.cuttingFloor.restartUpdate()}>Restart to update</button> : null}<button className="icon-btn update-banner-dismiss" aria-label="Dismiss update notice" title="Dismiss until the next launch" onClick={() => setUpdateDismissed(true)}><Icon name="close" /></button></div>}

    <main id="main-content" aria-hidden={modalOpen} inert={modalOpen ? true : undefined}>
      <ScreenBoundary resetKey={view} onHome={() => setView('home')}>
      {view === 'home' && <Home session={session} projects={projects} busy={busy} onOpenProject={openProject} onRenameProject={(id) => { const project = projects.find((item) => item.id === id); setProjectDialog({ mode: 'rename', id, name: project?.name ?? 'Untitled Vapormint' }); }} onDeleteProject={(id) => setDeleteDialog({ id, name: projects.find((item) => item.id === id)?.name ?? 'this project' })} onNewProject={newProject} onImport={() => importVideos('files')} onSeason={() => importVideos('season')} onWatch={() => importVideos('watch')} onDownload={prepareDownload} onOpenSource={(id) => { setSession({ ...session, activeSourceId: id }); setView('find'); }} />}
      {view === 'find' && <FindMoments
        session={session} activeSource={activeSource} video={video} playhead={playhead} markIn={markIn} markOut={markOut}
        speed={speed} muted={muted} queueCollapsed={queueCollapsed} queueFilter={queueFilter} density={appearance.findDensity} onImport={() => importVideos('files')} onSeek={seek} scrubbing={scrubbing}
        onTime={(value) => { if (scrubbing.current) return; setPlayhead(value); const progressValue = duration ? value / duration : 0; const moved = Math.abs((activeSource?.progress ?? 0) - progressValue) * duration; /* ponytail: every save rewrites the project file, so record progress per 10 s of playback (or at the end) */ if (moved >= 10 || (moved > 0 && value >= duration)) setSession({ ...session, sources: session.sources.map((source) => source.id === activeSource?.id ? { ...source, progress: progressValue } : source) }); }} onMarkIn={() => { setMarkIn(playhead); setStatus(`Clip start set at ${formatTime(playhead)}`); }} onMarkOut={() => { setMarkOut(playhead); setStatus(`Clip end set at ${formatTime(playhead)}`); }} onQueue={queueClip}
        onSpeed={(next) => { setSpeed(next); if (video.current) video.current.playbackRate = next; }}
        onToggleMute={() => setMuted((value) => !value)} onFilter={setQueueFilter} onJoin={joinRanges} onResetCompleted={resetCompleted} onClearUnfinished={clearUnfinished} onMarkUnfinished={markUnfinished} onExportAll={exportAll} exportingCount={batchProgress?.total ?? 0} batchProgress={batchProgress}
        onToggleReviewed={() => setSession({ ...session, sources: session.sources.map((source) => source.id === activeSource?.id ? { ...source, finished: !source.finished } : source) })}
        onReanalyze={() => void reanalyzeActiveSource()}
        emptySourceCount={emptySources.length} busy={busy} onReanalyzeEmpty={() => void reanalyzeSources(emptySources)}
        onToggleQueue={() => setQueueCollapsed((value) => !value)} onSelectSource={(id) => setSession({ ...session, activeSourceId: id })}
        expertMode={preferences.expertMode} selectedClip={selectedClip}
        onRemove={removeClip} onSelectClip={(id) => { setSelectedClipId(id); setView('process'); }}
      />}
      {view === 'process' && <ProcessClips
        missingTools={missingTools} density={appearance.processDensity}
        session={session} source={selectedSource} clip={selectedClip} progress={progress} status={status} onSelect={setSelectedClipId}
        onRecipe={updateRecipe} onExport={exportSelected} onCancel={() => window.cuttingFloor.cancelTask()}
        onMove={moveClip} onRemove={removeClip} expertMode={preferences.expertMode}
        onToggleExpert={() => void savePreferences({ ...preferences, expertMode: !preferences.expertMode })}
        exportRoot={exportRootOverride ?? session.exportPath ?? preferences.exportPath} exporting={Boolean(exportStartedAt)} exportElapsed={exportElapsed} onChooseExportFolder={chooseExportFolder}
        onRetuneUnfinished={retuneUnfinished} retuning={retuning}
        onResetAll={resetCompleted}
        onFind={() => setView('find')}
        onTune={() => selectedClip && void tuneClip(selectedClip.id, true)} tuning={Boolean(tuningClipId) && tuningClipId === selectedClip?.id} tuningClipId={tuningClipId} tuneStatus={tuneStatus} tuneResult={selectedClip ? tuneResults[selectedClip.id] ?? null : null} busy={busy}
        onLook={(look) => selectedClip && updateRecipe(applyLook(selectedClip.recipe, look, selectedSource?.sourceAnalysis))}
        onAspect={(aspectPreset) => { if (!selectedClip || !selectedSource) return; const oriented = orientedSourceDimensions(selectedSource.sourceAnalysis.width, selectedSource.sourceAnalysis.height, selectedClip.recipe.rotation); updateRecipe(fitCropToAspect({ ...selectedClip.recipe, aspectPreset }, oriented.width, oriented.height)); }}
        onCrop={(edge, value) => { if (!selectedClip || !selectedSource) return; const oriented = orientedSourceDimensions(selectedSource.sourceAnalysis.width, selectedSource.sourceAnalysis.height, selectedClip.recipe.rotation); updateRecipe(setCropEdge(selectedClip.recipe, edge, value, oriented.width, oriented.height)); }}
      />}
      {view === 'settings' && <Settings session={session} preferences={preferences} appearance={appearance} onAppearance={setAppearance} runtime={runtime} saveState={saveState} onSession={setSession} onWorkspace={applyWorkspace} onPreferences={savePreferences} onError={reportError} onNotice={(message) => { setUndo(undefined); setNotice({ kind: 'info', message }); }} onShowWelcome={() => { setWelcomeStep(0); setShowWelcome(true); }} onHelp={() => setShowHelp(true)} onWatch={() => importVideos('watch')} busy={busy} />}
      </ScreenBoundary>
    </main>
    {downloadSetup && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDownloadSetup(undefined); }}>
      <form ref={(node) => { modal.current = node; }} className="dialog download-dialog" role="dialog" aria-modal="true" aria-labelledby="download-dialog-title" onSubmit={(event) => { event.preventDefault(); void downloadVideo(); }}>
        <h2 id="download-dialog-title">New download project</h2><p>Live download and processing progress shows once you start.</p>
        <label className="field"><span>Project name</span><input autoFocus maxLength={100} value={downloadSetup.name} onChange={(event) => setDownloadSetup({ ...downloadSetup, name: event.target.value })} /></label>
        <label className="field"><span>YouTube access</span><select value={downloadSetup.browser} onChange={(event) => setDownloadSetup({ ...downloadSetup, browser: event.target.value as DownloadBrowser })}><option value="none">Public link only</option><option value="edge">Use Microsoft Edge sign-in</option><option value="chrome">Use Google Chrome sign-in</option><option value="firefox">Use Firefox sign-in</option><option value="brave">Use Brave sign-in</option></select><small>Only choose a browser if YouTube requests sign-in. yt-dlp reads its local cookies for this download; they are not stored by Vapormint.</small></label>
        <label className="field"><span>Save the downloaded video to</span><div className="location-row"><input className="path-input" readOnly title={downloadSetup.downloadPath} value={downloadSetup.downloadPath} /><button type="button" className="ghost" onClick={() => void chooseDownloadFolder('downloadPath')}>Choose</button></div></label>
        <label className="field"><span>Save finished clips and PNG frames to</span><div className="location-row"><input className="path-input" readOnly title={downloadSetup.exportPath} value={downloadSetup.exportPath} /><button type="button" className="ghost" onClick={() => void chooseDownloadFolder('exportPath')}>Choose</button></div></label>
        <div className="dialog-actions"><button type="button" className="ghost" onClick={() => setDownloadSetup(undefined)}>Cancel</button><button className="primary" disabled={!downloadSetup.name.trim()} title={downloadSetup.name.trim() ? undefined : 'Name the project first.'}>Start download</button></div>
      </form>
    </div>}
    {projectDialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setProjectDialog(undefined); }}>
      <form ref={(node) => { modal.current = node; }} className="dialog project-dialog" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title" onSubmit={(event) => { event.preventDefault(); void submitProjectDialog(); }}>
        <h2 id="project-dialog-title">{projectDialog.mode === 'create' ? 'Create a new project' : 'Rename project'}</h2>
        <label className="field"><span>Project name</span><input autoFocus maxLength={100} value={projectDialog.name} onChange={(event) => setProjectDialog({ ...projectDialog, name: event.target.value })} /></label>
        <div className="dialog-actions"><button type="button" className="ghost" onClick={() => setProjectDialog(undefined)}>Cancel</button><button className="primary" disabled={!projectDialog.name.trim()} title={projectDialog.name.trim() ? undefined : 'Type a name first.'}>{projectDialog.mode === 'create' ? 'Create project' : 'Save name'}</button></div>
      </form>
    </div>}
    {deleteDialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteDialog(undefined); }}>
      <section ref={(node) => { modal.current = node; }} className="dialog project-dialog delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-dialog-title" aria-describedby="delete-dialog-body">
        <h2 id="delete-dialog-title">Delete project “{deleteDialog.name}”?</h2>
        <p id="delete-dialog-body">Its session, cached thumbnails and playback copies are removed from the Vapormint library. Original source videos and finished exports are not deleted.</p>
        <div className="dialog-actions"><button className="ghost" autoFocus onClick={() => setDeleteDialog(undefined)}>Cancel</button><button className="danger-btn" onClick={() => { const { id } = deleteDialog; setDeleteDialog(undefined); void deleteProject(id); }}>Delete project</button></div>
      </section>
    </div>}
    {showHelp && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHelp(false); }}>
      <section ref={(node) => { modal.current = node; }} className="dialog help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <h2 id="help-title">How Vapormint works</h2>
        <p>Turn long videos into gif-ready clips and PNG frames, in three steps.</p>
        <Steps />
        <h3>Keyboard shortcuts in Find moments</h3>
        <ShortcutList />
        <div className="dialog-actions"><button className="ghost" onClick={() => { setShowHelp(false); setWelcomeStep(0); setShowWelcome(true); }}>Show welcome guide</button><button className="primary" autoFocus onClick={() => setShowHelp(false)}>Close</button></div>
      </section>
    </div>}
    {changelog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setChangelog(undefined); }}>
      <form ref={(node) => { modal.current = node; }} className="dialog project-dialog" role="dialog" aria-modal="true" aria-labelledby="changelog-dialog-title" onSubmit={(event) => { event.preventDefault(); }}>
        <h2 id="changelog-dialog-title">What's new in {changelog.version}</h2>
        <div className="changelog-body" dangerouslySetInnerHTML={{ __html: changelog.notes.replace(/\n/g, '<br />') }} />
        <div className="dialog-actions"><button className="primary" onClick={async () => { await savePreferences({ ...preferences, lastUpdatedVersion: changelog.version }); setChangelog(undefined); }}>Got it</button></div>
      </form>
    </div>}
    {taskStartedAt && <aside className="global-task glass" aria-busy="true" aria-live="polite">
      <span className="global-task-spinner" aria-hidden="true" />
      <div><span>{taskKind === 'download' ? 'Downloading video' : 'Preparing source'}</span><b>{taskProgress?.message ?? 'Preparing safely'}</b><small>{Math.floor(taskElapsed / 60)}:{String(taskElapsed % 60).padStart(2, '0')} elapsed</small></div>
      <strong>{Math.round(taskProgress?.percent ?? 0)}%</strong>
      <button className="ghost" onClick={() => window.cuttingFloor.cancelTask()}>Stop safely</button>
      <div className="progress-track" role="progressbar" aria-label={taskKind === 'download' ? 'Video download progress' : 'Source preparation progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(taskProgress?.percent ?? 0)}><i style={{ width: `${taskProgress?.percent ?? 0}%` }} /></div>
    </aside>}
    {showWelcome && <div className="modal-backdrop welcome-backdrop">
      <section ref={(node) => { modal.current = node; }} className="dialog welcome-dialog" role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-body">
        <div className="welcome-brand"><span className="wordmark"><i className="wordmark-strip" aria-hidden="true" />Vapormint</span><span className="welcome-step">Step {welcomeStep + 1} of {welcomeSteps.length}</span><button className="icon-btn" autoFocus aria-label="Close welcome guide" title="Close guide" onClick={closeWelcome}><Icon name="close" /></button></div>
        <div className="welcome-copy"><h2 id="welcome-title">{welcomeSteps[welcomeStep].title}</h2><p id="welcome-body">{welcomeSteps[welcomeStep].body}</p><small>{welcomeSteps[welcomeStep].note}</small></div>
        <div className="welcome-footer"><div className="welcome-progress" aria-label={`Step ${welcomeStep + 1} of ${welcomeSteps.length}`}>{welcomeSteps.map((step, index) => <span key={step.title} className={index === welcomeStep ? 'active' : index < welcomeStep ? 'complete' : ''} />)}</div><button className="text-button" onClick={closeWelcome}>Skip</button>{welcomeStep > 0 && <button className="ghost" onClick={() => setWelcomeStep((step) => step - 1)}>Back</button>}<button className="primary" onClick={() => welcomeStep === welcomeSteps.length - 1 ? closeWelcome() : setWelcomeStep((step) => step + 1)}>{welcomeStep === welcomeSteps.length - 1 ? 'Enter Vapormint' : 'Next'}</button></div>
      </section>
    </div>}
    {notice && <aside className={`app-notice glass ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}><span>{notice.kind === 'error' ? 'Something needs attention' : 'Project updated'}</span><p>{notice.message}</p><div className="notice-actions">{undo && notice.kind === 'info' && <button className="notice-undo" onClick={() => { setSession(undo.session); setSelectedClipId(undo.selectedClipId); setUndo(undefined); setNotice(undefined); setStatus('Last project change undone.'); }}>Undo</button>}<button className="icon-btn" aria-label="Dismiss message" onClick={() => { setUndo(undefined); setNotice(undefined); }}><Icon name="close" /></button></div></aside>}
    <footer className="app-statusbar"><span className="statusbar-status"><i className={`status-dot ${busy ? 'working' : ''}`} aria-hidden="true" />{view === 'process' ? session.name : status}</span><span className="statusbar-retune" role="status" aria-atomic="true">{retuneProgress && <><span>Now tuning clip {retuneProgress.current} of {retuneProgress.total}</span><span id="retune-export-status">You can export when this batch finishes.</span></>}</span><span className="statusbar-tagline">{session.sources.length} source{session.sources.length === 1 ? '' : 's'}, {session.clips.length} clip{session.clips.length === 1 ? '' : 's'}</span><span className="statusbar-save">{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save error' : 'All changes saved'}</span></footer>
  </div>;
}

function ShortcutList() {
  return <dl className="shortcut-list">{shortcuts.map(([keys, action]) => <div key={keys}><dt>{keys.split(' + ').map((key, index) => <span key={key}>{index > 0 && ' + '}<kbd>{key}</kbd></span>)}</dt><dd>{action}</dd></div>)}</dl>;
}

// A render error in one screen must not blank the whole window (it did before: no boundary, so React unmounted everything).
class ScreenBoundary extends Component<{ children: ReactNode; resetKey: string; onHome(): void }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[screen] render failed', error); }
  componentDidUpdate(previous: { resetKey: string }) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: undefined });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <section className="page empty-page screen-error" role="alert"><div className="empty-card glass"><h1>This screen hit a problem</h1><p>Your projects are saved. Go back to Home and try again. If it keeps happening, copy the diagnostics from Settings.</p><small>{this.state.error.message}</small><button className="primary" onClick={this.props.onHome}>Back to Home</button></div></section>;
  }
}

type ReelItem = { url: string; start: number; end: number };
// "Uncut moments": random 4 s windows from this project's videos that no clip covers yet.
function uncutMoments(session: StudioSession): ReelItem[] {
  return session.sources.filter((source) => !source.missing && source.fileUrl && source.sourceAnalysis.duration > 8).flatMap((source) => {
    const taken = session.clips.filter((clip) => clip.sourceId === source.id);
    const out: ReelItem[] = [];
    for (let attempt = 0; attempt < 12 && out.length < 3; attempt++) {
      const start = Math.random() * (source.sourceAnalysis.duration - 4);
      if (!taken.some((clip) => start < clip.end && start + 4 > clip.start)) out.push({ url: source.fileUrl, start, end: start + 4 });
    }
    return out;
  });
}

function ClipReel({ session, mode }: { session: StudioSession; mode: 'clips' | 'uncut' }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const idx = useRef(0);
  const [clips, setClips] = useState<ReelItem[]>([]);

  useEffect(() => {
    const shuffle = (items: ReelItem[]) => { for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; } idx.current = 0; setClips(items); };
    if (mode === 'uncut') return shuffle(uncutMoments(session));
    window.cuttingFloor.loadReelClips().then(shuffle).catch(() => {});
  }, [mode, session.id, session.clips.length, session.sources.length]);

  useEffect(() => {
    const v = videoRef.current;
    const canvas = canvasRef.current;
    if (!v || !canvas || !clips.length) return;
    let url = '';
    const holdFrame = () => {
      try {
        canvas.width = v.videoWidth; canvas.height = v.videoHeight;
        canvas.getContext('2d')!.drawImage(v, 0, 0);
        canvas.style.display = 'block';
      } catch {}
    };
    const load = () => {
      const clip = clips[idx.current % clips.length];
      const seekPlay = () => { v.currentTime = clip.start; v.play().catch(() => {}); };
      if (url !== clip.url) {
        holdFrame();
        url = clip.url;
        v.src = clip.url;
        v.addEventListener('loadedmetadata', seekPlay, { once: true });
      } else if (v.readyState >= 1) { seekPlay(); } else { v.addEventListener('loadedmetadata', seekPlay, { once: true }); }
    };
    // Per-frame check: timeupdate fires only every ~250ms, so clips overran into the next shot and then jumped.
    // The held frame is dropped only once a frame from inside the new clip is on screen.
    let frame = 0;
    const tick = (_now: number, meta: VideoFrameCallbackMetadata) => {
      const clip = clips[idx.current % clips.length];
      if (!v.seeking && meta.mediaTime >= clip.start - 0.1) {
        canvas.style.display = 'none';
        if (meta.mediaTime >= clip.end - 0.05) { idx.current++; load(); }
      }
      frame = v.requestVideoFrameCallback(tick);
    };
    frame = v.requestVideoFrameCallback(tick);
    load();
    return () => v.cancelVideoFrameCallback(frame);
  }, [clips]);

  if (!clips.length) {
    const thumb = session.sources.find((s) => s.thumbnailUrl);
    return thumb?.thumbnailUrl ? <img src={thumb.thumbnailUrl} alt="" /> : <span className="preview-empty" />;
  }
  return <><video ref={videoRef} muted playsInline /><canvas ref={canvasRef} style={{ display: 'none', position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /></>;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'VM';

function Home({ session, projects, busy, onOpenProject, onRenameProject, onDeleteProject, onNewProject, onImport, onSeason, onWatch, onDownload, onOpenSource }: { session: StudioSession; projects: ProjectCard[]; busy: boolean; onOpenProject(id: string): void; onRenameProject(id: string): void; onDeleteProject(id: string): void; onNewProject(): void; onImport(): void; onSeason(): void; onWatch(): void; onDownload(url: string): boolean; onOpenSource(id: string): void }) {
  const [url, setUrl] = useState('');
  const [reelMode, setReelMode] = useState<'clips' | 'uncut'>('clips');
  const [selectedId, setSelectedId] = useState(session.id);
  const fresh = !projects.length && !session.sources.length;
  const exported = session.clips.filter((clip) => clip.completed).length;
  const pageRef = useRef<HTMLElement>(null);
  const [recentMin, setRecentMin] = useState<number>();
  useLayoutEffect(() => {
    const page = pageRef.current, intro = page?.querySelector('.home-top'), reel = page?.querySelector('.recent-reel');
    if (!page || !intro || !reel) return setRecentMin(undefined);
    // ponytail: when Home overflows, Recent fills one screen, so the bottom stop puts its heading under the nav instead of slicing the hero text.
    const fit = () => { const recent = reel.parentElement!, top = recent.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop, height = reel.getBoundingClientRect().bottom - recent.getBoundingClientRect().top + parseFloat(getComputedStyle(recent).paddingBottom); setRecentMin(top + height > page.clientHeight + 1 && height < page.clientHeight ? page.clientHeight : undefined); };
    const observer = new ResizeObserver(fit); [page, intro, reel].forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [projects.length > 0]);
  const continueEditing = () => { const target = session.sources.find((source) => source.id === session.activeSourceId) ?? session.sources[0]; if (target) onOpenSource(target.id); };
  return <section ref={pageRef} className="page home-page">
    <div className="home-top">
      <div className="hero">
        <div className="hero-media" aria-hidden="true"><ClipReel session={session} mode={reelMode} /></div>
        <div className="hero-copy">
          <div className="hero-switch" role="group" aria-label="Showcase">
            <button aria-pressed={reelMode === 'clips'} title="Plays clips you already cut, from every project." onClick={() => setReelMode('clips')}><i aria-hidden="true" />Your clips</button>
            <button aria-pressed={reelMode === 'uncut'} className="uncut" title="Plays random moments from this project that no clip covers yet." onClick={() => setReelMode('uncut')}><i aria-hidden="true" />Uncut moments</button>
          </div>
          <h1>{session.name}</h1>
          <p className="hero-sub">Turn long videos into gif-ready clips and PNG frames.</p>
          <Steps />
          <div className="hero-meta"><span><b>{session.sources.length}</b> video{session.sources.length === 1 ? '' : 's'}</span><span><b>{session.clips.length}</b> clip{session.clips.length === 1 ? '' : 's'}</span><span><b className="acc">{exported}</b> exported</span></div>
          <div className="hero-actions">
            {session.sources.length > 0 && <button className="primary continue-btn" onClick={continueEditing}>Continue editing</button>}
            <button className={session.sources.length ? 'ghost' : 'primary'} disabled={busy} title={busy ? 'Wait for the current task to finish.' : undefined} onClick={onImport}><Icon name="down" /><span className="add-label">{fresh ? 'Add your first video' : `Add videos to ${session.name}`}</span></button>
          </div>
        </div>
      </div>
      <div className="intake">
        <article className="intake-card glass">
          <h3>Download a video</h3>
          <p>Paste a public link and it downloads into a new project. YouTube and many other public video sites work.</p>
          <div className="intake-actions download-row"><input type="url" spellCheck={false} aria-label="Public video link" placeholder="Paste a video link" disabled={busy} value={url} onChange={(event) => setUrl(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && url.trim() && onDownload(url.trim())) setUrl(''); }} /><button className="ghost" disabled={busy || !url.trim()} title={busy ? 'Wait for the current task to finish.' : !url.trim() ? 'Paste a link first.' : undefined} onClick={() => { if (onDownload(url.trim())) setUrl(''); }}>Download</button></div>
        </article>
        <article className="intake-card glass">
          <h3>Add your footage</h3>
          <p>Single files, or a whole folder of videos at once. Originals stay where they are.</p>
          <div className="intake-actions"><button className="ghost" disabled={busy} onClick={onImport}>Add video files</button><button className="ghost" disabled={busy} title="Adds every video in the folder to this project." onClick={onSeason}>Add a folder</button></div>
        </article>
        <article className="intake-card glass">
          <h3>Watched folders</h3>
          <p>Videos dropped in a watched folder are added to this project, now and later.</p>
          {session.watchFolders.length > 0 ? <ul className="watch-mini">{session.watchFolders.slice(0, 2).map((folder) => <li key={folder} title={folder}><Icon name="folder" /><span>{folder}</span><i className="live-dot" aria-label="Watching" /></li>)}{session.watchFolders.length > 2 && <li className="more">{session.watchFolders.length - 2} more in Settings</li>}</ul> : <p className="intake-note">No folders watched yet.</p>}
          <div className="intake-actions"><button className="ghost" disabled={busy} onClick={onWatch}>Watch a folder</button></div>
        </article>
        <article className="intake-card glass">
          <h3>Start a project</h3>
          <p>A new, empty project with its own videos, clips and export folder. The current one stays saved.</p>
          <div className="intake-actions"><button className="ghost" disabled={busy} onClick={onNewProject}>New project</button></div>
        </article>
      </div>
    </div>
    {projects.length > 0 && <div className="home-recent" style={{ minHeight: recentMin }}>
      <div className="recent-head"><h2>Recent projects</h2><span>{projects.length} project{projects.length === 1 ? '' : 's'}</span></div>
      <div className="recent-reel">{projects.map((project) => <article key={project.id} className={`reel-card glass ${project.id === selectedId ? 'selected' : ''} ${project.id === session.id ? 'active' : ''}`}>
        <button className="reel-select" aria-pressed={project.id === selectedId} title="Select this project. Open opens it." onClick={() => setSelectedId(project.id)}>
          <span className="reel-thumb">{project.thumbnailUrl ? <img src={project.thumbnailUrl} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : <i>{initials(project.name)}</i>}{project.id === session.id && <em className="chip acc">Open now</em>}</span>
          <h3>{project.name}</h3>
          <span className="reel-meta"><span>{project.clipCount} clip{project.clipCount === 1 ? '' : 's'}, {project.completedCount} exported</span><span>{project.sourceCount} video{project.sourceCount === 1 ? '' : 's'}</span></span>
          <span className="meter" aria-hidden="true"><i style={{ width: `${project.clipCount ? (project.completedCount / project.clipCount) * 100 : 0}%` }} /></span>
        </button>
        <div className="reel-actions"><button className="card-btn open" disabled={busy} onClick={() => onOpenProject(project.id)}>Open</button><button className="card-btn" disabled={busy} onClick={() => onRenameProject(project.id)}>Rename</button><span className="spacer" /><button className="card-btn danger" disabled={busy} onClick={() => onDeleteProject(project.id)}>Delete</button></div>
      </article>)}</div>
    </div>}
  </section>;
}

interface FindProps {
  session: StudioSession;
  activeSource?: StudioSession['sources'][number];
  video: React.RefObject<HTMLVideoElement | null>;
  playhead: number;
  markIn?: number;
  markOut?: number;
  speed: number;
  muted: boolean;
  queueCollapsed: boolean;
  queueFilter: 'all' | 'ready' | 'completed';
  density: Density;
  onImport(): void;
  onSeek(value: number): void;
  scrubbing: React.RefObject<boolean>;
  onTime(value: number): void;
  onMarkIn(): void;
  onMarkOut(): void;
  onQueue(): void;
  onSpeed(value: number): void;
  onToggleMute(): void;
  onFilter(value: 'all' | 'ready' | 'completed'): void;
  onJoin(): void;
  onResetCompleted(): void;
  onClearUnfinished(): void;
  onMarkUnfinished(id: string): void;
  onExportAll(): void;
  exportingCount: number;
  batchProgress: { done: number; total: number; message: string } | null;
  onToggleReviewed(): void;
  onReanalyze(): void;
  emptySourceCount: number;
  busy: boolean;
  onReanalyzeEmpty(): void;
  onToggleQueue(): void;
  onSelectSource(id: string): void;
  onRemove(id: string): void;
  onSelectClip(id: string): void;
  selectedClip?: SessionClip;
  expertMode: boolean;
}

// Peaks per source id for this app run; the read is one FFmpeg pass, so it is done once.
const waveforms = new Map<string, number[]>();
function useWaveform(sourceId?: string) {
  const [peaks, setPeaks] = useState<number[]>([]);
  useEffect(() => {
    if (!sourceId) return setPeaks([]);
    const cached = waveforms.get(sourceId);
    setPeaks(cached ?? []);
    if (cached) return;
    let live = true, retry = 0;
    // ponytail: a just-imported source reaches the main process with the next autosave, so one retry covers it.
    const read = () => window.cuttingFloor.sourceWaveform?.(sourceId).then((next) => {
      if (!live) return;
      if (next.length) { waveforms.set(sourceId, next); setPeaks(next); } else if (retry++ < 1) window.setTimeout(read, 1500);
    }).catch(() => undefined);
    void read();
    return () => { live = false; };
  }, [sourceId]);
  return peaks;
}

function Waveform({ peaks }: { peaks: number[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const draw = () => {
      const { width, height } = node.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
      node.width = Math.max(1, Math.round(width * ratio)); node.height = Math.max(1, Math.round(height * ratio));
      const context = node.getContext('2d')!;
      context.scale(ratio, ratio);
      context.fillStyle = getComputedStyle(node).color;
      const bars = Math.max(1, Math.floor(width / 3)), mid = height / 2;
      for (let bar = 0; bar < bars; bar++) {
        const from = Math.floor((bar / bars) * peaks.length), to = Math.max(from + 1, Math.floor(((bar + 1) / bars) * peaks.length));
        let peak = 0; for (let i = from; i < to && i < peaks.length; i++) peak = Math.max(peak, peaks[i]);
        const h = Math.max(2, Math.sqrt(peak) * (height - 4));
        context.fillRect(bar * 3, mid - h / 2, 2, h);
      }
    };
    draw();
    const observer = new ResizeObserver(draw); observer.observe(node);
    return () => observer.disconnect();
  }, [peaks]);
  return peaks.length ? <canvas ref={canvas} className="waveform" aria-hidden="true" /> : <span className="waveform-empty" aria-hidden="true" />;
}

function FindMoments(props: FindProps) {
  const { session, activeSource, video, playhead, markIn, markOut, speed, muted, queueCollapsed, queueFilter } = props;
  const workspace = useRef<HTMLElement>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const peaks = useWaveform(activeSource && !activeSource.missing ? activeSource.id : undefined);
  useEffect(() => { workspace.current?.focus(); setVideoReady(false); }, [activeSource?.id]);
  if (!activeSource) return <EmptyPage title="No videos in this project yet" body="Find moments needs a video to play. Add an episode or video file, then mark the moments you want to keep." action="Add video files" onAction={props.onImport} />;
  const duration = activeSource.sourceAnalysis.duration;
  const frameDuration = 1 / (activeSource.sourceAnalysis.fps || 30);
  const reviewClip = props.selectedClip?.sourceId === activeSource.id ? props.selectedClip : undefined;
  const markHelp = markIn === undefined ? 'Find the moment you want to keep, then mark its start.'
    : markOut === undefined ? 'Mark the end of the moment.'
    : 'Add the marked range as a clip.';
  const at = (seconds: number) => `${duration ? Math.max(0, Math.min(100, (seconds / duration) * 100)) : 0}%`;
  const regionEnd = markOut ?? (markIn !== undefined ? Math.max(markIn, playhead) : undefined);
  const sourceClips = session.clips.filter((clip) => clip.sourceId === activeSource.id);
  const visibleClips = session.clips.filter((clip) => queueFilter === 'all' || (queueFilter === 'ready' ? !clip.completed : clip.completed));
  const togglePlay = () => video.current?.paused ? void video.current.play() : video.current?.pause();
  return <section ref={workspace} tabIndex={-1} className="page find-page">
    <div className="screen-head">
      <div><h1>Find moments</h1></div>
      <div className="pill"><span><b>{sourceClips.length}</b> clip{sourceClips.length === 1 ? '' : 's'} in this video</span><span>Runtime <b className="mono">{formatTime(duration)}</b></span></div>
    </div>
    <div className={`work-grid ${queueCollapsed ? 'rail-collapsed' : ''}`}>
      <div className="work-main">
        <div className="source-row">
          <select aria-label="Video" value={activeSource.id} onChange={(event) => props.onSelectSource(event.target.value)}>{session.sources.map((source) => <option key={source.id} value={source.id}>{source.episodeLabel}</option>)}</select>
          <details className="analysis-popover"><summary className="mini-btn" title="Facts about this video and how it will be processed.">Video details</summary><div className="popover glass"><b>{activeSource.sourceAnalysis.qualitySummary}</b><span className="mono">{[activeSource.sourceAnalysis.codec, activeSource.sourceAnalysis.format, activeSource.sourceAnalysis.pixelFormat, `${activeSource.sourceAnalysis.bitDepth}-bit`, activeSource.sourceAnalysis.bitrate ? `${(activeSource.sourceAnalysis.bitrate / 1_000_000).toFixed(1)} Mbps` : 'bitrate unknown'].join(', ')}</span>{sourceGuidanceItems(activeSource.sourceAnalysis).map((item) => <p key={item.title}>{item.confidence} confidence: {item.title}. {item.recommendation} Evidence: {item.evidence} Check: {item.check}</p>)}<InfoTip>Resolution, bitrate, bit depth, HDR, interlacing, variable frame rate, and freezes are technical clues, not a promise that every frame will look good.</InfoTip><button className="ghost" onClick={props.onReanalyze}>Reanalyze distributed samples</button></div></details>
          {props.emptySourceCount > 1 && <button className="mini-btn" disabled={props.busy} title={props.busy ? 'Wait for the current task to finish.' : 'Some videos are missing their size or length. Reads them one at a time. Stop keeps the ones already done.'} onClick={props.onReanalyzeEmpty}>Read details for {props.emptySourceCount} videos</button>}
          <button className={`mini-btn ${activeSource.finished ? 'acc' : ''}`} aria-pressed={Boolean(activeSource.finished)} title={activeSource.finished ? 'This video is marked done. Click to unmark it. Nothing is exported.' : 'Mark this video as done once you have found all its moments. Nothing is exported.'} onClick={props.onToggleReviewed}>{activeSource.finished ? <><Icon name="check" />Video done</> : 'Mark video done'}</button>
          <button className="mini-btn" title="Add another video to this project." onClick={props.onImport}><Icon name="plus" />Add video</button>
          {!props.expertMode && reviewClip && <button className="mini-btn acc push" disabled={props.busy} onClick={() => props.onSelectClip(reviewClip.id)}>Open in Process clips</button>}
        </div>
        <div className={`player ${playing ? 'playing' : ''}`}>
          {activeSource.missing ? <div className="missing-source">Source moved or deleted<small className="mono">{activeSource.sourcePath}</small></div> : <video ref={video} key={activeSource.id} src={activeSource.fileUrl} poster={activeSource.thumbnailUrl} muted={muted} playsInline onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onLoadedData={() => setVideoReady(true)} onTimeUpdate={(event) => props.onTime(event.currentTarget.currentTime)} onLoadedMetadata={(event) => { event.currentTarget.playbackRate = speed; }} />}
          <span className="tc-big mono" aria-hidden="true">{formatTime(playhead)}</span>
          <span className="src-tag"><b>{activeSource.displayName}</b><span className="mono">{activeSource.sourceAnalysis.width}×{activeSource.sourceAnalysis.height}, {activeSource.sourceAnalysis.fps.toFixed(0)} fps{activeSource.sourceAnalysis.hdr !== 'Unknown' ? `, ${activeSource.sourceAnalysis.hdr}` : ''}</span></span>
          {!activeSource.missing && (!videoReady ? <div className="video-state" role="status">Loading video…</div> : playhead === 0 && !playing && <div className="video-state">Video loaded, press Space to play</div>)}
          {!props.expertMode && <span className="guidance" role="status">{markIn === undefined && markOut === undefined && reviewClip ? 'Open your clip in Process clips, or find another moment.' : markHelp}</span>}
          <div className="markpill glass" aria-hidden="true"><span>Start <b className="mono acc">{markIn === undefined ? 'Not set' : formatTime(markIn)}</b></span><span>End <b className="mono acc">{markOut === undefined ? 'Not set' : formatTime(markOut)}</b></span>{markIn !== undefined && markOut !== undefined && <span>Length <b className="mono">{Math.max(0, markOut - markIn).toFixed(1)}s</b></span>}</div>
        </div>
        <div className="timeline glass">
          <div className="track">
            <Waveform peaks={peaks} />
            {sourceClips.map((clip) => <i key={clip.id} className={`clip-span ${clip.completed ? 'done' : ''}`} style={{ left: at(clip.start), width: `calc(${at(clip.end)} - ${at(clip.start)})` }} />)}
            {markIn !== undefined && regionEnd !== undefined && <i className="region" style={{ left: at(Math.min(markIn, regionEnd)), width: `calc(${at(Math.max(markIn, regionEnd))} - ${at(Math.min(markIn, regionEnd))})` }} />}
            <i className="playhead" style={{ left: at(playhead) }} />
            <input title="Drag directly to scrub through the source." aria-label="Playhead" type="range" min="0" max={duration || 1} step={frameDuration} value={playhead} onPointerDown={() => { props.scrubbing.current = true; }} onPointerUp={() => { props.scrubbing.current = false; }} onChange={(event) => props.onSeek(Number(event.target.value))} />
          </div>
          <div className="time-row mono"><b>{formatTime(playhead)}</b><span>Start {markIn === undefined ? 'not set' : formatTime(markIn)}, end {markOut === undefined ? 'not set' : formatTime(markOut)}</span><b>{formatTime(duration)}</b></div>
          <div className="transport">
            <div className="group">
              <button className="tbtn wide" aria-keyshortcuts="Shift+ArrowLeft" title="Move one second backward. Shift + Left Arrow also works." onClick={() => props.onSeek(playhead - 1)}>−1s</button>
              <button className="tbtn" aria-label="One frame back" aria-keyshortcuts="ArrowLeft" title="Move exactly one frame backward." onClick={() => props.onSeek(playhead - frameDuration)}><Icon name="frameBack" /></button>
              <button aria-label="Play or pause" aria-keyshortcuts="Space" title="Play or pause. Space also works." className="tbtn main" onClick={togglePlay}><Icon name={playing ? 'pause' : 'play'} /></button>
              <button className="tbtn" aria-label="One frame forward" aria-keyshortcuts="ArrowRight" title="Move exactly one frame forward." onClick={() => props.onSeek(playhead + frameDuration)}><Icon name="frameNext" /></button>
              <button className="tbtn wide" aria-keyshortcuts="Shift+ArrowRight" title="Move one second forward. Shift + Right Arrow also works." onClick={() => props.onSeek(playhead + 1)}>+1s</button>
            </div>
            <div className="group speed" role="group" aria-label="Preview speed">{[1, 2, 3].map((value) => <button className="tbtn" title={`${value}× affects preview playback only.`} key={value} aria-pressed={speed === value} onClick={() => props.onSpeed(value)}>{value}×</button>)}</div>
            <button className="tbtn wide" aria-pressed={!muted} title="Audio starts muted and can be restored here." onClick={props.onToggleMute}><Icon name={muted ? 'soundOff' : 'soundOn'} />{muted ? 'Unmute' : 'Mute'}</button>
            <div className="group mark-group">
              <button className="mark-btn" aria-keyshortcuts="I" onClick={props.onMarkIn}><kbd className="keycap">I</kbd>Mark start</button>
              <button className="mark-btn" aria-keyshortcuts="O" onClick={props.onMarkOut}><kbd className="keycap">O</kbd>Mark end</button>
              <button aria-keyshortcuts="Enter" className="primary enter-clip" disabled={markIn === undefined || markOut === undefined} title={markIn === undefined || markOut === undefined ? 'Mark the start and end first.' : 'Add the marked range to the project queue.'} onClick={props.onQueue}>Add clip <kbd>Enter</kbd></button>
            </div>
          </div>
          <div className="shortcut-line"><span><kbd>Space</kbd> play or pause</span><span><kbd>←</kbd><kbd>→</kbd> frame</span><span><kbd>Shift</kbd> + <kbd>←</kbd><kbd>→</kbd> second</span><span><kbd>I</kbd><kbd>O</kbd> start and end</span><span><kbd>Enter</kbd> add clip</span></div>
        </div>
      </div>
      <aside className={`rail glass ${queueCollapsed ? 'collapsed' : ''}`} data-density={props.density}>
        <div className="rail-head"><h2>Clips <span className="chip">{session.clips.length}</span></h2><button className="rail-toggle" title={queueCollapsed ? 'Show the clip list.' : 'Hide the clip list to give the player more room.'} onClick={props.onToggleQueue} aria-expanded={!queueCollapsed}><Icon name={queueCollapsed ? 'railOut' : 'railIn'} /><span className="toggle-label">{queueCollapsed ? 'Show' : 'Collapse'}</span></button></div>
        {!queueCollapsed && <div className="rail-body">
          <div className="seg" role="tablist" aria-label="Show clips">{(['all', 'ready', 'completed'] as const).map((tab) => <button key={tab} role="tab" title={tab === 'all' ? 'Show every clip.' : tab === 'ready' ? 'Show clips that still need to be exported.' : 'Show clips already exported.'} aria-selected={queueFilter === tab} onClick={() => props.onFilter(tab)}>{tab === 'all' ? 'All' : tab === 'ready' ? 'To export' : 'Exported'}</button>)}</div>
          {session.clips.length > 0 && <details className="queue-organise"><summary>Organise clips</summary><div className="queue-tools"><button className="mini-btn" disabled={session.clips.length < 2} title="Combine clips that overlap or touch in the same video." onClick={props.onJoin}>Merge overlapping</button><button className="mini-btn" disabled={!session.clips.some((clip) => clip.completed)} title="Mark every exported clip as not exported. Files on disk are not deleted." onClick={props.onResetCompleted}>Unmark all exported</button><button className="mini-btn" disabled={!session.clips.some((clip) => !clip.completed)} title="Remove all clips not exported yet from this project. You can undo this." onClick={props.onClearUnfinished}>Remove unfinished</button></div></details>}
          {props.batchProgress && <div className="batch-progress" aria-live="polite"><div className="progress-copy"><span>Exporting clips</span><b>{props.batchProgress.message}</b><small>{props.batchProgress.done} of {props.batchProgress.total} clips</small></div><div className="progress-track" role="progressbar" aria-label="Batch export progress" aria-valuemin={0} aria-valuemax={props.batchProgress.total} aria-valuenow={props.batchProgress.done}><i style={{ width: `${props.batchProgress.total ? Math.round((props.batchProgress.done / props.batchProgress.total) * 100) : 0}%` }} /></div><button className="ghost" onClick={() => void window.cuttingFloor.cancelTask()}>Stop safely</button></div>}
          <div className="clip-list">{visibleClips.map((clip) => <div className={`queue-item ${clip.completed ? 'complete' : ''} ${props.selectedClip?.id === clip.id ? 'sel' : ''}`} key={clip.id}>
            <button className="queue-open" title={clip.name} onClick={() => props.onSelectClip(clip.id)}><span className="row-main"><span className="row-title"><b>{clipLabel(clip.name).title}</b><em className={`chip clip-state ${clip.completed ? 'done' : 'acc'}`}>{clip.completed ? 'Exported' : 'To export'}</em></span><small className="mono">{formatTime(clip.start)}, {clipLength(clip)}{clip.selfTuned && !clip.completed ? ', auto-tuned' : ''}</small><small className="clip-source">{clipLabel(clip.name).source}</small></span></button>
            {clip.completed && <button title="Move this clip back to To export. Its earlier export stays on disk." className="row-icon queue-state" aria-label={`Move ${clip.name} back to To export`} onClick={() => props.onMarkUnfinished(clip.id)}><Icon name="undo" /></button>}
            <button className="row-icon remove" title="Remove this clip from the project. The video is not changed." aria-label={`Remove ${clip.name}`} onClick={() => props.onRemove(clip.id)}><Icon name="close" /></button>
          </div>)}
          {!session.clips.length && <div className="empty-state"><h4>No clips yet</h4><p>Clips you mark show up here. Mark a start and end on the player, then add the clip.</p></div>}
          {session.clips.length > 0 && !visibleClips.length && <div className="empty-state"><h4>Nothing in this view</h4><p>{queueFilter === 'ready' ? 'Every clip is exported.' : 'No clip is exported yet.'}</p></div>}</div>
          <button className="ghost process-queue-btn" title="Export every clip that is not exported yet, one after another." disabled={props.exportingCount > 0 || !session.clips.some((clip) => !clip.completed)} onClick={props.onExportAll}>{props.exportingCount ? `Exporting ${props.exportingCount}…` : 'Export all clips'}</button>
          {!session.clips.some((clip) => !clip.completed) && session.clips.length > 0 && <small className="rail-note">Every clip is exported.</small>}
        </div>}
      </aside>
    </div>
  </section>;
}

interface ProcessProps {
  missingTools: string[];
  density: Density;
  session: StudioSession;
  source?: StudioSource;
  clip?: SessionClip;
  progress?: ExportProgress;
  status: string;
  expertMode: boolean;
  exportRoot: string;
  exporting: boolean;
  exportElapsed: number;
  onSelect(id: string): void;
  onRecipe(patch: Partial<ClipRecipe>): void;
  onExport(): void;
  onCancel(): void;
  onMove(id: string, delta: number): void;
  onRemove(id: string): void;
  onLook(look: StudioLook): void;
  onAspect(aspect: ClipRecipe['aspectPreset']): void;
  onCrop(edge: 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom', value: number): void;
  onChooseExportFolder(): void;
  onRetuneUnfinished(): void;
  onResetAll(): void;
  onFind(): void;
  onToggleExpert(): void;
  onTune(): void;
  retuning: boolean;
  tuning: boolean;
  tuneStatus: string;
  tuningClipId?: string;
  tuneResult: { converged: boolean; rounds: number } | null;
  busy: boolean;
}

function ReceiptModal({ receipt, onClose }: { receipt: RenderReceipt; onClose(): void }) {
  const fmt = (n?: number) => n === undefined ? 'Not measured' : String(n);
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Export details for ${receipt.clipName}`} onClick={onClose}>
    <div className="dialog receipt-modal" onClick={(event) => event.stopPropagation()}>
      <div className="receipt-head"><h2 title={receipt.clipName}>{receipt.clipName}</h2><button className="icon-btn" aria-label="Close export details" onClick={onClose}><Icon name="close" /></button></div>
      <dl className="kv-list">
        <div><dt>Rendered</dt><dd>{new Date(receipt.rendered).toLocaleString()}</dd></div>
        <div><dt>Engine</dt><dd>{receipt.engine}{receipt.fallbackReason && <small className="receipt-fallback">{receipt.fallbackReason}</small>}</dd></div>
        <div><dt>Clip range</dt><dd className="mono">{formatTime(receipt.clipRange.start)} to {formatTime(receipt.clipRange.end)}</dd></div>
        <div><dt>Output format</dt><dd>{receipt.recipe.outputFormat}</dd></div>
      </dl>
      <h3>Source</h3><dl className="kv-list">
        <div><dt>Label</dt><dd>{receipt.sourceLabel}</dd></div>
        <div><dt>Path</dt><dd className="mono path" title={receipt.sourcePath}>{receipt.sourcePath}</dd></div>
        <div><dt>Resolution</dt><dd className="mono">{receipt.source.width}×{receipt.source.height}</dd></div>
        <div><dt>Frame rate</dt><dd className="mono">{receipt.source.fps}</dd></div>
        <div><dt>Duration</dt><dd className="mono">{formatTime(receipt.source.duration)}</dd></div>
        <div><dt>Codec</dt><dd>{receipt.source.codec}</dd></div>
        <div><dt>Pixel format</dt><dd className="mono">{receipt.source.pixelFormat}, {receipt.source.bitDepth}-bit</dd></div>
        <div><dt>Color</dt><dd>{receipt.source.hdr}</dd></div>
        <div><dt>Cadence</dt><dd>{receipt.source.scanType}, {receipt.source.fieldOrder}</dd></div>
        {receipt.source.banding !== undefined && <div><dt>Banding</dt><dd className="mono">{fmt(receipt.source.banding)}</dd></div>}
        {receipt.source.noise !== undefined && <div><dt>Noise</dt><dd className="mono">{fmt(receipt.source.noise)}</dd></div>}
      </dl>
      <h3>Outputs</h3><dl className="kv-list">
        <div><dt>Master</dt><dd className="mono path" title={receipt.outputs.masterPath}>{receipt.outputs.masterPath}</dd></div>
        {receipt.outputs.vapourSynthScript && <div><dt>VapourSynth script</dt><dd className="mono path" title={receipt.outputs.vapourSynthScript}>{receipt.outputs.vapourSynthScript}</dd></div>}
        {receipt.outputs.pngFramesFolder && <div><dt>PNG frames</dt><dd className="mono path" title={receipt.outputs.pngFramesFolder}>{receipt.outputs.pngFramesFolder}</dd></div>}
      </dl>
      {receipt.warnings.length > 0 && <><h3>Notes</h3><ul className="receipt-notes">{receipt.warnings.map((w) => <li key={w}>{w}</li>)}</ul></>}
      <p className="receipt-foot">This is the record of the export: the exact source, recipe, engine, and outputs. It is stored as JSON next to the master file.</p>
    </div>
  </div>;
}

function ProcessClips(props: ProcessProps) {
  const [previewSpeed, setPreviewSpeed] = useState(1);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [still, setStill] = useState<{ key: string; url?: string; error?: string }>();
  const [split, setSplit] = useState(50);
  const [previewPosition, setPreviewPosition] = useState(0);
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [recipeIndex, setRecipeIndex] = useState(0);
  const [receipt, setReceipt] = useState<RenderReceipt | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [processFilter, setProcessFilter] = useState<'all' | 'ready' | 'exported'>('all');
  const previewVideo = useRef<HTMLVideoElement>(null);
  const clipRef = useRef(props.clip);
  clipRef.current = props.clip;
  const scrubbing = useRef(false);
  const initialSeekKey = useRef('');
  useEffect(() => {
    setRecipeIndex(0);
    setReceipt(null);
  }, [props.clip?.id]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.code !== 'Space' || target.matches('input, select, textarea, button, [contenteditable="true"]')) return;
      event.preventDefault();
      const el = previewVideo.current;
      if (!el) return;
      if (el.paused) { const c = clipRef.current; if (c && (el.currentTime < c.start || el.currentTime >= c.end)) el.currentTime = c.start; void el.play(); } else el.pause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!props.clip || !props.source) return <EmptyPage title="No clips to process yet" body="Clips show up here once you mark a moment on Find moments." action="Find moments" onAction={props.onFind} />;
  const { clip, source } = props;
  const exportDisabled = props.exporting || props.tuning || props.retuning;
  const exportLabel = props.retuning ? 'Export after tuning' : props.exporting ? 'Exporting…' : props.tuning ? 'Getting settings ready…' : 'Export clip';
  const exportReason = props.exporting ? 'An export is running.' : props.retuning ? 'Self-tune is working through the batch.' : props.tuning ? 'Self-tune is still adjusting this recipe.' : undefined;
  const exportDescription = props.retuning ? 'retune-export-status' : undefined;
  const savedTune = clip.selfTuned;
  const savedTuneFields = (['deinterlace', 'deband', 'denoise', 'sharpen'] as const)
    .filter((field) => savedTune?.[field] !== undefined);
  const recipe = clip.recipe;
  const analysis = source.sourceAnalysis;
  const recipes = suggestedRecipes(analysis, recipe);
  const guidanceItems = sourceGuidanceItems(analysis);
  const honestNotes = pixelAdvice(analysis);
  const dimensions = outputDimensions(recipe, source.sourceAnalysis.width, source.sourceAnalysis.height);
  const oriented = orientedSourceDimensions(source.sourceAnalysis.width, source.sourceAnalysis.height, recipe.rotation);
  const sourceAspect = source.sourceAnalysis.width / Math.max(1, source.sourceAnalysis.height);
  const rotated = recipe.rotation === 90 || recipe.rotation === 270;
  const videoStyle = rotated ? { width: `${sourceAspect * 100}%`, height: `${100 / sourceAspect}%`, transform: `rotate(${recipe.rotation}deg)` } : recipe.rotation === 180 ? { transform: 'rotate(180deg)' } : undefined;
  const clipProgress = props.progress?.clipId === clip.id ? props.progress : undefined;
  const previewFrame = 1 / Math.max(1, analysis.fps);
  const unfinishedCount = props.session.clips.filter((item) => !item.completed).length;
  const elapsed = `${Math.floor(props.exportElapsed / 60)}:${String(props.exportElapsed % 60).padStart(2, '0')}`;
  const slowWarning = dimensions.width >= 3840 && recipe.denoise === 'Fine detail';
  const manual = (patch: Partial<ClipRecipe>) => props.onRecipe({ ...patch, look: 'Custom' });
  // A still belongs to one frame of one recipe; moving the playhead or editing the recipe hides it.
  const stillKey = `${clip.id}|${previewPosition}|${JSON.stringify(recipe)}`;
  const stillShown = still?.key === stillKey ? still : undefined;
  const compareFrame = async () => {
    previewVideo.current?.pause();
    setStill({ key: stillKey });
    try { const url = await window.cuttingFloor.renderStill({ source, clip, projectName: props.session.name, exportRoot: props.exportRoot }, previewPosition); setStill((current) => current?.key === stillKey ? { key: stillKey, url } : current); }
    catch (error) { setStill((current) => current?.key === stillKey ? { key: stillKey, error: errorMessage(error) } : current); }
  };
  // Marked while the value is still what self-tune turned on; editing it clears the mark.
  const tuned = (key: keyof ClipRecipe) => { const value = clip.selfTuned?.[key]; return value !== undefined && value !== 'Off' && value !== false && recipe[key] === value; };
  const togglePreview = () => {
    if (!previewVideo.current) return;
    if (previewVideo.current.paused) {
      if (previewVideo.current.currentTime < clip.start || previewVideo.current.currentTime >= clip.end) previewVideo.current.currentTime = clip.start;
      void previewVideo.current.play();
    } else previewVideo.current.pause();
  };
  const seekPreview = (value: number) => {
    const next = Math.max(clip.start, Math.min(clip.end, value));
    if (previewVideo.current) previewVideo.current.currentTime = next;
    setPreviewPosition(next);
  };
  const openReceipt = async (path: string) => {
    const targetClipId = clip.id;
    setReceiptLoading(true);
    try {
      const next = await window.cuttingFloor.readReceipt(path);
      if (clipRef.current?.id === targetClipId) setReceipt(next);
    } catch {
      if (clipRef.current?.id === targetClipId) setReceipt(null);
    } finally {
      if (clipRef.current?.id === targetClipId) setReceiptLoading(false);
    }
  };
  const completedCount = props.session.clips.filter((c) => c.completed).length;
  const exportFolder = `${props.exportRoot}${pathSeparator}${safeFileName(props.session.name)}`;
  const lastExport = clip.outputPath ?? [...props.session.clips].reverse().find((item) => item.outputPath)?.outputPath;
  const totalCount = props.session.clips.length;
  const clipIndex = props.session.clips.findIndex((item) => item.id === clip.id);
  const cropWidth = Math.round(oriented.width * (1 - recipe.cropLeft - recipe.cropRight));
  const cropHeight = Math.round(oriented.height * (1 - recipe.cropTop - recipe.cropBottom));
  const locked = Boolean(aspectRatio(recipe));
  const visibleClips = props.session.clips.filter((item) => processFilter === 'all' || (processFilter === 'ready' ? !item.completed : item.completed));
  const switchRow = (key: 'extractFrames' | 'saveVapourSynthScript' | 'deband' | 'reverse' | 'fade', label: string, tip: string) => <label key={key} className="switch-row" title={tip}><span><span className="t">{label}{key === 'deband' && tuned('deband') && <TunedMark />}</span><span className="d">{tip}</span></span><input type="checkbox" className="switch" checked={recipe[key]} onChange={(event) => key === 'deband' ? manual({ deband: event.target.checked }) : props.onRecipe({ [key]: event.target.checked })} /></label>;
  return <section className="page process-page">
    <div className="screen-head">
      <div><h1>Process clips</h1><p className="sub" title={clip.name}>{clipLabel(clip.name).title}, {formatTime(clip.start)} to {formatTime(clip.end)}, {clipLength(clip)}{clipLabel(clip.name).source ? `, ${clipLabel(clip.name).source}` : ''}</p></div>
      <div className="head-side"><div className="pill"><span><b>{totalCount - completedCount}</b> to export</span><span><b className="acc">{completedCount}</b> exported</span><span>Clip <b>{clipIndex + 1}</b> of {totalCount}</span></div><button className="ghost process-header-export" disabled={exportDisabled} aria-describedby={exportDescription} title={exportReason} onClick={props.onExport}>{exportLabel}</button></div>
    </div>
    <div className={`work-grid ${queueCollapsed ? 'rail-collapsed' : ''}`}>
      <div className="work-main">
        <div className="source-row">
          {props.exporting ? <div className="process-export-strip" aria-live="polite"><div><b>{clipProgress?.message ?? 'Preparing export'}</b><small className="mono">{Math.round(clipProgress?.percent ?? 0)}%, {elapsed} elapsed</small><span><i style={{ width: `${clipProgress?.percent ?? 0}%` }} /></span></div><button className="ghost" onClick={props.onCancel}>Stop safely</button></div> : <div className="reorder"><button className="mini-btn icon-only" aria-label="Move clip earlier" title="Move clip earlier" onClick={() => props.onMove(clip.id, -1)}><Icon name="up" /></button><button className="mini-btn icon-only" aria-label="Move clip later" title="Move clip later" onClick={() => props.onMove(clip.id, 1)}><Icon name="downArrow" /></button><button className="mini-btn" disabled={props.retuning} title={props.retuning ? 'Wait for the batch re-tune to finish.' : 'Remove this clip from the project. You can undo this.'} onClick={() => props.onRemove(clip.id)}>Remove</button></div>}
          <div className="still-row">{stillShown?.url ? <><span>Original</span><input type="range" min="0" max="100" value={split} aria-label="Before and after split" onChange={(event) => setSplit(Number(event.target.value))} /><span>Processed</span><button className="mini-btn" onClick={() => setStill(undefined)}>Hide</button></> : <><button className="mini-btn" disabled={isPreviewPlaying || Boolean(stillShown && !stillShown.error) || props.exporting} title={isPreviewPlaying ? 'Pause on a frame first.' : 'Renders this one frame through the real VapourSynth recipe. The first render on a new source also indexes it.'} onClick={() => void compareFrame()}>{stillShown && !stillShown.error ? 'Rendering frame…' : 'Compare this frame'}</button>{stillShown?.error && <small role="alert">{stillShown.error}</small>}</>}</div>
        </div>
        <div className="player process-player">
          <div className="crop-preview" title="Drag inside the crop box to move it; drag an edge or corner to resize it." style={{ aspectRatio: `${oriented.width}/${oriented.height}` }}>
            <video ref={previewVideo} key={clip.id} style={videoStyle} src={source.fileUrl} poster={source.thumbnailUrl} muted preload="auto" playsInline onPlay={() => setIsPreviewPlaying(true)} onPause={() => setIsPreviewPlaying(false)} onLoadedMetadata={(event) => { event.currentTarget.playbackRate = previewSpeed; }} onCanPlay={(event) => { const key = `${clip.id}:${clip.start}`; if (initialSeekKey.current !== key) { initialSeekKey.current = key; event.currentTarget.pause(); event.currentTarget.currentTime = clip.start; event.currentTarget.playbackRate = previewSpeed; setPreviewPosition(clip.start); setIsPreviewPlaying(false); } }} onTimeUpdate={(event) => { if (scrubbing.current) return; if (event.currentTarget.currentTime >= clip.end) { event.currentTarget.currentTime = clip.start; setPreviewPosition(clip.start); if (!event.currentTarget.paused) void event.currentTarget.play(); } else setPreviewPosition(event.currentTarget.currentTime); }} />
            <CropMask recipe={recipe} source={source} onChange={props.onRecipe} label={`${cropWidth}×${cropHeight} → ${dimensions.width}×${dimensions.height}`} />
            {stillShown?.url && <img className="still-compare" src={stillShown.url} alt="Processed frame" style={{ left: `${recipe.cropLeft * 100}%`, top: `${recipe.cropTop * 100}%`, width: `${(1 - recipe.cropLeft - recipe.cropRight) * 100}%`, height: `${(1 - recipe.cropTop - recipe.cropBottom) * 100}%`, clipPath: `inset(0 0 0 ${split}%)` }} />}
          </div>
          <span className="guidance">{isPreviewPlaying ? 'Playing, loops the marked range' : `Drag to move, corners and edges resize${locked ? ', ratio locked' : ''}`}</span>
        </div>
        <div className="timeline glass">
          <div className="preview-timeline"><input aria-label="Clip playhead" title="Scrub within the marked clip." type="range" min={clip.start} max={clip.end} step={previewFrame} value={previewPosition} style={fill(previewPosition - clip.start, Math.max(previewFrame, clip.end - clip.start))} onPointerDown={() => { scrubbing.current = true; }} onPointerUp={() => { scrubbing.current = false; }} onChange={(event) => seekPreview(Number(event.target.value))} /></div>
          <div className="transport">
            <div className="group">
              <button className="tbtn frame-step" aria-label="Move one frame backward" title="Move one frame backward." onClick={() => seekPreview(previewPosition - previewFrame)}><Icon name="frameBack" /></button>
              <button aria-keyshortcuts="Space" aria-label={isPreviewPlaying ? 'Pause clip' : 'Play clip'} title={`${isPreviewPlaying ? 'Pause' : 'Play'} clip. Space also works.`} className="tbtn main" onClick={togglePreview}><Icon name={isPreviewPlaying ? 'pause' : 'play'} /></button>
              <button className="tbtn frame-step" aria-label="Move one frame forward" title="Move one frame forward." onClick={() => seekPreview(previewPosition + previewFrame)}><Icon name="frameNext" /></button>
            </div>
            <span className="time-readout mono"><b>{formatTime(previewPosition)}</b> / {formatTime(clip.end)}</span>
            <span className="transport-note">Loops {formatTime(clip.start)} to {formatTime(clip.end)}</span>
            <div className="group speed push" role="group" aria-label="Preview speed">{[1, 2, 3].map((value) => <button className="tbtn" title={`${value}× changes playback only.`} key={value} aria-pressed={previewSpeed === value} onClick={() => { setPreviewSpeed(value); if (previewVideo.current) previewVideo.current.playbackRate = value; }}>{value}×</button>)}</div>
          </div>
        </div>
      </div>
      <aside className={`rail glass process-list ${queueCollapsed ? 'collapsed' : ''}`} data-density={props.density}>
        <div className="rail-head"><h2>Project clips <span className="chip">{totalCount}</span></h2><button className="rail-toggle process-queue-head" title={queueCollapsed ? 'Show project clips' : 'Hide project clips'} aria-expanded={!queueCollapsed} onClick={() => setQueueCollapsed((value) => !value)}><Icon name={queueCollapsed ? 'railOut' : 'railIn'} /><span className="toggle-label">{queueCollapsed ? 'Show' : 'Collapse'}</span></button></div>
        {!queueCollapsed && <div className="rail-body">
          <div className="seg process-filter-tabs" role="tablist" aria-label="Show clips">{(['all', 'ready', 'exported'] as const).map((tab) => <button key={tab} role="tab" aria-selected={processFilter === tab} onClick={() => setProcessFilter(tab)}>{tab === 'all' ? `All ${totalCount}` : tab === 'ready' ? `To export ${totalCount - completedCount}` : `Exported ${completedCount}`}</button>)}</div>
          <div className="clip-list process-clip-list">{visibleClips.map((item) => { const src = props.session.sources.find((s) => s.id === item.sourceId); return <button disabled={props.exporting} key={item.id} className={`process-clip-item ${item.id === clip.id ? 'active sel' : ''} ${item.completed ? 'complete' : ''}`} onClick={() => props.onSelect(item.id)}>{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : src?.thumbnailUrl ? <img src={src.thumbnailUrl} alt="" /> : <span className="clip-thumb-empty" />}<span className="row-main" title={item.name}><span className="row-title"><b>{clipLabel(item.name).title}</b><em className={`chip clip-status ${item.completed ? 'done' : 'acc'}`}>{item.completed ? 'Exported' : item.id === props.tuningClipId ? 'Self-tuning…' : 'To export'}</em></span><small className="mono">{formatTime(item.start)}, {clipLength(item)}{item.selfTuned && !item.completed ? ', auto-tuned' : ''}</small><small className="clip-source">{clipLabel(item.name).source}</small></span></button>; })}
            {!visibleClips.length && <div className="empty-state"><h4>Nothing in this view</h4><p>{processFilter === 'ready' ? 'Every clip is exported.' : 'No clip is exported yet.'}</p></div>}</div>
          {completedCount > 0 && <button className="ghost process-reset-all" title="Move every exported clip back to To export. Exports stay on disk." disabled={props.exporting} onClick={props.onResetAll}>Move all back to To export</button>}
        </div>}
      </aside>
    </div>
    <div className="settings-grid">
      <div className="settings-col">
        <section className="card glass crop-controls" aria-label="Framing">
          <div className="card-head"><h3>Framing</h3><span className="card-head-side"><span className={`chip ${locked ? 'acc' : ''}`}>{locked ? 'Ratio locked' : 'Free crop'}</span><button className="mini-btn" disabled={props.exporting} onClick={() => props.onRecipe({ cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, aspectPreset: 'Free' })}>Reset crop</button></span></div>
          <fieldset className="card-fields" disabled={props.exporting}>
            <Field label="Frame shape"><select title="The selected ratio remains fixed while crop edges or corners are resized." value={recipe.aspectPreset} onChange={(event) => props.onAspect(event.target.value as ClipRecipe['aspectPreset'])}>{aspectPresets.map((value) => <option key={value}>{value}</option>)}</select><small className="field-note">{shapeNote(recipe.aspectPreset)}</small></Field>
            {recipe.aspectPreset === 'Custom' && <div className="number-pair"><NumberInput label="Ratio width" value={recipe.customRatioWidth} onChange={(value) => props.onRecipe({ customRatioWidth: value })} /><NumberInput label="Ratio height" value={recipe.customRatioHeight} onChange={(value) => props.onRecipe({ customRatioHeight: value })} /><button className="mini-btn" onClick={() => props.onAspect('Custom')}>Apply</button></div>}
            <dl className="kv-list"><div><dt>Crop</dt><dd className="mono">{cropWidth} × {cropHeight}</dd></div><div><dt>Output</dt><dd className="mono">{dimensions.width} × {dimensions.height}</dd></div></dl>
            <div className="crop-sliders"><CropField label="Left" value={recipe.cropLeft} onChange={(value) => props.onCrop('cropLeft', value)} /><CropField label="Right" value={recipe.cropRight} onChange={(value) => props.onCrop('cropRight', value)} /><CropField label="Top" value={recipe.cropTop} onChange={(value) => props.onCrop('cropTop', value)} /><CropField label="Bottom" value={recipe.cropBottom} onChange={(value) => props.onCrop('cropBottom', value)} /></div>
            {props.expertMode && <InfoTip>The crop ratio sets the shape; export size sets the exported pixels. VapourSynth prepares 4:4:4, performs crop-aware resize, and keeps 16-bit 4:4:4 through cleanup. A blank custom height is derived without stretching.</InfoTip>}
          </fieldset>
        </section>
        <section className="card glass export-card" aria-label="Export settings">
          <div className="card-head"><h3>Export</h3>{clip.completed && <span className="chip acc">Exported</span>}</div>
          <fieldset className="card-fields" disabled={props.exporting}>
            <Field label="Export format"><select title="MP4 (H.264) = compact, great for web/screens. ProRes 422 HQ = Photoshop-editable master. ProRes 4444 = maximum quality, very large files." value={recipe.outputFormat} onChange={(event) => props.onRecipe({ outputFormat: event.target.value as ClipRecipe['outputFormat'] })}>{outputFormats.map((value) => <option key={value} value={value}>{value === 'MP4' ? 'High-quality MP4, H.264 CRF 12' : value === 'ProRes 422' ? 'Photoshop MOV, ProRes 422 HQ' : 'Photoshop MOV, ProRes 4444'}</option>)}</select><small className="field-note">{formatNote[recipe.outputFormat]}</small></Field>
            <Field label="Export size"><select title="The actual pixel dimensions of the exported file. “Source” = same as the clip. 4K/2K = upscaled (no detail recovered, just larger canvas)." value={recipe.masterSize} onChange={(event) => props.onRecipe({ masterSize: event.target.value as ClipRecipe['masterSize'] })}>{masterSizes.map((value) => <option key={value}>{value}</option>)}</select></Field>
            {recipe.masterSize === 'Custom' && <div className="number-pair"><NumberInput label="Width" value={recipe.masterWidth} onChange={(value) => props.onRecipe({ masterWidth: value })} /><NumberInput label="Height, optional" value={recipe.masterHeight ?? ''} onChange={(value) => props.onRecipe({ masterHeight: value || undefined })} /></div>}
            <div className="switch-list">{switchRow('extractFrames', 'Also save each frame as a PNG', 'Saves individual PNG frames from the processed export.')}
            {recipe.extractFrames && <div className="frame-options"><Field label="Which frames"><select value={recipe.frameExtraction} onChange={(event) => props.onRecipe({ frameExtraction: event.target.value as ClipRecipe['frameExtraction'] })}><option>Every processed frame</option><option>Custom frame rate</option></select></Field>{recipe.frameExtraction === 'Custom frame rate' && <NumberInput label="Frames per second" value={recipe.frameFps} onChange={(value) => props.onRecipe({ frameFps: Math.max(0.01, value) })} />}</div>}
            {switchRow('saveVapourSynthScript', 'Save the processing script (.vpy)', 'The exact VapourSynth script, so the pipeline can be reproduced or edited.')}</div>
          </fieldset>
          <div className="export-location folder"><Icon name="folder" size={20} /><div title={exportFolder}><span>Save to folder</span><b className="mono">{exportFolder}</b></div></div>
          <div className="button-row"><button title="Choose a destination for this export only. The Settings default will not change." className="mini-btn" disabled={props.exporting} onClick={props.onChooseExportFolder}>Choose folder</button>{lastExport && <button className="mini-btn" title="Show the latest export in its folder." onClick={() => void window.cuttingFloor.showInFolder(lastExport).catch(() => undefined)}>Open folder</button>}</div>
          <dl className="kv-list export-summary"><div><dt>File</dt><dd>{recipe.outputFormat === 'MP4' ? 'MP4 video' : `MOV video, ${recipe.outputFormat === 'ProRes 422' ? 'ProRes 422 HQ' : 'ProRes 4444'}`}{recipe.extractFrames ? ', plus PNG frames' : ''}</dd></div><div><dt>Size</dt><dd className="mono">{dimensions.width} × {dimensions.height}</dd></div><div><dt>Already exported</dt><dd className="mono">{completedCount} / {totalCount}</dd></div></dl>
          {clip.processingEngine === 'FFmpeg compatibility' && <div className="compatibility-note"><b>Compatibility export</b>{clip.fallbackReason}</div>}
          {clip.outputWarnings?.map((warning) => <div className="compatibility-note" key={warning}><b>Output note</b>{warning}</div>)}
          {slowWarning && <div className="compatibility-note"><b>Long export expected</b>4K with Fine detail BM3D can be substantially slower. Phase and elapsed time below will continue updating.</div>}
          {(clipProgress || props.exporting) && <div className={`export-progress ${props.exporting ? 'active' : ''}`} aria-busy={props.exporting} aria-live="polite"><div className="progress-copy"><span>Export progress</span><b>{clipProgress?.message ?? 'Preparing export'}</b><small className="mono">{props.exporting ? `Active, ${elapsed} elapsed` : clipProgress?.percent === 100 ? `Completed in ${elapsed}` : 'Stopped'}</small></div><strong className="mono">{Math.round(clipProgress?.percent ?? 0)}%</strong><div className="progress-track" role="progressbar" aria-label="Clip export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clipProgress?.percent ?? 0)}><i style={{ width: `${clipProgress?.percent ?? 0}%` }} /></div></div>}
          {props.missingTools.length > 0 && <p className="clip-guide warn" role="alert">Export needs these tools, and they are missing: {props.missingTools.join(', ')}. Open Settings, About to see what is missing.</p>}
          {!clip.completed && !clip.selfTuned && !clip.preserveImportedRecipe && !props.tuning && !props.retuning && <p className="clip-guide warn" role="alert"><b>No settings applied yet.</b> Self-tune hasn't run on this clip, so export would use the default recipe. Press Re-tune this clip first, or export anyway.</p>}
          <div className="export-row"><div className="export-status"><span className={`status-dot ${props.exporting ? 'working' : ''}`} />{props.status}</div><div className="button-row">{props.exporting && <button className="ghost" onClick={props.onCancel}>Stop safely</button>}{clip.completed && clip.receiptPath && <button className="ghost" disabled={receiptLoading} title="Open the details for this export: settings, video info, and file locations." onClick={() => openReceipt(clip.receiptPath as string)}>{receiptLoading ? 'Loading…' : 'Export details'}</button>}<button className="primary export-primary" disabled={exportDisabled} aria-describedby={exportDescription} title={exportReason} onClick={props.onExport}><Icon name="down" />{exportLabel}</button></div></div>
        </section>
      </div>
      <div className="settings-col">
        <section className="card glass tune-card" aria-label="Self-tune preview">
          <div className="card-head"><h3>Self-tune</h3>{props.tuneResult && <span className="chip acc">{props.tuneResult.converged ? 'Converged' : 'Stopped'}, {props.tuneResult.rounds} round{props.tuneResult.rounds === 1 ? '' : 's'}</span>}</div>
          <div className="tune-strip" role="group" aria-label="Self-tune status">
            <div className="tune-strip-copy"><b>{props.clip?.preserveImportedRecipe || props.clip?.completed ? 'Your saved settings (recipe) are kept. Press Re-tune to let self-tune redo them.' : props.tuning ? 'Self-tuning this clip now…' : (props.tuneResult || savedTuneFields.length > 0) ? "Done, here's what it set" : props.tuningClipId ? `Waiting: self-tune is busy on “${props.session.clips.find((item) => item.id === props.tuningClipId)?.name ?? 'another clip'}”` : 'Runs automatically in the background'}</b><small>Test-renders the clip and picks its cleanup: deinterlace, deband, denoise and sharpen. Runs on every new clip; picking a size adjusts it.</small></div>
          </div>
          {!props.expertMode && props.tuning && !props.retuning && <p className="clip-guide" role="status">Preparing automatic settings. You can export when this finishes.</p>}
          {props.tuning && !props.retuning && <div className="export-progress active" aria-busy="true" aria-live="polite"><div className="progress-copy"><span>Self-tune preview, automatic</span><b>{props.tuneStatus || 'Tuning…'}</b><small>Measuring a short preview each round</small></div></div>}
          {!props.tuning && savedTune && savedTuneFields.length > 0 && (
            <div className="tune-result applied" role="status">
              <b>Self-tune set this recipe</b>{props.tuneResult ? ` (${props.tuneResult.rounds} round${props.tuneResult.rounds === 1 ? '' : 's'})` : null}
              <ul className="why">{savedTuneFields.map((field) => {
                const value = savedTune[field];
                const strengthKey = field === 'denoise' || field === 'sharpen' ? `${field}Strength` as const : undefined;
                const strength = strengthKey ? savedTune[strengthKey] : undefined;
                const format = (setting: typeof value) => typeof setting === 'boolean' ? (setting ? 'On' : 'Off') : setting;
                const edited = recipe[field] !== value || (strengthKey && strength !== undefined && recipe[strengthKey] !== strength);
                return <li key={field}><b>{sentence(field)}{typeof strength === 'number' ? ` ${strength.toFixed(2)}` : ''}</b>, {format(value)}{edited ? <> (current: {format(recipe[field])}{strengthKey && recipe[field] !== 'Off' ? ` ${recipe[strengthKey].toFixed(2)}` : ''})</> : value !== 'Off' && value !== false && fixWhy[field] ? `, ${fixWhy[field]}` : null}</li>;
              })}</ul>
            </div>
          )}
          <div className="button-row"><button className="ghost tune-cta" disabled={Boolean(props.tuningClipId) || props.exporting || props.busy || props.retuning} title={props.tuningClipId && !props.tuning ? 'Waiting for self-tune to finish another clip.' : 'Redo self-tune for this clip: renders short previews, re-measures each round, and replaces its denoise, sharpen, deinterlace, and deband.'} onClick={props.onTune}>{props.tuning ? 'Tuning…' : 'Re-tune this clip'}</button><button className="ghost" disabled={!unfinishedCount || Boolean(props.tuningClipId) || props.exporting || props.busy || props.retuning} title="Runs self-tune on each unfinished clip, one at a time, measured on that clip's own preview. Crop and framing are never copied. This can take a while for many clips." onClick={props.onRetuneUnfinished}>Re-tune {unfinishedCount} unfinished clip{unfinishedCount === 1 ? '' : 's'}</button></div>
        </section>
        <section className="card glass recipe-card" aria-label="Recipe">
          <div className="card-head"><h3>Recipe</h3><label className="inline-switch" title="Shows every manual processing setting and the source analysis. Self-tune still runs."><span>Expert mode</span><button className="switch-btn" aria-label="Expert mode" aria-pressed={props.expertMode} onClick={props.onToggleExpert} /></label></div>
          {!props.expertMode && <p className="note">Check the framing, then choose a format and export. These are already set; change only what looks off.</p>}
          <fieldset className="card-fields" disabled={props.exporting}>
            <details className="recipe-section" open><summary className="recipe-section-head"><h4>Frame rate and motion</h4><span>Usually fine to leave alone.</span></summary><div className="recipe-section-fields two-column">
              <Field label="Fix interlaced video" tuned={tuned('deinterlace')}><select title="How the source was scanned. “Off” for normal progressive footage. Bwdif/QTGMC for interlaced (TV-style) sources that show tearing or ghosting on moving edges." value={recipe.deinterlace} onChange={(event) => props.onRecipe({ deinterlace: event.target.value as ClipRecipe['deinterlace'] })}>{deinterlaceChoices.map((value) => <option key={value} value={value}>{value === 'Bwdif' ? 'Bwdif, same-rate' : value === 'Bwdif 2×' ? 'Bwdif, double-rate' : value === 'QTGMC 30' ? 'QTGMC, 30 (single rate)' : value === 'QTGMC Quality' ? 'QTGMC, 60 (maximum quality)' : value}</option>)}</select></Field>
              <Field label="Frame rate"><select title="Output frame rate. “Keep original” keeps the source rate. 30/60 fps makes motion smoother on high-refresh displays." value={recipe.motion} onChange={(event) => props.onRecipe({ motion: event.target.value as ClipRecipe['motion'] })}>{['Original', '30 fps', '60 fps'].map((value) => <option key={value} value={value}>{value === 'Original' ? 'Keep original' : value}</option>)}</select></Field>
              {props.expertMode && <Field label="Field order"><select title="Which field comes first in interlaced footage. “Auto” guesses from the container. Wrong order causes jitter on moving edges." value={recipe.fieldOrder} onChange={(event) => props.onRecipe({ fieldOrder: event.target.value as ClipRecipe['fieldOrder'] })}>{['Auto', 'Top first', 'Bottom first'].map((value) => <option key={value}>{value}</option>)}</select></Field>}
              {props.expertMode && <Field label="Rotation"><select title="Rotates the output. Only needed if the source is stored sideways (common with phone footage)." value={recipe.rotation} onChange={(event) => props.onRecipe({ rotation: Number(event.target.value) as ClipRecipe['rotation'] })}>{[0, 90, 180, 270].map((value) => <option key={value} value={value}>{value}°</option>)}</select></Field>}
            </div></details>
            <details className="recipe-section" open><summary className="recipe-section-head"><h4>Clean up and sharpen</h4><span>Self-tune already set these.</span></summary><div className="recipe-section-fields two-column">
              {props.expertMode && <Field label="Starting look"><select title="Picking a look replaces self-tune's denoise and sharpen. Natural is gentle, Crisp sharpens more, Soft / noisy cleans up more, and Native VS detail recovery uses Debilinear with no cleanup. Custom means self-tune's or your own settings." value={recipe.look} onChange={(event) => props.onLook(event.target.value as StudioLook)}>{looks.map((value) => <option key={value}>{value}</option>)}</select></Field>}
              {props.expertMode && <Field label="Restoration" tuned={recipe.restoration === 'Debilinear' && /\d+×\d+$/.test(recipe.aspectPreset) ? 'size' : undefined}><select title="Off = Lanczos resize. Debilinear is the Tumblr gif-maker downscale (Tumblr sizes pick it automatically); it also reverses a bilinear upscale. Debicubic does the same for bicubic upscales. Switch to Off if small edges look jagged." value={recipe.restoration} onChange={(event) => manual({ restoration: event.target.value as ClipRecipe['restoration'] })}>{['Off', 'Debilinear', 'Debicubic'].map((value) => <option key={value}>{value}</option>)}</select></Field>}
              <Field label="Remove grain" tuned={tuned('denoise')}><select title="“Off” preserves original grain. “Balanced” is fast BM3D. “Fine detail” is slower but better at preserving texture while removing noise." value={recipe.denoise} onChange={(event) => manual({ denoise: event.target.value as ClipRecipe['denoise'] })}>{['Off', 'Balanced', 'Fine detail'].map((value) => <option key={value} value={value}>{value === 'Balanced' ? 'Quick' : value === 'Fine detail' ? 'Careful (slower)' : value}</option>)}</select></Field>
              <Field label="Grain removal amount" value={recipe.denoiseStrength.toFixed(2)}><input title="Self-tune picks 0.75–1.5 from the measured noise. 0 = off. Above 2 can smear fine detail." type="range" min="0" max="3" step="0.05" value={recipe.denoiseStrength} style={fill(recipe.denoiseStrength, 3)} onChange={(event) => manual({ denoiseStrength: Number(event.target.value) })} /></Field>
              <Field label="Sharpen edges" tuned={tuned('sharpen')}><select title="“Off” = no sharpening. “Natural lines” is a gentle unsharp mask. “Adaptive crisp” is stronger and better on edges but can halos on difficult footage." value={recipe.sharpen} onChange={(event) => manual({ sharpen: event.target.value as ClipRecipe['sharpen'] })}>{['Off', 'Natural', 'Adaptive'].map((value) => <option key={value} value={value}>{value === 'Natural' ? 'Natural lines' : value === 'Adaptive' ? 'Adaptive crisp' : value}</option>)}</select></Field>
              <Field label="Sharpening amount" value={recipe.sharpenStrength.toFixed(2)}><input title="Self-tune picks 0.45 for 540-wide gifs and about 0.3 for 268 and 177, lower with Debilinear, and follows size changes until you move this. 0.7–1.0 is visibly crisp and may halo." type="range" min="0" max="1" step="0.05" value={recipe.sharpenStrength} style={fill(recipe.sharpenStrength, 1)} onChange={(event) => manual({ sharpenStrength: Number(event.target.value) })} /></Field>
            </div></details>
            {(props.expertMode || recipe.deband || recipe.reverse || recipe.fade) && <details className="recipe-section" open><summary className="recipe-section-head"><h4>Extra options</h4><span>Optional. Most people can skip these.</span></summary>
              {props.expertMode && <div className="recipe-section-fields two-column">
                <Field label="Color management"><select title="“Auto” handles HDR-to-SDR and Rec.601-to-709 automatically. “Preserve” keeps the source color space as-is. Only change if the output looks wrong." value={recipe.colorManagement} onChange={(event) => props.onRecipe({ colorManagement: event.target.value as ClipRecipe['colorManagement'] })}>{['Auto', 'SDR Rec.709', 'Convert 601 to 709', 'HDR PQ to SDR', 'HDR HLG to SDR', 'Preserve'].map((value) => <option key={value}>{value}</option>)}</select></Field>
                <Field label="Engine policy"><select title="Strict = only VapourSynth (full quality). Allow FFmpeg = falls back if VapourSynth fails (slightly different output)." value={recipe.fallbackMode} onChange={(event) => props.onRecipe({ fallbackMode: event.target.value as ClipRecipe['fallbackMode'] })}><option>Strict VapourSynth</option><option>Allow FFmpeg fallback</option></select></Field>
              </div>}
              <div className="switch-list">{([['deband', 'Smooth out gradient banding', 'Smooths visible steps in gradients like skies and shadows (adds fine dithering).'], ['reverse', 'Play backwards', 'Plays the clip backwards, video and audio together.'], ['fade', 'Fade in and out', 'Adds a brief fade-in at the start and fade-out at the end.']] as const).filter(([key]) => props.expertMode || recipe[key]).map(([key, label, tip]) => switchRow(key, label, tip))}</div>
            </details>}
          </fieldset>
        </section>
        {props.expertMode && <section className="card glass guidance-card" aria-label="Source guidance">
          <div className="card-head"><h3>Source guidance</h3></div>
          <div className="analysis-guide"><div className="guidance-copy"><b>{sourceVerdict(analysis)}</b>{honestNotes.length > 0 && <ul className="honest-notes" aria-label="What the decoded pixels actually show">{honestNotes.map((note) => <li key={note}>{note}</li>)}</ul>}<div className="guidance-signals"><i className="chip" title="Video codec: how the footage is compressed">{analysis.codec === 'av1' ? 'AV1 (efficient)' : analysis.codec === 'h265' ? 'HEVC / H.265' : analysis.codec === 'h264' ? 'H.264 / AVC' : analysis.codec.toUpperCase()}</i><i className="chip" title="Color sampling and bit depth">{analysis.pixelFormat === 'yuv420p' ? 'Standard 8-bit color' : analysis.pixelFormat === 'yuv444p' ? 'Full 8-bit color (richer)' : `${analysis.pixelFormat}, ${analysis.bitDepth}-bit`}</i>{analysis.scanEvidence && <i className={`chip ${analysis.scanEvidence.classification === 'Progressive' ? '' : 'warn'}`} title="How confident the scan is that the footage is progressive or interlaced">{analysis.scanEvidence.classification === 'Progressive' ? 'Progressive (normal)' : analysis.scanEvidence.classification === 'Interlaced' ? 'Interlaced detected' : 'Cadence needs review'}</i>}{analysis.hdr !== 'Unknown' && <i className="chip" title="Color space">{analysis.hdr === 'SDR' ? 'Standard color' : analysis.hdr}</i>}<i className="chip" title="Frame timing">{analysis.frameTiming?.kind ?? 'Timing not checked'}</i>{Boolean(analysis.bitrate) && <i className="chip mono" title="Container-level bitrate">{Math.round(analysis.bitrate / 1000)} kbps</i>}</div><details open><summary>Tune the recipe</summary><div className="checklist-guide"><p><b>Review this recipe</b> and play the clip (Space). Adjust any setting that doesn't look right:</p><ul>{guidanceItems.map((item) => <li key={`check-${item.title}`}><b>{item.title}</b>: {item.check}</li>)}</ul><small>Settings tagged Auto show what self-tune changed. Every setting has a hover explanation.</small></div></details><details className="evidence-span"><summary>Video stats</summary><div className="guidance-cards">{guidanceItems.map((item) => <article key={`${item.title}-${item.evidence}`}><header><b>{item.title}</b><i className={`chip confidence-${item.confidence.toLowerCase()}`}>{item.confidence}</i></header><p>{item.recommendation}</p></article>)}</div></details><small>Self-tune sets deinterlace, deband, denoise, and sharpen for every new clip in the background. Imported and exported clips keep their saved recipe unless you press Re-tune.</small></div>
          {recipes.length > 1 && <div className="recipe-alternatives"><Field label="Recipe alternatives"><select value={Math.min(recipeIndex, recipes.length - 1)} onChange={(event) => setRecipeIndex(Number(event.target.value))}>{recipes.map((alt, index) => <option key={alt.name} value={index}>{alt.name}, {alt.confidence}</option>)}</select></Field><p className="recipe-alternatives-why">{recipes[Math.min(recipeIndex, recipes.length - 1)]?.why ?? ''}</p><button className="mini-btn" onClick={() => { const alt = recipes[Math.min(recipeIndex, recipes.length - 1)]; if (alt) props.onRecipe(alt.patch); }}>Apply selected</button></div>}</div>
          <details className="recipe-guidance"><summary>Why these settings, and how each recipe choice works</summary><div className="tip-grid"><InfoTip><b>Look and detail</b> Like most gif makers, self-tune adds a light denoise and a light sharpen to every clip: more denoise for grainy sources, less sharpening for 268 and 177 gifs. Want grain kept? Turn denoise Off. Watch faces for plastic skin or bright halos and lower the strength if you see them.</InfoTip><InfoTip><b>Filter strength</b> App-specific BM3D/CAS values, not KNLM, FineSharp, or Photoshop numbers. Self-tune picks denoise 0.75–1.5 from the measured noise and sharpen 0.2–0.45 from your gif size. Higher denoise can smear detail; higher sharpen can halo.</InfoTip><InfoTip><b>Cadence and motion</b> Off preserves progressive footage. Self-tune picks QTGMC 30 when it finds combing (the usual choice for TV/TS stage files). QTGMC 60 doubles the frames for smoother fast motion; Bwdif is the light option for slower PCs. Wrong field order can jitter. Inverse telecine is only for confirmed telecined film, not every 30 fps source. MVTools smoothing creates intermediate frames; check cuts, occlusions, and fast motion for artifacts.</InfoTip><InfoTip><b>Restoration and review</b> Picking a Tumblr size switches this to Debilinear, the downscale gif makers use: it shrinks the whole frame, then crops. Switch to Off (Lanczos) if fine edges look jagged. Enlarging the master cannot recover lost detail. Playback here is the original framing reference, not a promise of the processed look. Reuse recipes only across comparable sources, then check each crop.</InfoTip></div></details>
          <div className="pipeline-card"><span>VapourSynth pipeline</span><code>BestSource → cadence → trim → crop → restore → BM3D → CAS → MVTools → output</code></div>
          <details className="recipe-guidance"><summary>Engine and output details</summary><div className="tip-grid"><InfoTip><b>Engine and color</b> Strict mode stops on VapourSynth failure; Compatibility creates a clearly labeled substitute. Auto maps HDR PQ/HLG and SD Rec.601 to SDR Rec.709, with a conservative Rec.709 fallback for untagged video.</InfoTip><InfoTip><b>Outputs</b> ProRes 422 HQ is the practical Photoshop master, 4444 keeps maximum chroma at much larger size, and MP4 is compact 4:2:0. PNGs come from the processed export; saved .vpy files record the actual recipe.</InfoTip></div></details>
        </section>}
      </div>
    </div>
    {receipt && <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
  </section>;
}

const fill = (value: number, max: number) => ({ '--fill': `${(value / max) * 100}%` }) as React.CSSProperties;

function Settings({ session, preferences, appearance, onAppearance, runtime, saveState, onSession, onWorkspace, onPreferences, onError, onNotice, onShowWelcome, onHelp, onWatch, busy }: { session: StudioSession; preferences: StudioPreferences; appearance: Appearance; onAppearance(patch: Partial<Appearance>): void; runtime: RuntimeStatus; saveState: SaveState; onSession(session: StudioSession): void; onWorkspace(workspace: Awaited<ReturnType<typeof window.cuttingFloor.loadWorkspace>>): void; onPreferences(preferences: StudioPreferences): Promise<void>; onError(error: unknown): void; onNotice(message: string): void; onShowWelcome(): void; onHelp(): void; onWatch(): void; busy: boolean }) {
  const choose = async (kind: 'libraryPath' | 'downloadPath' | 'exportPath') => {
    try {
      const folder = await window.cuttingFloor.chooseLocation(kind, preferences[kind]);
      if (!folder) return;
      if (kind === 'libraryPath') {
        const workspace = await window.cuttingFloor.changeLibrary(session, folder);
        if (workspace) onWorkspace(workspace);
      } else await onPreferences({ ...preferences, [kind]: folder });
    } catch (error) { onError(error); }
  };
  const copyDiagnostics = async () => {
    try { await navigator.clipboard.writeText(runtime.error ?? JSON.stringify(runtime, null, 2)); onNotice('Pipeline diagnostics copied to the clipboard.'); }
    catch (error) { onError(error); }
  };
  const tools: Array<[string, boolean, string | undefined]> = [
    ['FFmpeg', runtime.ffmpeg, runtime.versions?.ffmpeg],
    ['FFprobe', runtime.ffprobe, runtime.versions?.ffprobe],
    ['VSPipe', runtime.vspipe, runtime.versions?.vapourSynth],
    ['yt-dlp', runtime.ytDlp, runtime.versions?.ytDlp],
    ['VapourSynth plugins', runtime.vapourSynthPlugins, runtime.versions?.vapourSynth ? `core ${runtime.versions.vapourSynth}` : undefined],
  ];
  const [legal, setLegal] = useState<'privacy' | 'terms' | 'licenses' | undefined>();
  useEffect(() => {
    if (!legal) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setLegal(undefined); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [legal]);
  const [toolUpdates, setToolUpdates] = useState<ToolVersionInfo[] | null>(null);
  const [toolChecking, setToolChecking] = useState(false);
  const [toolUpdating, setToolUpdating] = useState<string | null>(null);
  const checkTools = async () => {
    setToolChecking(true);
    try { setToolUpdates(await window.cuttingFloor.checkToolUpdates()); }
    catch (error) { onError(error); }
    finally { setToolChecking(false); }
  };
  const updateTool = async (name: string) => {
    setToolUpdating(name);
    try {
      const result = await window.cuttingFloor.updateTool(name);
      if (!result.ok) throw new Error(result.message);
      onNotice(result.message);
      await checkTools();
    } catch (error) { onError(error); }
    finally { setToolUpdating(null); }
  };
  const legalCopy = {
    privacy: ['Privacy', 'Video, project files, and browser cookies read for a download stay on this machine. Vapormint does not upload your footage.'],
    terms: ['Terms', 'Vapormint is free software. You can use, share and change it under the GNU General Public License, version 2 or later. If you share a changed version, you must share its source code under the same license. It comes with no warranty.'],
    licenses: ['Licenses', 'Vapormint is under the GNU General Public License, version 2 or later. It comes with separate tools under their own licenses: FFmpeg and yt-dlp (GPL 3 or later), MVTools, MVUtensils and ZNEDI3 (GPL 2), VapourSynth and some of its plugins (LGPL), Electron and React (MIT), and other plugins, packages and fonts. The full list, license texts and source code links are in the licenses folder inside the app, and in the licenses folder at github.com/codingwnicole/vapormint.'],
  } as const;
  const allReady = tools.every(([, ok]) => ok);
  const location = (kind: 'libraryPath' | 'downloadPath' | 'exportPath', label: string, note: string) => <div className="folder-block"><div className="folder"><Icon name="folder" size={20} /><div title={preferences[kind]}><span>{label}</span><b className="mono">{preferences[kind]}</b><small>{note}</small></div></div><button className="mini-btn" onClick={() => choose(kind)}>Choose folder</button></div>;
  const densityRow = (key: 'findDensity' | 'processDensity', label: string) => <div className="setting-row"><span><span className="t">{label}</span><span className="d">Row height in the clip list.</span></span><div className="seg" role="group" aria-label={label}>{densities.map((value) => <button key={value} aria-pressed={appearance[key] === value} onClick={() => onAppearance({ [key]: value })}>{sentence(value)}</button>)}</div></div>;
  return <section className="page settings-page">
    <div className="screen-head"><div><h1>Settings</h1><p className="sub">Changes apply right away and save themselves.</p></div><div className="pill"><span>Palette <b className="acc">{palettes.find(([key]) => key === appearance.palette)?.[1]}</b></span><span>{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save error' : 'All changes saved'}</span></div></div>
    <div className="settings-grid">
      <div className="settings-col">
        <section className="card glass" aria-labelledby="appearance-title">
          <div className="card-head"><h3 id="appearance-title">Appearance</h3><span className="card-note">Every project</span></div>
          <div className="setting-row"><span><span className="t">Accent palette</span><span className="d">Recolors the accent, the glass tint and the background tint.</span></span><div className="swatches" role="group" aria-label="Accent palette">{palettes.map(([key, label]) => <button key={key} className="swatch" data-swatch={key} aria-pressed={appearance.palette === key} aria-label={label} title={label} onClick={() => onAppearance({ palette: key })} />)}</div></div>
          <div className="setting-row"><span><span className="t">Theme</span><span className="d">The overall interface theme.</span></span><div className="seg theme-toggle" role="group" aria-label="Theme"><button aria-pressed={preferences.theme !== 'light'} onClick={() => void onPreferences({ ...preferences, theme: 'dark' })}>Dark</button><button aria-pressed={preferences.theme === 'light'} onClick={() => void onPreferences({ ...preferences, theme: 'light' })}>Light</button></div></div>
          <label className="setting-row"><span><span className="t">Reduce transparency</span><span className="d">Solid panels instead of glass, everywhere. Lighter on slower PCs.</span></span><input type="checkbox" className="switch" aria-label="Reduce transparency" checked={appearance.reduceTransparency} onChange={(event) => onAppearance({ reduceTransparency: event.target.checked })} /></label>
          {densityRow('findDensity', 'Clip list in Find moments')}
          {densityRow('processDensity', 'Clip list in Process clips')}
        </section>
        <section className="card glass folders-card" aria-labelledby="folders-title">
          <div className="card-head"><h3 id="folders-title">Folders</h3></div>
          <h4>Watched folders for {session.name}</h4>
          <p className="note">New videos dropped in these folders are added to this project.</p>
          {session.watchFolders.length ? <ul className="watch-folder-list">{session.watchFolders.map((folder) => <li key={folder} className="folder"><Icon name="folder" size={20} /><div title={folder}><span>Watching</span><b className="mono">{folder}</b></div><i className="live-dot" aria-hidden="true" /><button className="mini-btn" onClick={() => onSession({ ...session, watchFolders: session.watchFolders.filter((item) => item !== folder) })}>Remove</button></li>)}</ul> : <p className="settings-empty">No folders watched yet.</p>}
          <div className="button-row"><button className="mini-btn watch-add" disabled={busy} title={busy ? 'Wait for the current task to finish.' : undefined} onClick={onWatch}>Watch a folder</button></div>
          <h4>Default folders for every project</h4>
          {location('libraryPath', 'Project library', 'Project data, timelines and metadata.')}
          {location('downloadPath', 'Source masters', 'Downloaded videos. Originals are only read.')}
          {location('exportPath', 'Finished clips and frames', 'Exported clips and PNG frames.')}
        </section>
      </div>
      <div className="settings-col">
        <section className="card glass" aria-labelledby="general-title">
          <div className="card-head"><h3 id="general-title">General</h3></div>
          <label className="setting-row stacked"><span className="t">Project name</span><input className="text-input" aria-label="Project name" value={session.name} maxLength={100} onChange={(event) => onSession({ ...session, name: event.target.value })} /></label>
          <label className="setting-row"><span><span className="t">Expert mode</span><span className="d">Manual processing settings and source analysis on Process clips. Self-tune always runs.</span></span><input type="checkbox" className="switch" aria-label="Expert mode" checked={preferences.expertMode} onChange={(event) => void onPreferences({ ...preferences, expertMode: event.target.checked })} /></label>
          <label className="setting-row"><span><span className="t">Write receipts</span><span className="d">Save a .receipt.json next to each export with its exact settings.</span></span><input type="checkbox" className="switch" aria-label="Write receipts" checked={Boolean(preferences.writeReceipts)} onChange={(event) => void onPreferences({ ...preferences, writeReceipts: event.target.checked })} /></label>
          <div className="setting-row"><span><span className="t">Autosave</span><span className="d">Marks, crops and recipes save as you work.</span></span><span className="chip acc">{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save error' : 'On'}</span></div>
          <h4 id="shortcuts-title">Keyboard shortcuts in Find moments</h4>
          <ShortcutList />
        </section>
        <section className="card glass about-card" aria-labelledby="about-title">
          <div className="card-head"><h3 id="about-title">About</h3></div>
          <p className="note">Projects and exports stay on this computer.</p>
          <dl className="kv-list"><div><dt>Version</dt><dd className="mono">{appVersion}</dd></div><div><dt>Engine</dt><dd>VapourSynth and FFmpeg</dd></div></dl>
          <h4>Pipeline</h4>
          <ul className="tool-list">{tools.map(([name, ok, version]) => { const updatable = name === 'yt-dlp' && toolUpdates?.find((t) => t.name === 'yt-dlp')?.updateAvailable; return <li key={name}><i className={`live-dot ${ok ? '' : 'missing'}`} aria-hidden="true" /><span>{name}</span>{version && ok ? <em className="tool-version mono" title={version}>{version}</em> : null}<b className={ok ? 'ok' : 'missing'}>{ok ? 'Ready' : 'Missing'}</b>{updatable && <button className="mini-btn tool-update-btn" disabled={!!toolUpdating} onClick={() => void updateTool('yt-dlp')}>{toolUpdating === 'yt-dlp' ? 'Updating…' : 'Update'}</button>}</li>; })}</ul>
          {!allReady && <p className="clip-guide warn">Some tools are missing, so export won't work until they are installed.</p>}
          {toolUpdates && !toolUpdates.some((t) => t.updateAvailable || t.checkFailed) && <small className="note">Checked tools are up to date.</small>}
          {toolUpdates?.filter((t) => t.checkFailed).map((t) => <small key={t.name} className="note" role="alert">{t.name}: {t.note}</small>)}
          {navigator.userAgent.includes('Macintosh') && <p className="note">yt-dlp can update separately. FFmpeg, FFprobe and VapourSynth update with Vapormint.</p>}
          {runtime.error && <div className="runtime-error" role="alert"><b>Pipeline check details</b><p>{runtime.error}</p><button className="mini-btn" onClick={() => void copyDiagnostics()}>Copy diagnostics</button></div>}
          <div className="button-row"><button className="mini-btn" onClick={() => void window.cuttingFloor.checkForUpdates().then((info) => { if (info.status === 'current') onNotice(info.message); }).catch(onError)}>Check for updates</button><button className="mini-btn" disabled={toolChecking} onClick={() => void checkTools()}>{toolChecking ? 'Checking…' : 'Check for tool updates'}</button></div>
          <div className="button-row"><button className="mini-btn" onClick={onHelp}>Help</button><button className="mini-btn show-welcome" onClick={onShowWelcome}>Show welcome guide</button></div>
          <div className="legal-links"><button onClick={() => setLegal('privacy')}>Privacy</button><button onClick={() => setLegal('terms')}>Terms</button><button onClick={() => setLegal('licenses')}>Licenses</button></div>
        </section>
      </div>
    </div>
    {legal && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLegal(undefined); }}><section className="dialog project-dialog" role="dialog" aria-modal="true" aria-labelledby="legal-title"><h2 id="legal-title">{legalCopy[legal][0]}</h2><p>{legalCopy[legal][1]}</p><div className="dialog-actions"><button className="primary" autoFocus onClick={() => setLegal(undefined)}>Close</button></div></section></div>}
  </section>;
}

function CropField({ label, value, onChange }: { label: string; value: number; onChange(value: number): void }) {
  return <label className="slider-row"><span>{label}</span><b className="mono">{Math.round(value * 100)}%</b><input type="range" min="0" max="0.8" step="0.001" value={value} style={fill(value, 0.8)} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function CropMask({ recipe, source, onChange, label }: { recipe: ClipRecipe; source: StudioSource; onChange(recipe: ClipRecipe): void; label: string }) {
  const drag = useRef<{ x: number; y: number; recipe: ClipRecipe } | undefined>(undefined);
  const oriented = orientedSourceDimensions(source.sourceAnalysis.width, source.sourceAnalysis.height, recipe.rotation);
  const move = (event: React.PointerEvent<HTMLButtonElement>, edges: Array<'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom'>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bounds = event.currentTarget.closest('.crop-preview')!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    let next = recipe;
    for (const edge of edges) next = setCropEdge(next, edge, edge === 'cropLeft' ? x : edge === 'cropRight' ? 1 - x : edge === 'cropTop' ? y : 1 - y, oriented.width, oriented.height);
    onChange(next);
  };
  const handles: Array<[string, Array<'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom'>]> = [
    ['nw', ['cropLeft', 'cropTop']], ['n', ['cropTop']], ['ne', ['cropRight', 'cropTop']],
    ['e', ['cropRight']], ['se', ['cropRight', 'cropBottom']], ['s', ['cropBottom']],
    ['sw', ['cropLeft', 'cropBottom']], ['w', ['cropLeft']],
  ];
  return <div className="crop-mask" style={{ left: `${recipe.cropLeft * 100}%`, right: `${recipe.cropRight * 100}%`, top: `${recipe.cropTop * 100}%`, bottom: `${recipe.cropBottom * 100}%` }}>
    <span className="crop-label mono" aria-hidden="true">{label}</span>
    <button title="Drag inside the crop box to move it." className="crop-drag" aria-label="Move crop" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, recipe }; }} onPointerMove={(event) => { if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return; const bounds = event.currentTarget.closest('.crop-preview')!.getBoundingClientRect(); onChange(moveCrop(drag.current.recipe, (event.clientX - drag.current.x) / bounds.width, (event.clientY - drag.current.y) / bounds.height)); }} />
    {handles.map(([position, edges]) => <button title="Drag to resize; the selected composition ratio stays locked." key={position} aria-label={`Resize crop ${position}`} className={`crop-handle ${position}`} onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={(event) => move(event, edges)} />)}
  </div>;
}

function NumberInput({ label, value, onChange }: { label: string; value: number | ''; onChange(value: number): void }) {
  return <label className="number-input"><span>{label}</span><input type="number" min="1" value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function Field({ label, tuned, value, children }: React.PropsWithChildren<{ label: string; tuned?: boolean | 'size'; value?: string }>) {
  return <label className="field"><span className="flabel">{label}{tuned === 'size' ? <em className="tuned-mark" title="Your Tumblr size switched this to Debilinear, the downscale gif makers use. Change it and this tag goes away.">Auto, size</em> : tuned && <TunedMark />}{value !== undefined && <b className="mono field-value">{value}</b>}</span>{children}</label>;
}

function TunedMark() {
  return <em className="tuned-mark" title="Self-tune set this. The reason is in the self-tune result above. Change it and this tag goes away.">Auto</em>;
}

function InfoTip({ children }: React.PropsWithChildren) {
  return <p className="info-tip">{children}</p>;
}

function EmptyPage({ title, body, action, onAction }: { title: string; body: string; action: string; onAction?(): void }) {
  return <section className="page empty-page"><div className="empty-card glass"><h1>{title}</h1><p>{body}</p>{onAction && <button className="primary" onClick={onAction}>{action}</button>}<Steps /></div></section>;
}
