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
  { eyebrow: 'WELCOME', title: 'The moments worth keeping.', symbol: '◇', body: 'Vapormint is a local video processor. Import a file, a folder, or a link. Your originals are never touched — every edit lives in the project.', note: 'All processing runs locally with the bundled VapourSynth toolchain.' },
  { eyebrow: 'STEP 1 · FIND', title: 'Find a moment.', symbol: '⌕', body: 'Play the video and find a moment you want to keep. Mark its start and end, then choose Add clip. Choose Open in Process clips when you’re ready to check it.', note: 'Space to play · I to mark start · O to mark end · Enter to add' },
  { eyebrow: 'STEP 2 · PROCESS', title: 'Check the framing.', symbol: '▱', body: 'Play the clip to check the cut. You can change the frame shape or drag the crop box to adjust what stays in view. Vapormint prepares processing settings while you work.', note: 'Turn on Expert mode for manual processing controls.' },
  { eyebrow: 'STEP 3 · EXPORT', title: 'Export your clip.', symbol: '↗', body: 'Choose an export format and folder, then select Export clip. If you stop an export, Vapormint keeps finished files and removes incomplete output.', note: 'In Find moments, use Export all clips to export every clip in the list.' },
] as const;

const workflow = ['Add a video', 'Mark moments (I / O)', 'Process and export'] as const;
const shortcuts: Array<[string, string]> = [['Space', 'Play or pause'], ['← →', 'One frame back or forward'], ['Shift + ← →', 'One second back or forward'], ['I', 'Mark clip start'], ['O', 'Mark clip end'], ['Enter', 'Add the marked clip'], ['Ctrl + ← →', 'Previous or next video'], ['Ctrl + ↑ ↓', 'Previous or next clip']];
function Steps() { return <ol className="workflow-steps">{workflow.map((step, index) => <li key={step}><b>{index + 1}</b>{step}</li>)}</ol>; }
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

  const modalKey = showWelcome ? 'welcome' : showHelp ? 'help' : downloadSetup ? 'download' : projectDialog ? 'project' : undefined;

  useEffect(() => {
    if (!modalKey) return;
    modalReturnFocus.current = document.activeElement as HTMLElement;
    window.setTimeout(() => modal.current?.querySelector<HTMLElement>('[autofocus], input, button, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (showWelcome) closeWelcome();
        else if (showHelp) setShowHelp(false);
        else if (downloadSetup) setDownloadSetup(undefined);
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

  return <div className={`app-shell theme-${preferences.theme ?? 'dark'}${preferences.palette && preferences.palette !== 'default' ? ` palette-${preferences.palette}` : ''}`}>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="titlebar" aria-hidden={modalOpen} inert={modalOpen ? true : undefined}>
      <div className="wordmark"><span>VAPORMINT</span></div>
      <nav className="nav-links" aria-label="Main navigation">{nav.map(([name, label]) => <button key={name} disabled={busy || retuning} className={view === name ? 'active' : ''} aria-current={view === name ? 'page' : undefined} onClick={() => setView(name)}>{label}</button>)}</nav>
      <div className="project-name"><i>{session.name}</i></div>
      <button className="menu-button help-button" onClick={() => setShowHelp(true)}>Help</button>
      <div className="title-theme" role="group" aria-label="Theme"><button aria-pressed={preferences.theme !== 'light'} className={preferences.theme !== 'light' ? 'active' : ''} onClick={() => void savePreferences({ ...preferences, theme: 'dark' })}>Dark</button><button aria-pressed={preferences.theme === 'light'} className={preferences.theme === 'light' ? 'active' : ''} onClick={() => void savePreferences({ ...preferences, theme: 'light' })}>Light</button></div>
      <button className="menu-button" disabled={retuning} title="Start a new, empty project. The current one stays saved." onClick={() => setProjectDialog({ mode: 'create', name: 'Untitled Vapormint' })}>Start a new project</button>
    </header>

    {updateInfo && !updateDismissed && updateInfo.status !== 'current' && <div className={`update-banner${updateInfo.status === 'error' ? ' update-banner-error' : ''}`} role="status" aria-live="polite"><span className="update-banner-mark" aria-hidden="true">{updateInfo.status === 'error' ? '!' : '✦'}</span><div className="update-banner-copy"><b>{updateInfo.status === 'error' ? 'Update problem' : updateInfo.status === 'available' ? `Version ${updateInfo.version} is available` : updateInfo.status === 'downloading' ? `Updating to ${updateInfo.version}` : `Version ${updateInfo.version} is ready`}</b><small>{updateInfo.status === 'available' ? 'A new release of Vapormint is out.' : updateInfo.message}</small>{updateInfo.status === 'downloading' && <div className="update-banner-progress"><span style={{ width: `${Math.max(0, Math.min(100, updateInfo.percent))}%` }} /></div>}</div>{updateInfo.status === 'error' ? <button className="update-banner-retry" onClick={() => { setUpdateDismissed(false); setUpdateInfo(undefined); void window.cuttingFloor.checkForUpdates(); }}>Retry</button> : updateInfo.status === 'available' ? <button className="update-banner-cta" onClick={() => void window.cuttingFloor.applyUpdate()}>Install update</button> : updateInfo.status === 'downloaded' ? <button className="update-banner-cta" onClick={() => void window.cuttingFloor.restartUpdate()}>Restart to update</button> : null}<button className="update-banner-dismiss" aria-label="Dismiss update notice" title="Dismiss until the next launch" onClick={() => setUpdateDismissed(true)}>×</button></div>}


    <main id="main-content" aria-hidden={modalOpen} inert={modalOpen ? true : undefined}>
      <ScreenBoundary resetKey={view} onHome={() => setView('home')}>
      {view === 'home' &&<Home session={session} projects={projects} busy={busy} onOpenProject={openProject} onRenameProject={(id) => { const project = projects.find((item) => item.id === id); setProjectDialog({ mode: 'rename', id, name: project?.name ?? 'Untitled Vapormint' }); }} onDeleteProject={deleteProject} onImport={() => importVideos('files')} onSeason={() => importVideos('season')} onWatch={() => importVideos('watch')} onDownload={prepareDownload} onOpenSource={(id) => { setSession({ ...session, activeSourceId: id }); setView('find'); }} />}
      {view === 'find' && <FindMoments
        session={session} activeSource={activeSource} video={video} playhead={playhead} markIn={markIn} markOut={markOut}
        speed={speed} muted={muted} queueCollapsed={queueCollapsed} queueFilter={queueFilter} status={status} onImport={() => importVideos('files')} onSeek={seek} scrubbing={scrubbing}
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
        missingTools={missingTools}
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
      {view === 'settings' && <Settings session={session} preferences={preferences} runtime={runtime} saveState={saveState} onSession={setSession} onWorkspace={applyWorkspace} onPreferences={savePreferences} onError={reportError} onNotice={(message) => { setUndo(undefined); setNotice({ kind: 'info', message }); }} onShowWelcome={() => { setWelcomeStep(0); setShowWelcome(true); }} onWatch={() => importVideos('watch')} busy={busy} />}
      </ScreenBoundary>
    </main>
    {downloadSetup && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDownloadSetup(undefined); }}>
      <form ref={(node) => { modal.current = node; }} className="download-dialog" role="dialog" aria-modal="true" aria-labelledby="download-dialog-title" onSubmit={(event) => { event.preventDefault(); void downloadVideo(); }}>
        <span className="eyebrow">PUBLIC VIDEO LINK</span><h2 id="download-dialog-title">New download project</h2><p>The app will show live download and processing progress after you start.</p>
        <label className="field"><span>PROJECT NAME</span><input autoFocus maxLength={100} value={downloadSetup.name} onChange={(event) => setDownloadSetup({ ...downloadSetup, name: event.target.value })} /></label>
        <label className="field"><span>YOUTUBE ACCESS</span><select value={downloadSetup.browser} onChange={(event) => setDownloadSetup({ ...downloadSetup, browser: event.target.value as DownloadBrowser })}><option value="none">Public link only</option><option value="edge">Use Microsoft Edge sign-in</option><option value="chrome">Use Google Chrome sign-in</option><option value="firefox">Use Firefox sign-in</option><option value="brave">Use Brave sign-in</option></select><small>Only choose a browser if YouTube requests sign-in. yt-dlp reads its local cookies for this download; they are not stored by Vapormint.</small></label>
        <label className="field"><span>DOWNLOADED SOURCE MASTER</span><div className="location-row"><input readOnly title={downloadSetup.downloadPath} value={downloadSetup.downloadPath} /><button type="button" className="ghost" onClick={() => void chooseDownloadFolder('downloadPath')}>Choose</button></div></label>
        <label className="field"><span>FINISHED CLIPS + PNG FRAMES</span><div className="location-row"><input readOnly title={downloadSetup.exportPath} value={downloadSetup.exportPath} /><button type="button" className="ghost" onClick={() => void chooseDownloadFolder('exportPath')}>Choose</button></div></label>
        <div className="dialog-actions"><button type="button" className="ghost" onClick={() => setDownloadSetup(undefined)}>Cancel</button><button className="primary" disabled={!downloadSetup.name.trim()}>Start download</button></div>
      </form>
    </div>}
    {projectDialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setProjectDialog(undefined); }}>
      <form ref={(node) => { modal.current = node; }} className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title" onSubmit={(event) => { event.preventDefault(); void submitProjectDialog(); }}>
        <span className="eyebrow">PROJECT LIBRARY</span><h2 id="project-dialog-title">{projectDialog.mode === 'create' ? 'Create a new project' : 'Rename project'}</h2>
        <label className="field"><span>PROJECT NAME</span><input autoFocus maxLength={100} value={projectDialog.name} onChange={(event) => setProjectDialog({ ...projectDialog, name: event.target.value })} /></label>
        <div className="dialog-actions"><button type="button" className="ghost" onClick={() => setProjectDialog(undefined)}>Cancel</button><button className="primary" disabled={!projectDialog.name.trim()}>{projectDialog.mode === 'create' ? 'Create project' : 'Save name'}</button></div>
      </form>
    </div>}
    {showHelp && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHelp(false); }}>
      <section ref={(node) => { modal.current = node; }} className="project-dialog help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <span className="eyebrow">GETTING STARTED</span><h2 id="help-title">How Vapormint works</h2>
        <p>Turn long videos into gif-ready clips and PNG frames, in three steps.</p>
        <Steps />
        <h3>Keyboard shortcuts in Find moments</h3>
        <dl className="shortcut-list">{shortcuts.map(([keys, action]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{action}</dd></div>)}</dl>
        <div className="dialog-actions"><button className="ghost" onClick={() => { setShowHelp(false); setWelcomeStep(0); setShowWelcome(true); }}>Show welcome guide</button><button className="primary" autoFocus onClick={() => setShowHelp(false)}>Close</button></div>
      </section>
    </div>}
    {changelog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setChangelog(undefined); }}>
      <form ref={(node) => { modal.current = node; }} className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="changelog-dialog-title" onSubmit={(event) => { event.preventDefault(); }}>
        <span className="eyebrow">WHAT'S NEW</span><h2 id="changelog-dialog-title">Vapormint {changelog.version}</h2>
        <div className="changelog-body" dangerouslySetInnerHTML={{ __html: changelog.notes.replace(/\n/g, '<br />') }} />
        <div className="dialog-actions"><button className="primary" onClick={async () => { await savePreferences({ ...preferences, lastUpdatedVersion: changelog.version }); setChangelog(undefined); }}>Got it</button></div>
      </form>
    </div>}
    {taskStartedAt && <aside className="global-task" aria-busy="true" aria-live="polite">
      <span className="global-task-spinner" aria-hidden="true" />
      <div><span>{taskKind === 'download' ? 'DOWNLOADING VIDEO' : 'PREPARING SOURCE'}</span><b>{taskProgress?.message ?? 'Preparing safely'}</b><small>{Math.round(taskProgress?.percent ?? 0)}% · {Math.floor(taskElapsed / 60)}:{String(taskElapsed % 60).padStart(2, '0')} elapsed</small></div>
      <strong>{Math.round(taskProgress?.percent ?? 0)}%</strong>
      <button className="ghost" onClick={() => window.cuttingFloor.cancelTask()}>Stop safely</button>
      <div className="progress-track" role="progressbar" aria-label={taskKind === 'download' ? 'Video download progress' : 'Source preparation progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(taskProgress?.percent ?? 0)}><i style={{ width: `${taskProgress?.percent ?? 0}%` }} /></div>
    </aside>}
    {showWelcome && <div className="modal-backdrop welcome-backdrop">
      <section ref={(node) => { modal.current = node; }} className="welcome-dialog" role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-body">
        <div className="welcome-brand"><span>VAPORMINT</span><span className="welcome-step">{welcomeStep + 1} / {welcomeSteps.length}</span><button autoFocus aria-label="Close welcome guide" title="Close guide" onClick={closeWelcome}>×</button></div>
        <div className="welcome-copy"><span className="welcome-symbol" aria-hidden="true">{welcomeSteps[welcomeStep].symbol}</span><div><span className="eyebrow">{welcomeSteps[welcomeStep].eyebrow}</span><h2 id="welcome-title">{welcomeSteps[welcomeStep].title}</h2><p id="welcome-body">{welcomeSteps[welcomeStep].body}</p><small>{welcomeSteps[welcomeStep].note}</small></div></div>
        <div className="welcome-footer"><div className="welcome-progress" aria-label={`Step ${welcomeStep + 1} of ${welcomeSteps.length}`}>{welcomeSteps.map((step, index) => <span key={step.eyebrow} className={index === welcomeStep ? 'active' : index < welcomeStep ? 'complete' : ''} />)}</div><button className="text-button" onClick={closeWelcome}>Skip</button>{welcomeStep > 0 && <button className="ghost" onClick={() => setWelcomeStep((step) => step - 1)}>Back</button>}<button className="primary" onClick={() => welcomeStep === welcomeSteps.length - 1 ? closeWelcome() : setWelcomeStep((step) => step + 1)}>{welcomeStep === welcomeSteps.length - 1 ? 'Enter Vapormint' : 'Next'}</button></div>
      </section>
    </div>}
    {notice && <aside className={`app-notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}><span>{notice.kind === 'error' ? 'Something needs attention' : 'Project updated'}</span><p>{notice.message}</p><div className="notice-actions">{undo && notice.kind === 'info' && <button className="notice-undo" onClick={() => { setSession(undo.session); setSelectedClipId(undo.selectedClipId); setUndo(undefined); setNotice(undefined); setStatus('Last project change undone.'); }}>Undo</button>}<button aria-label="Dismiss message" onClick={() => { setUndo(undefined); setNotice(undefined); }}>×</button></div></aside>}
    <footer className="app-statusbar"><span>Local workspace</span><span className="statusbar-tagline">{session.sources.length} source{session.sources.length === 1 ? '' : 's'} · {session.clips.length} clip{session.clips.length === 1 ? '' : 's'}</span><span className="statusbar-retune" role="status" aria-atomic="true">{retuneProgress && <><span>Now tuning clip {retuneProgress.current} of {retuneProgress.total}</span><span id="retune-export-status">You can export when this batch finishes.</span></>}</span><span className="statusbar-save">{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save error' : 'All changes saved'}</span></footer>
  </div>;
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
    return <section className="empty-page screen-error" role="alert"><div className="empty-symbol" aria-hidden="true">!</div><h1>This screen hit a problem</h1><p>Your projects are saved. Go back to Home and try again. If it keeps happening, copy the diagnostics from Settings.</p><small>{this.state.error.message}</small><button className="primary" onClick={this.props.onHome}>Back to Home</button></section>;
  }
}

function ClipReel({ session }: { session: StudioSession }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const idx = useRef(0);
  const [clips, setClips] = useState<{ url: string; start: number; end: number }[]>([]);

  useEffect(() => {
    window.cuttingFloor.loadReelClips().then((items) => {
      for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
      idx.current = 0;
      setClips(items);
    }).catch(() => {});
  }, [session.id, session.clips.length, session.sources.length]);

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
    return thumb?.thumbnailUrl ? <img src={thumb.thumbnailUrl} alt="" /> : <span className="preview-empty">&#9654;</span>;
  }
  return <><video ref={videoRef} muted playsInline /><canvas ref={canvasRef} style={{ display: 'none', position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /></>;
}

function Home({ session, projects, busy, onOpenProject, onRenameProject, onDeleteProject, onImport, onSeason, onWatch, onDownload, onOpenSource }: { session: StudioSession; projects: ProjectCard[]; busy: boolean; onOpenProject(id: string): void; onRenameProject(id: string): void; onDeleteProject(id: string): void; onImport(): void; onSeason(): void; onWatch(): void; onDownload(url: string): boolean; onOpenSource(id: string): void }) {
  const [url, setUrl] = useState('');
  const projectIndex = String(projects.findIndex((p) => p.id === session.id) + 1).padStart(2, '0');
  const fresh = !projects.length && !session.sources.length;
  const pageRef = useRef<HTMLElement>(null);
  const [recentMin, setRecentMin] = useState<number>();
  useLayoutEffect(() => {
    const page = pageRef.current, intro = page?.querySelector('.home-intro'), reel = page?.querySelector('.recent-reel');
    if (!page || !intro || !reel) return setRecentMin(undefined);
    // ponytail: when Home overflows, Recent fills one screen, so the bottom stop puts its heading under the nav instead of slicing the hero text.
    const fit = () => { const recent = reel.parentElement!, top = recent.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop, height = reel.getBoundingClientRect().bottom - recent.getBoundingClientRect().top + parseFloat(getComputedStyle(recent).paddingBottom); setRecentMin(top + height > page.clientHeight + 1 && height < page.clientHeight ? page.clientHeight : undefined); };
    const observer = new ResizeObserver(fit); [page, intro, reel].forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [projects.length > 0]);
  return <section ref={pageRef} className="page home-page">
    <div className="home-intro">
      <span className="eyebrow">({projectIndex} / WORKSPACE)</span>
      <h1>The cutting floor<span className="accent-dot">.</span></h1>
      <p className="home-what">Turn long videos into gif-ready clips and PNG frames.</p>
      <p className="home-desc">Find your moments. Keep them beautifully.</p>
      <Steps />
      <div className="home-actions home-actions-main">
        <button disabled={busy} onClick={onImport}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v10m-4-4 4 4 4-4M3 15v2h14v-2" /></svg><span className="add-label">{fresh ? 'Add your first video' : <>Add videos to <i>{session.name}</i></>}</span></button>
      </div>
      <details className="more-ways">
        <summary>More ways to add</summary>
        <div className="home-actions">
        <button disabled={busy} onClick={onSeason}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h7l2-2h7v14H2z" /></svg><span>Add a folder of videos<small>Adds every video in it to this project.</small></span></button>
        <button disabled={busy} onClick={onWatch}><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="3" /></svg><span>Watch a folder<small>Adds its videos now, and new ones dropped in later.</small></span></button>
        </div>
        <div className="home-link">
          <small className="home-link-note">Or download a video into a <b>new project</b>. YouTube and many other public video sites work.</small>
          <div className="download-row"><svg className="link-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 12l4-4m-2.5-2.5L12 3a3 3 0 0 1 4.2 4.2L13.5 10m-7 0L4 12.8A3 3 0 0 0 8.2 17L10.5 14.5" /></svg><input type="url" spellCheck={false} aria-label="Public video link" placeholder="Paste a public video link" disabled={busy} value={url} onChange={(event) => setUrl(event.target.value)} /><button className="ghost download-go" disabled={busy || !url.trim()} onClick={() => { if (onDownload(url.trim())) setUrl(''); }}>&rarr;</button></div>
        </div>
      </details>
    </div>
    <div className="home-preview">
      <div className="preview-frame"><ClipReel session={session} /></div>
      <div className="preview-info">
        <span className="accent-dot" style={{ fontSize: 10 }}>&bull;</span>
        <div className="preview-name"><h2>{session.name}</h2></div>
        <span className="preview-stats">{session.sources.length} VIDEO{session.sources.length === 1 ? '' : 'S'} &middot; {session.clips.length} CLIP{session.clips.length === 1 ? '' : 'S'}</span>
        {session.sources.length > 0 && <button className="ghost continue-btn" onClick={() => { const target = session.sources.find((source) => source.id === session.activeSourceId) ?? session.sources[0]; if (target) onOpenSource(target.id); }}>Continue editing &rarr;</button>}
      </div>
    </div>
    {projects.length > 0 && <div className="home-recent" style={{ minHeight: recentMin }}>
      <div className="recent-head"><h2>Recent projects<span className="accent-dot">.</span></h2><span className="bracket-phrase">[ the last few cuts ]</span></div>
      <div className="recent-reel">{projects.map((project, i) => <article key={project.id} className={`reel-card ${project.id === session.id ? 'active' : ''}`}>
        <button disabled={busy} className="reel-open" onClick={() => onOpenProject(project.id)}>
          <span className="reel-thumb">{project.thumbnailUrl ? <img src={project.thumbnailUrl} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : <i>{project.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'VM'}</i>}</span>
          <div className="reel-meta"><span className="reel-index">{String(i + 1).padStart(2, '0')}</span><span className="reel-sep">/</span><h3>{project.name}</h3><span className="reel-date">{project.completedCount}/{project.clipCount} clips</span></div>
        </button>
        <div className="reel-actions"><button disabled={busy} onClick={() => onRenameProject(project.id)}>Rename</button><button disabled={busy} className="danger" onClick={() => onDeleteProject(project.id)}>Delete</button></div>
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
  status: string;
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

function FindMoments(props: FindProps) {
  const { session, activeSource, video, playhead, markIn, markOut, speed, muted, queueCollapsed, queueFilter } = props;
  const workspace = useRef<HTMLElement>(null);
  const [videoReady, setVideoReady] = useState(false);
  useEffect(() => { workspace.current?.focus(); setVideoReady(false); }, [activeSource?.id]);
  if (!activeSource) return <EmptyPage title="No videos in this project yet" body="Add an episode or video file, then mark the moments you want to keep." action="Add video files" onAction={props.onImport} />;
  const duration = activeSource.sourceAnalysis.duration;
  const frameDuration = 1 / (activeSource.sourceAnalysis.fps || 30);
  const reviewClip = props.selectedClip?.sourceId === activeSource.id ? props.selectedClip : undefined;
  const markHelp = markIn === undefined ? 'Find the moment you want to keep, then mark its start.'
    : markOut === undefined ? 'Mark the end of the moment.'
    : 'Add the marked range as a clip.';
  return <section ref={workspace} tabIndex={-1} className="find-page">
    <div className="source-strip">
      <h1 className="find-heading">Find moments<span className="accent-dot">.</span></h1>
      <div className="source-strip-info"><select aria-label="Video" value={activeSource.id} onChange={(event) => props.onSelectSource(event.target.value)}>{session.sources.map((source) => <option key={source.id} value={source.id}>{source.episodeLabel}</option>)}</select><span className="source-meta">{activeSource.sourceAnalysis.width}&times;{activeSource.sourceAnalysis.height} / {activeSource.sourceAnalysis.fps.toFixed(0)} fps{activeSource.sourceAnalysis.hdr !== 'Unknown' ? ` / ${activeSource.sourceAnalysis.hdr}` : ''}</span></div>
      <details className="analysis-popover"><summary title="Facts about this video and how it will be processed.">Video details</summary><b>{activeSource.sourceAnalysis.qualitySummary}</b><span>{activeSource.sourceAnalysis.codec} &middot; {activeSource.sourceAnalysis.format} &middot; {activeSource.sourceAnalysis.pixelFormat} &middot; {activeSource.sourceAnalysis.bitDepth}-bit &middot; {activeSource.sourceAnalysis.bitrate ? `${(activeSource.sourceAnalysis.bitrate / 1_000_000).toFixed(1)} Mbps` : 'bitrate unknown'}</span>{sourceGuidanceItems(activeSource.sourceAnalysis).map((item) => <p key={item.title}>{item.confidence} confidence — {item.title}: {item.recommendation} Evidence: {item.evidence} Check: {item.check}</p>)}<InfoTip>Resolution, bitrate, bit depth, HDR, interlacing, variable frame rate, and freezes are technical clues&mdash;not a promise that every frame will look good.</InfoTip><button className="ghost" onClick={props.onReanalyze}>Reanalyze distributed samples</button></details>
      {props.emptySourceCount > 1 && <button className="ghost" disabled={props.busy} title={props.busy ? 'Wait for the current task to finish.' : 'Some videos are missing their size or length. Reads them one at a time. Stop keeps the ones already done.'} onClick={props.onReanalyzeEmpty}>Read details for {props.emptySourceCount} videos</button>}
      <button className="ghost" aria-pressed={Boolean(activeSource.finished)} title={activeSource.finished ? 'This video is marked done. Click to unmark it. Nothing is exported.' : 'Mark this video as done once you have found all its moments. Nothing is exported.'} onClick={props.onToggleReviewed}>{activeSource.finished ? '✓ Video done' : 'Mark video done'}</button>
      <button className="ghost" title="Add another video to this project." onClick={props.onImport}>+ Add video</button>
    </div>
    <div className="workbench">
      <div className="viewer-panel">
        <div className="video-wrap">{activeSource.missing ? <div className="missing-source">SOURCE MOVED OR DELETED<br /><small>{activeSource.sourcePath}</small></div> : <video ref={video} key={activeSource.id} src={activeSource.fileUrl} poster={activeSource.thumbnailUrl} muted={muted} playsInline onLoadedData={() => setVideoReady(true)} onTimeUpdate={(event) => props.onTime(event.currentTarget.currentTime)} onLoadedMetadata={(event) => { event.currentTarget.playbackRate = speed; }} />}{!activeSource.missing && (!videoReady ? <div className="video-state" role="status">Loading video…</div> : playhead === 0 && <div className="video-state">Video loaded · press Space to play</div>)}<div className="frame-corners" /></div>
        <div className="timeline">
          <input title="Drag directly to scrub through the source." aria-label="Playhead" type="range" min="0" max={duration || 1} step={1 / (activeSource.sourceAnalysis.fps || 30)} value={playhead} onPointerDown={() => { props.scrubbing.current = true; }} onPointerUp={() => { props.scrubbing.current = false; }} onChange={(event) => props.onSeek(Number(event.target.value))} />
          <div className="time-row"><b>{formatTime(playhead)}</b><span>Start {markIn === undefined ? '—' : formatTime(markIn)} · End {markOut === undefined ? '—' : formatTime(markOut)}</span><b>{formatTime(duration)}</b></div>
        </div>
        <div className="transport">
          <button aria-keyshortcuts="Shift+ArrowLeft" title="Move one second backward. Shift + Left Arrow also works." onClick={() => props.onSeek(playhead - 1)}>−1s</button><button aria-keyshortcuts="ArrowLeft" title="Move exactly one frame backward." onClick={() => props.onSeek(playhead - frameDuration)}>‹ FRAME</button>
          <button aria-label="Play or pause" aria-keyshortcuts="Space" title="Play or pause. Space also works." className="play" onClick={() => video.current?.paused ? void video.current.play() : video.current?.pause()}>▶</button>
          <button aria-keyshortcuts="ArrowRight" title="Move exactly one frame forward." onClick={() => props.onSeek(playhead + frameDuration)}>FRAME ›</button><button aria-keyshortcuts="Shift+ArrowRight" title="Move one second forward. Shift + Right Arrow also works." onClick={() => props.onSeek(playhead + 1)}>+1s</button>
          <button title="Audio starts muted and can be restored here." onClick={props.onToggleMute}>{muted ? 'UNMUTE' : 'MUTE'}</button>
          <div className="speed">{[1, 2, 3].map((value) => <button title={`${value}× affects preview playback only.`} key={value} className={speed === value ? 'active' : ''} onClick={() => props.onSpeed(value)}>{value}×</button>)}</div>
        </div>
        <div className="mark-controls">
          <button aria-keyshortcuts="I" onClick={props.onMarkIn}><kbd>I</kbd><span>Mark start<strong>{markIn === undefined ? 'NOT SET' : formatTime(markIn)}</strong></span></button>
          <button aria-keyshortcuts="O" onClick={props.onMarkOut}><kbd>O</kbd><span>Mark end<strong>{markOut === undefined ? 'NOT SET' : formatTime(markOut)}</strong></span></button>
          <button aria-keyshortcuts="Enter" className="enter-clip" disabled={markIn === undefined || markOut === undefined} title={markIn === undefined || markOut === undefined ? 'Mark the start and end first.' : 'Add the marked range to the project queue.'} onClick={props.onQueue}>Add clip <kbd>ENTER</kbd></button>
        </div>
        {!props.expertMode && <div className="clip-guide">
          <span role="status">{markIn === undefined && markOut === undefined && reviewClip ? 'Open your clip in Process clips, or find another moment.' : markHelp}</span>
          {reviewClip && <button className="ghost" disabled={props.busy} onClick={() => props.onSelectClip(reviewClip.id)}>Open in Process clips</button>}
        </div>}
        <div className="shortcut-line"><kbd>SPACE</kbd> PLAY / PAUSE <kbd>← →</kbd> FRAME <kbd>SHIFT + ← →</kbd> SECOND <kbd>I</kbd> START <kbd>O</kbd> END <kbd>ENTER</kbd> ADD CLIP</div>
      </div>
      <aside className={`clip-queue ${queueCollapsed ? 'collapsed' : ''}`}>
        <button title="Hide the queue to give the player more room." className="queue-head" onClick={props.onToggleQueue} aria-expanded={!queueCollapsed}><span><h2 className="selects-title">Clips<span className="accent-dot">.</span></h2><small>({session.clips.length})</small></span><i>{queueCollapsed ? '‹' : '›'}</i></button>
        {!queueCollapsed && <><div className="queue-filter-tabs" role="tablist">{(['all', 'ready', 'completed'] as const).map((tab) => <button key={tab} role="tab" title={tab === 'all' ? 'Show every clip.' : tab === 'ready' ? 'Show clips that still need to be exported.' : 'Show clips already exported.'} aria-selected={queueFilter === tab} onClick={() => props.onFilter(tab)}>{tab === 'all' ? 'All' : tab === 'ready' ? 'To export' : 'Exported'}</button>)}</div>
        <div className="queue-body">{session.clips.length > 0 && <details className="queue-organise"><summary>Organise clips</summary><div className="queue-tools"><button disabled={session.clips.length < 2} title="Combine clips that overlap or touch in the same video." onClick={props.onJoin}>Merge overlapping</button><button disabled={!session.clips.some((clip) => clip.completed)} title="Mark every exported clip as not exported. Files on disk are not deleted." onClick={props.onResetCompleted}>Unmark all exported</button><button disabled={!session.clips.some((clip) => !clip.completed)} title="Remove all clips not exported yet from this project. You can undo this." onClick={props.onClearUnfinished}>Remove unfinished</button></div></details>}
        {props.batchProgress && <div className="batch-progress" aria-live="polite"><div className="progress-copy"><span>EXPORTING CLIPS</span><b>{props.batchProgress.message}</b><small>{props.batchProgress.done} of {props.batchProgress.total} clips</small></div><div className="progress-track" role="progressbar" aria-label="Batch export progress" aria-valuemin={0} aria-valuemax={props.batchProgress.total} aria-valuenow={props.batchProgress.done}><i style={{ width: `${props.batchProgress.total ? Math.round((props.batchProgress.done / props.batchProgress.total) * 100) : 0}%` }} /></div><button className="ghost" onClick={() => void window.cuttingFloor.cancelTask()}>Stop safely</button></div>}
        {session.clips.filter((clip) => queueFilter === 'all' || (queueFilter === 'ready' ? !clip.completed : clip.completed)).map((clip) => <div className={`queue-item ${clip.completed ? 'complete' : ''}`} key={clip.id}>
          <button className="queue-open" title={clip.name} onClick={() => props.onSelectClip(clip.id)}><div><b>{clipLabel(clip.name).title}<em className={`clip-state ${clip.completed ? 'done' : ''}`}>{clip.completed ? '✓ Exported' : 'To export'}</em></b><small>{formatTime(clip.start)} · {clipLength(clip)}{clip.selfTuned && !clip.completed ? ' · auto-tuned' : ''}</small><small className="clip-source">{clipLabel(clip.name).source}</small></div></button>
          {clip.completed && <button title="Move this clip back to To export. Its earlier export stays on disk." className="queue-state" aria-label={`Move ${clip.name} back to To export`} onClick={() => props.onMarkUnfinished(clip.id)}>↺</button>}
          <button className="remove" title="Remove this clip from the project. The video is not changed." aria-label={`Remove ${clip.name}`} onClick={() => props.onRemove(clip.id)}>×</button>
        </div>)}{!session.clips.length && <p className="queue-empty">Mark a start and end, then add the clip.</p>}
        <button className="process-queue-btn" title="Export every clip that is not exported yet, one after another." disabled={props.exportingCount > 0 || !session.clips.some((clip) => !clip.completed)} onClick={props.onExportAll}>{props.exportingCount ? `Exporting ${props.exportingCount}…` : 'Export all clips →'}</button>
        </div></>}
      </aside>
    </div>
    <footer className="statusbar"><span className="status-dot" />{props.status}<b>{activeSource.displayName}</b></footer>
  </section>;
}

interface ProcessProps {
  missingTools: string[];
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
  const fmt = (n?: number) => n === undefined ? '—' : String(n);
  return <div className="receipt-overlay" role="dialog" aria-modal="true" aria-label={`Render receipt for ${receipt.clipName}`} onClick={onClose}>
    <div className="receipt-modal" onClick={(event) => event.stopPropagation()}>
      <div className="receipt-head"><div><span className="eyebrow">RENDER RECEIPT</span><h2 title={receipt.clipName}>{receipt.clipName}</h2></div><button className="ghost" aria-label="Close receipt" onClick={onClose}>×</button></div>
      <dl className="receipt-grid">
        <div><dt>RENDERED</dt><dd>{new Date(receipt.rendered).toLocaleString()}</dd></div>
        <div><dt>ENGINE</dt><dd>{receipt.engine}</dd>{receipt.fallbackReason && <dd className="receipt-fallback">{receipt.fallbackReason}</dd>}</div>
        <div><dt>CLIP RANGE</dt><dd>{formatTime(receipt.clipRange.start)} — {formatTime(receipt.clipRange.end)}</dd></div>
        <div><dt>OUTPUT FORMAT</dt><dd>{receipt.recipe.outputFormat}</dd></div>
      </dl>
      <div className="receipt-section"><h3>SOURCE</h3><dl className="receipt-grid">
        <div><dt>LABEL</dt><dd>{receipt.sourceLabel}</dd></div>
        <div><dt>PATH</dt><dd className="receipt-path" title={receipt.sourcePath}>{receipt.sourcePath}</dd></div>
        <div><dt>RESOLUTION</dt><dd>{receipt.source.width}×{receipt.source.height}</dd></div>
        <div><dt>FPS</dt><dd>{receipt.source.fps}</dd></div>
        <div><dt>DURATION</dt><dd>{formatTime(receipt.source.duration)}</dd></div>
        <div><dt>CODEC</dt><dd>{receipt.source.codec}</dd></div>
        <div><dt>PIXEL FORMAT</dt><dd>{receipt.source.pixelFormat} · {receipt.source.bitDepth}-bit</dd></div>
        <div><dt>COLOR</dt><dd>{receipt.source.hdr}</dd></div>
        <div><dt>CADENCE</dt><dd>{receipt.source.scanType} · {receipt.source.fieldOrder}</dd></div>
        {receipt.source.banding !== undefined && <div><dt>BANDING</dt><dd>{fmt(receipt.source.banding)}</dd></div>}
        {receipt.source.noise !== undefined && <div><dt>NOISE</dt><dd>{fmt(receipt.source.noise)}</dd></div>}
      </dl></div>
      <div className="receipt-section"><h3>OUTPUTS</h3><dl className="receipt-grid">
        <div><dt>MASTER</dt><dd className="receipt-path" title={receipt.outputs.masterPath}>{receipt.outputs.masterPath}</dd></div>
        {receipt.outputs.vapourSynthScript && <div><dt>VAPOURSYNTH SCRIPT</dt><dd className="receipt-path" title={receipt.outputs.vapourSynthScript}>{receipt.outputs.vapourSynthScript}</dd></div>}
        {receipt.outputs.pngFramesFolder && <div><dt>PNG FRAMES</dt><dd className="receipt-path" title={receipt.outputs.pngFramesFolder}>{receipt.outputs.pngFramesFolder}</dd></div>}
      </dl></div>
      {receipt.warnings.length > 0 && <div className="receipt-section"><h3>NOTES</h3><ul className="receipt-notes">{receipt.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
      <p className="receipt-foot">This receipt is the auditable record of the export: the exact source, recipe, engine, and outputs. It is stored as JSON next to the master file.</p>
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
  const exportLabel = props.retuning ? 'Export after tuning' : props.exporting ? 'Exporting…' : props.tuning ? 'Getting settings ready…' : 'Export clip →';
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
  return <section className={`process-page ${queueCollapsed ? 'queue-collapsed' : ''}`}>
    <div className="process-header"><h1 className="process-heading">Process clips<span className="accent-dot">.</span></h1><span className="process-clip-label">{clip.name}</span><span className="process-progress-label">{completedCount}/{totalCount} exported</span><button className="primary process-header-export" disabled={exportDisabled} aria-describedby={exportDescription} onClick={props.onExport}>{exportLabel}</button></div>
    <div className="recipe-panel">
      <div className="recipe-title"><div><span className="eyebrow">{clip.name}</span></div>{props.exporting ? <div className="process-export-strip" aria-live="polite"><div><b>{clipProgress?.message ?? 'Preparing export'}</b><small>{Math.round(clipProgress?.percent ?? 0)}% · {elapsed} elapsed</small><span><i style={{ width: `${clipProgress?.percent ?? 0}%` }} /></span></div><button className="ghost" onClick={props.onCancel}>Stop safely</button></div> : <div className="reorder"><button aria-label="Move clip earlier" onClick={() => props.onMove(clip.id, -1)}>↑</button><button aria-label="Move clip later" onClick={() => props.onMove(clip.id, 1)}>↓</button><button disabled={props.retuning} onClick={() => props.onRemove(clip.id)}>Remove</button></div>}</div>
      <div className="crop-editor">
        <div className="preview-column"><div className="preview-heading"><span className="eyebrow">CLIP PLAYBACK</span><small>{isPreviewPlaying ? 'Playing · loops the marked range' : 'Paused · press Play when ready'}</small></div><div className="crop-preview" title="Drag inside the crop box to move it; drag an edge or corner to resize it." style={{ aspectRatio: `${oriented.width}/${oriented.height}`, maxWidth: `${oriented.width / Math.max(1, oriented.height) * 64}vh` }}>
          <video ref={previewVideo} key={clip.id} style={videoStyle} src={source.fileUrl} poster={source.thumbnailUrl} muted preload="auto" playsInline onPlay={() => setIsPreviewPlaying(true)} onPause={() => setIsPreviewPlaying(false)} onLoadedMetadata={(event) => { event.currentTarget.playbackRate = previewSpeed; }} onCanPlay={(event) => { const key = `${clip.id}:${clip.start}`; if (initialSeekKey.current !== key) { initialSeekKey.current = key; event.currentTarget.pause(); event.currentTarget.currentTime = clip.start; event.currentTarget.playbackRate = previewSpeed; setPreviewPosition(clip.start); setIsPreviewPlaying(false); } }} onTimeUpdate={(event) => { if (scrubbing.current) return; if (event.currentTarget.currentTime >= clip.end) { event.currentTarget.currentTime = clip.start; setPreviewPosition(clip.start); if (!event.currentTarget.paused) void event.currentTarget.play(); } else setPreviewPosition(event.currentTarget.currentTime); }} /><CropMask recipe={recipe} source={source} onChange={props.onRecipe} />{stillShown?.url && <img className="still-compare" src={stillShown.url} alt="Processed frame" style={{ left: `${recipe.cropLeft * 100}%`, top: `${recipe.cropTop * 100}%`, width: `${(1 - recipe.cropLeft - recipe.cropRight) * 100}%`, height: `${(1 - recipe.cropTop - recipe.cropBottom) * 100}%`, clipPath: `inset(0 0 0 ${split}%)` }} />}
        </div><div className="preview-timeline"><input aria-label="Clip playhead" title="Scrub within the marked clip." type="range" min={clip.start} max={clip.end} step={previewFrame} value={previewPosition} onPointerDown={() => { scrubbing.current = true; }} onPointerUp={() => { scrubbing.current = false; }} onChange={(event) => seekPreview(Number(event.target.value))} /><div><span>{formatTime(previewPosition)}</span><span>{formatTime(clip.end)}</span></div></div><div className="preview-transport"><button className="frame-step" aria-label="Move one frame backward" title="Move one frame backward." onClick={() => seekPreview(previewPosition - previewFrame)}>‹</button><button aria-keyshortcuts="Space" className="primary" onClick={togglePreview}>{isPreviewPlaying ? 'Pause clip' : 'Play clip'} <kbd>Space</kbd></button><button className="frame-step" aria-label="Move one frame forward" title="Move one frame forward." onClick={() => seekPreview(previewPosition + previewFrame)}>›</button><span>{formatTime(clip.start)}–{formatTime(clip.end)} · loops inside the marked range</span><div className="speed">{[1, 2, 3].map((value) => <button title={`${value}× changes playback only.`} key={value} className={previewSpeed === value ? 'active' : ''} onClick={() => { setPreviewSpeed(value); if (previewVideo.current) previewVideo.current.playbackRate = value; }}>{value}×</button>)}</div></div>
        <div className="still-row">{stillShown?.url ? <><span>Original</span><input type="range" min="0" max="100" value={split} aria-label="Before and after split" onChange={(event) => setSplit(Number(event.target.value))} /><span>Processed</span><button className="ghost" onClick={() => setStill(undefined)}>Hide</button></> : <><button className="ghost" disabled={isPreviewPlaying || Boolean(stillShown && !stillShown.error) || props.exporting} title="Renders this one frame through the real VapourSynth recipe. The first render on a new source also indexes it." onClick={() => void compareFrame()}>{stillShown && !stillShown.error ? 'Rendering frame…' : 'Compare this frame: before / after'}</button><small>{stillShown?.error ?? 'Pause on a frame to see it before and after the recipe.'}</small></>}</div></div>
      </div>
      <div className="recipe-inspector">
        <div className="clip-guide">
          {!props.expertMode && <span>Check the framing, then choose a format and export.</span>}
          <button className="ghost" aria-label="Expert mode" aria-pressed={props.expertMode} title="Shows every manual processing setting and the source analysis. Self-tune still runs." onClick={props.onToggleExpert}>{props.expertMode ? 'Expert mode on' : 'Expert mode'}</button>
        </div>
        <fieldset className="recipe-fields" disabled={props.exporting}>
        <div className="crop-controls"><div className="section-head"><h2>Framing</h2><span>{aspectRatio(recipe) ? 'RATIO LOCKED' : 'FREE CROP'} · {dimensions.width}×{dimensions.height} OUTPUT</span></div>
          <Field label="Frame shape"><select title="The selected ratio remains fixed while crop edges or corners are resized." value={recipe.aspectPreset} onChange={(event) => props.onAspect(event.target.value as ClipRecipe['aspectPreset'])}>{aspectPresets.map((value) => <option key={value}>{value}</option>)}</select><small className="field-note">{shapeNote(recipe.aspectPreset)}</small></Field>
          {recipe.aspectPreset === 'Custom' && <div className="number-pair"><NumberInput label="RATIO WIDTH" value={recipe.customRatioWidth} onChange={(value) => props.onRecipe({ customRatioWidth: value })} /><NumberInput label="RATIO HEIGHT" value={recipe.customRatioHeight} onChange={(value) => props.onRecipe({ customRatioHeight: value })} /><button className="ghost" onClick={() => props.onAspect('Custom')}>APPLY</button></div>}
          <div className="crop-sliders"><CropField label="LEFT" value={recipe.cropLeft} onChange={(value) => props.onCrop('cropLeft', value)} /><CropField label="RIGHT" value={recipe.cropRight} onChange={(value) => props.onCrop('cropRight', value)} /><CropField label="TOP" value={recipe.cropTop} onChange={(value) => props.onCrop('cropTop', value)} /><CropField label="BOTTOM" value={recipe.cropBottom} onChange={(value) => props.onCrop('cropBottom', value)} /></div>
          <button className="text-button" onClick={() => props.onRecipe({ cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, aspectPreset: 'Free' })}>Reset crop</button>
          {props.expertMode && <InfoTip>The crop ratio sets the shape; Master Size sets the exported pixels. VapourSynth prepares 4:4:4, performs crop-aware resize, and keeps 16-bit 4:4:4 through cleanup. A blank custom height is derived without stretching.</InfoTip>}
        </div>
      <section className="recipe-section" aria-label="Export settings"><div className="recipe-section-fields">
          <Field label="Export format"><select title="MP4 (H.264) = compact, great for web/screens. ProRes 422 HQ = Photoshop-editable master. ProRes 4444 = maximum quality, very large files." value={recipe.outputFormat} onChange={(event) => props.onRecipe({ outputFormat: event.target.value as ClipRecipe['outputFormat'] })}>{outputFormats.map((value) => <option key={value} value={value}>{value === 'MP4' ? 'High-quality MP4 · H.264 CRF 12' : value === 'ProRes 422' ? 'Photoshop MOV · ProRes 422 HQ' : 'Photoshop MOV · ProRes 4444'}</option>)}</select><small className="field-note">{formatNote[recipe.outputFormat]}</small></Field>
          <Field label="Export size"><select title="The actual pixel dimensions of the exported file. “Source” = same as the clip. 4K/2K = upscaled (no detail recovered, just larger canvas)." value={recipe.masterSize} onChange={(event) => props.onRecipe({ masterSize: event.target.value as ClipRecipe['masterSize'] })}>{masterSizes.map((value) => <option key={value}>{value}</option>)}</select></Field>
          {recipe.masterSize === 'Custom' && <Field label="Custom export size (master)"><div className="number-pair"><NumberInput label="WIDTH" value={recipe.masterWidth} onChange={(value) => props.onRecipe({ masterWidth: value })} /><NumberInput label="HEIGHT · OPTIONAL" value={recipe.masterHeight ?? ''} onChange={(value) => props.onRecipe({ masterHeight: value || undefined })} /></div></Field>}
      </div></section>
      {!props.expertMode && props.tuning && !props.retuning && <p className="clip-guide" role="status">Preparing automatic settings. You can export when this finishes.</p>}
      {props.tuning && !props.retuning && <div className="export-progress active" aria-busy="true" aria-live="polite"><div className="progress-copy"><span>SELF-TUNE PREVIEW · AUTO</span><b>{props.tuneStatus || 'Tuning…'}</b><small>Measuring a short preview each round</small></div></div>}
      <div className="tune-strip" role="group" aria-label="Self-tune preview">
        <div className="tune-strip-copy"><span>SELF-TUNE · AUTO CLEANUP</span><b>{props.clip?.preserveImportedRecipe || props.clip?.completed ? 'Your saved settings (recipe) are kept. Press Re-tune to let self-tune redo them.' : props.tuning ? 'Self-tuning this clip now…' : (props.tuneResult || savedTuneFields.length > 0) ? "Done — here's what it set" : props.tuningClipId ? `Waiting: self-tune is busy on “${props.session.clips.find((item) => item.id === props.tuningClipId)?.name ?? 'another clip'}”` : 'Runs automatically in the background'}</b><small>Test-renders the clip and picks its cleanup: deinterlace, deband, denoise and sharpen. Runs on every new clip; picking a size adjusts it.</small></div>
        <button className="tune-cta ghost" disabled={Boolean(props.tuningClipId) || props.exporting || props.busy || props.retuning} title={props.tuningClipId && !props.tuning ? 'Waiting for self-tune to finish another clip.' : 'Redo self-tune for this clip: renders short previews, re-measures each round, and replaces its denoise, sharpen, deinterlace, and deband.'} onClick={props.onTune}>{props.tuning ? 'Tuning…' : '↻ Re-tune this clip'}</button>
      </div>
      {!props.tuning && savedTune && savedTuneFields.length > 0 && (
        <div className="tune-result applied" role="status">
          ✓ <b>Self-tune set this recipe</b>{props.tuneResult ? ` (${props.tuneResult.rounds} round${props.tuneResult.rounds === 1 ? '' : 's'})` : null}
          <ul>{savedTuneFields.map((field) => {
            const value = savedTune[field];
            const strengthKey = field === 'denoise' || field === 'sharpen' ? `${field}Strength` as const : undefined;
            const strength = strengthKey ? savedTune[strengthKey] : undefined;
            const format = (setting: typeof value) => typeof setting === 'boolean' ? (setting ? 'On' : 'Off') : setting;
            const edited = recipe[field] !== value || (strengthKey && strength !== undefined && recipe[strengthKey] !== strength);
            return <li key={field}><b>{field}{typeof strength === 'number' ? ` ${strength.toFixed(2)}` : ''}</b> · {format(value)}{edited ? <> (current: {format(recipe[field])}{strengthKey && recipe[field] !== 'Off' ? ` ${recipe[strengthKey].toFixed(2)}` : ''})</> : value !== 'Off' && value !== false && fixWhy[field] ? ` · ${fixWhy[field]}` : null}</li>;
          })}</ul>
        </div>
      )}
      {props.expertMode && <>
      <details className="recipe-guidance why-prominent"><summary>Why these settings? — how each recipe choice works</summary><div className="tip-grid"><InfoTip><b>LOOK + DETAIL</b> Like most gif makers, self-tune adds a light denoise and a light sharpen to every clip: more denoise for grainy sources, less sharpening for 268 and 177 gifs. Want grain kept? Turn denoise Off. Watch faces for plastic skin or bright halos and lower the strength if you see them.</InfoTip><InfoTip><b>FILTER STRENGTH</b> App-specific BM3D/CAS values, not KNLM, FineSharp, or Photoshop numbers. Self-tune picks denoise 0.75–1.5 from the measured noise and sharpen 0.2–0.45 from your gif size. Higher denoise can smear detail; higher sharpen can halo.</InfoTip><InfoTip><b>CADENCE + MOTION</b> Off preserves progressive footage. Self-tune picks QTGMC 30 when it finds combing (the usual choice for TV/TS stage files). QTGMC 60 doubles the frames for smoother fast motion; Bwdif is the light option for slower PCs. Wrong field order can jitter. Inverse telecine is only for confirmed telecined film—not every 30 fps source. MVTools smoothing creates intermediate frames; check cuts, occlusions, and fast motion for artifacts.</InfoTip><InfoTip><b>RESTORATION + REVIEW</b> Picking a Tumblr size switches this to Debilinear, the downscale gif makers use: it shrinks the whole frame, then crops. Switch to Off (Lanczos) if fine edges look jagged. Enlarging the master cannot recover lost detail. Playback here is the original framing reference, not a promise of the processed look. Reuse recipes only across comparable sources, then check each crop.</InfoTip></div></details>
      </>}
      <div className="analysis-guide"><div className="guidance-copy">{props.expertMode && <><span>SOURCE GUIDANCE</span><b>{sourceVerdict(analysis)}</b>{honestNotes.length > 0 && <ul className="honest-notes" aria-label="What the decoded pixels actually show">{honestNotes.map((note) => <li key={note}>{note}</li>)}</ul>}<div className="guidance-signals"><i title="Video codec: how the footage is compressed">{analysis.codec === 'av1' ? 'AV1 (efficient)' : analysis.codec === 'h265' ? 'HEVC / H.265' : analysis.codec === 'h264' ? 'H.264 / AVC' : analysis.codec.toUpperCase()}</i><i title="Color sampling and bit depth">{analysis.pixelFormat === 'yuv420p' ? 'Standard 8-bit color' : analysis.pixelFormat === 'yuv444p' ? 'Full 8-bit color (richer)' : `${analysis.pixelFormat} · ${analysis.bitDepth}-bit`}</i>{analysis.scanEvidence && <i title="How confident the scan is that the footage is progressive or interlaced">{analysis.scanEvidence.classification === 'Progressive' ? '✓ Progressive (normal)' : analysis.scanEvidence.classification === 'Interlaced' ? '⚠ Interlaced detected' : '⚠ Cadence needs review'}</i>}{analysis.hdr !== 'Unknown' && <i title="Color space">{analysis.hdr === 'SDR' ? '✓ Standard color' : analysis.hdr}</i>}<i title="Frame timing">{analysis.frameTiming?.kind ?? 'Timing not checked'}</i>{Boolean(analysis.bitrate) && <i title="Container-level bitrate">{Math.round(analysis.bitrate / 1000)} kbps</i>}</div><details open><summary>⚙ Tune the recipe</summary><div className="checklist-guide"><p><b>Review this recipe</b> and play the clip (Space). Adjust any setting that doesn't look right:</p><ul>{guidanceItems.map((item) => <li key={`check-${item.title}`}><b>{item.title}</b> — {item.check}</li>)}</ul><small>Settings tagged AUTO show what self-tune changed. Every setting has a hover explanation.</small></div></details><details className="evidence-span"><summary>📊 Video stats</summary><div className="guidance-cards">{guidanceItems.map((item) => <article key={`${item.title}-${item.evidence}`}><header><b>{item.title}</b><i className={`confidence-${item.confidence.toLowerCase()}`}>{item.confidence}</i></header><p>{item.recommendation}</p></article>)}</div></details><small>Self-tune sets deinterlace, deband, denoise, and sharpen for every new clip in the background. Imported and exported clips keep their saved recipe unless you press Re-tune.</small></>}</div><div className="analysis-actions">{props.expertMode && recipes.length > 1 && (<div className="recipe-alternatives"><label className="recipe-alternatives-label"><span>RECIPE ALTERNATIVES</span><select value={Math.min(recipeIndex, recipes.length - 1)} onChange={(event) => setRecipeIndex(Number(event.target.value))}>{recipes.map((alt, index) => <option key={alt.name} value={index}>{alt.name} · {alt.confidence}</option>)}</select></label><p className="recipe-alternatives-why">{recipes[Math.min(recipeIndex, recipes.length - 1)]?.why ?? ''}</p><button className="ghost" onClick={() => { const alt = recipes[Math.min(recipeIndex, recipes.length - 1)]; if (alt) props.onRecipe(alt.patch); }}>Apply selected</button></div>)}<button className="ghost" disabled={!unfinishedCount || Boolean(props.tuningClipId) || props.exporting || props.busy || props.retuning} title="Runs self-tune on each unfinished clip, one at a time, measured on that clip's own preview. Crop and framing are never copied. This can take a while for many clips." onClick={props.onRetuneUnfinished}>Re-tune {unfinishedCount} unfinished clip{unfinishedCount === 1 ? '' : 's'}</button></div></div>
      <div className="recipe-settings-grid">
        <details className="recipe-section" open><summary className="recipe-section-head"><div><span>MOTION</span><h3>Frame rate and motion</h3></div><p>Usually fine to leave these alone.</p></summary><div className="recipe-section-fields two-column">
          <Field label="Fix interlaced video" tuned={tuned('deinterlace')}><select title="How the source was scanned. “Off” for normal progressive footage. Bwdif/QTGMC for interlaced (TV-style) sources that show tearing or ghosting on moving edges." value={recipe.deinterlace} onChange={(event) => props.onRecipe({ deinterlace: event.target.value as ClipRecipe['deinterlace'] })}>{deinterlaceChoices.map((value) => <option key={value} value={value}>{value === 'Bwdif' ? 'Bwdif · same-rate' : value === 'Bwdif 2×' ? 'Bwdif · double-rate' : value === 'QTGMC 30' ? 'QTGMC · 30 (single rate)' : value === 'QTGMC Quality' ? 'QTGMC · 60 (maximum quality)' : value}</option>)}</select></Field>
          <Field label="Frame rate"><select title="Output frame rate. “Keep original” keeps the source rate. 30/60 fps makes motion smoother on high-refresh displays." value={recipe.motion} onChange={(event) => props.onRecipe({ motion: event.target.value as ClipRecipe['motion'] })}>{['Original', '30 fps', '60 fps'].map((value) => <option key={value} value={value}>{value === 'Original' ? 'Keep original' : value}</option>)}</select></Field>
          {props.expertMode && <Field label="FIELD ORDER"><select title="Which field comes first in interlaced footage. “Auto” guesses from the container. Wrong order causes jitter on moving edges." value={recipe.fieldOrder} onChange={(event) => props.onRecipe({ fieldOrder: event.target.value as ClipRecipe['fieldOrder'] })}>{['Auto', 'Top first', 'Bottom first'].map((value) => <option key={value}>{value}</option>)}</select></Field>}
          {props.expertMode && <Field label="ROTATION"><select title="Rotates the output. Only needed if the source is stored sideways (common with phone footage)." value={recipe.rotation} onChange={(event) => props.onRecipe({ rotation: Number(event.target.value) as ClipRecipe['rotation'] })}>{[0, 90, 180, 270].map((value) => <option key={value} value={value}>{value}°</option>)}</select></Field>}
        </div></details>
        <details className="recipe-section" open><summary className="recipe-section-head"><div><span>DETAIL</span><h3>Clean up and sharpen</h3></div><p>Self-tune already set these. Change only what looks off.</p></summary><div className="recipe-section-fields two-column">
          {props.expertMode && <Field label="STARTING LOOK"><select title="Picking a look replaces self-tune's denoise and sharpen. Natural is gentle, Crisp sharpens more, Soft / noisy cleans up more, and Native VS detail recovery uses Debilinear with no cleanup. Custom means self-tune's or your own settings." value={recipe.look} onChange={(event) => props.onLook(event.target.value as StudioLook)}>{looks.map((value) => <option key={value}>{value}</option>)}</select></Field>}
          {props.expertMode && <Field label="RESTORATION" tuned={recipe.restoration === 'Debilinear' && /\d+×\d+$/.test(recipe.aspectPreset) ? 'size' : undefined}><select title="Off = Lanczos resize. Debilinear is the Tumblr gif-maker downscale (Tumblr sizes pick it automatically); it also reverses a bilinear upscale. Debicubic does the same for bicubic upscales. Switch to Off if small edges look jagged." value={recipe.restoration} onChange={(event) => manual({ restoration: event.target.value as ClipRecipe['restoration'] })}>{['Off', 'Debilinear', 'Debicubic'].map((value) => <option key={value}>{value}</option>)}</select></Field>}
          <Field label="Remove grain" tuned={tuned('denoise')}><select title="“Off” preserves original grain. “Balanced” is fast BM3D. “Fine detail” is slower but better at preserving texture while removing noise." value={recipe.denoise} onChange={(event) => manual({ denoise: event.target.value as ClipRecipe['denoise'] })}>{['Off', 'Balanced', 'Fine detail'].map((value) => <option key={value}>{value === 'Balanced' ? 'Quick' : value === 'Fine detail' ? 'Careful (slower)' : value}</option>)}</select></Field>
          <Field label={`Grain removal amount · ${recipe.denoiseStrength.toFixed(2)}`}><input title="Self-tune picks 0.75–1.5 from the measured noise. 0 = off. Above 2 can smear fine detail." type="range" min="0" max="3" step="0.05" value={recipe.denoiseStrength} onChange={(event) => manual({ denoiseStrength: Number(event.target.value) })} /></Field>
          <Field label="Sharpen edges" tuned={tuned('sharpen')}><select title="“Off” = no sharpening. “Natural lines” is a gentle unsharp mask. “Adaptive crisp” is stronger and better on edges but can halos on difficult footage." value={recipe.sharpen} onChange={(event) => manual({ sharpen: event.target.value as ClipRecipe['sharpen'] })}>{['Off', 'Natural', 'Adaptive'].map((value) => <option key={value} value={value}>{value === 'Natural' ? 'Natural lines' : value === 'Adaptive' ? 'Adaptive crisp' : value}</option>)}</select></Field>
          <Field label={`Sharpening amount · ${recipe.sharpenStrength.toFixed(2)}`}><input title="Self-tune picks 0.45 for 540-wide gifs and about 0.3 for 268 and 177, lower with Debilinear, and follows size changes until you move this. 0.7–1.0 is visibly crisp and may halo." type="range" min="0" max="1" step="0.05" value={recipe.sharpenStrength} onChange={(event) => manual({ sharpenStrength: Number(event.target.value) })} /></Field>
        </div></details>
        <details className="recipe-section" open><summary className="recipe-section-head"><div><span>EXTRAS</span><h3>Extra options</h3></div><p>Optional. Most people can skip these.</p></summary><div className="recipe-section-fields two-column">
          {props.expertMode && <Field label="COLOR MANAGEMENT"><select title="“Auto” handles HDR-to-SDR and Rec.601-to-709 automatically. “Preserve” keeps the source color space as-is. Only change if the output looks wrong." value={recipe.colorManagement} onChange={(event) => props.onRecipe({ colorManagement: event.target.value as ClipRecipe['colorManagement'] })}>{['Auto', 'SDR Rec.709', 'Convert 601 to 709', 'HDR PQ to SDR', 'HDR HLG to SDR', 'Preserve'].map((value) => <option key={value}>{value}</option>)}</select></Field>}
          {props.expertMode && <Field label="ENGINE POLICY"><select title="Strict = only VapourSynth (full quality). Allow FFmpeg = falls back if VapourSynth fails (slightly different output)." value={recipe.fallbackMode} onChange={(event) => props.onRecipe({ fallbackMode: event.target.value as ClipRecipe['fallbackMode'] })}><option>Strict VapourSynth</option><option>Allow FFmpeg fallback</option></select></Field>}
        </div><div className="toggle-row">{([['deband', 'Smooth out gradient banding', 'Smooths visible steps in gradients like skies and shadows (adds fine dithering).'], ['reverse', 'Play backwards', 'Plays the clip backwards, video and audio together.'], ['fade', 'Fade in and out', 'Adds a brief fade-in at the start and fade-out at the end.'], ['extractFrames', 'Also save each frame as a PNG', 'Saves individual PNG frames from the processed export, useful for frame-by-frame inspection.'], ['saveVapourSynthScript', 'Save the processing script (.vpy)', 'Saves the VapourSynth script that was used, so the exact pipeline can be reproduced or edited manually.']] as const).filter(([key]) => props.expertMode || !['deband', 'reverse', 'fade'].includes(key) || recipe[key]).map(([key, label, tip]) => <label key={key} title={tip}><input type="checkbox" checked={recipe[key]} onChange={(event) => key === 'deband' ? manual({ deband: event.target.checked }) : props.onRecipe({ [key]: event.target.checked })} />{label}{key === 'deband' && tuned('deband') && <TunedMark />}</label>)}</div>
          {recipe.extractFrames && <div className="frame-options"><Field label="Which frames"><select value={recipe.frameExtraction} onChange={(event) => props.onRecipe({ frameExtraction: event.target.value as ClipRecipe['frameExtraction'] })}><option>Every processed frame</option><option>Custom frame rate</option></select></Field>{recipe.frameExtraction === 'Custom frame rate' && <NumberInput label="Frames per second"value={recipe.frameFps} onChange={(value) => props.onRecipe({ frameFps: Math.max(0.01, value) })} />}</div>}
        </details>
      </div>
      {props.expertMode && <>
      <div className="pipeline-card"><span>VAPOURSYNTH PRIMARY PIPELINE</span><code>BestSource → cadence → trim → crop → restore → BM3D → CAS → MVTools → output</code></div>
      <details className="recipe-guidance"><summary>Engine and output details</summary><div className="tip-grid"><InfoTip><b>ENGINE + COLOR</b> Strict mode stops on VapourSynth failure; Compatibility creates a clearly labeled substitute. Auto maps HDR PQ/HLG and SD Rec.601 to SDR Rec.709, with a conservative Rec.709 fallback for untagged video.</InfoTip><InfoTip><b>OUTPUTS</b> ProRes 422 HQ is the practical Photoshop master, 4444 keeps maximum chroma at much larger size, and MP4 is compact 4:2:0. PNGs come from the processed export; saved .vpy files record the actual recipe.</InfoTip></div></details>
      </>}
      {clip.processingEngine === 'FFmpeg compatibility' && <div className="compatibility-note"><b>COMPATIBILITY EXPORT</b>{clip.fallbackReason}</div>}
      {clip.outputWarnings?.map((warning) => <div className="compatibility-note" key={warning}><b>OUTPUT NOTE</b>{warning}</div>)}
      {slowWarning && <div className="compatibility-note"><b>LONG EXPORT EXPECTED</b>4K with Fine detail BM3D can be substantially slower. Phase and elapsed time below will continue updating.</div>}
      </fieldset>
      <div className="export-location"><div title={exportFolder}><span>SAVE TO</span><b>{exportFolder}</b><small className="export-summary">{recipe.outputFormat === 'MP4' ? 'MP4 video' : `MOV video (${recipe.outputFormat === 'ProRes 422' ? 'ProRes 422 HQ' : 'ProRes 4444'})`} · {dimensions.width}×{dimensions.height}{recipe.extractFrames ? ' · plus PNG frames' : ''}</small></div><button title="Choose a destination for this export only. The Settings default will not change." className="ghost" disabled={props.exporting} onClick={props.onChooseExportFolder}>Choose folder</button>{lastExport && <button className="ghost" title="Show the latest export in its folder." onClick={() => void window.cuttingFloor.showInFolder(lastExport).catch(() => undefined)}>Open folder</button>}</div>
      {(clipProgress || props.exporting) && <div className={`export-progress ${props.exporting ? 'active' : ''}`} aria-busy={props.exporting} aria-live="polite"><div className="progress-copy"><span>EXPORT PROGRESS</span><b>{clipProgress?.message ?? 'Preparing export'}</b><small>{props.exporting ? `Active · ${elapsed} elapsed` : clipProgress?.percent === 100 ? `Completed in ${elapsed}` : 'Stopped'}</small></div><strong>{Math.round(clipProgress?.percent ?? 0)}%</strong><div className="progress-track" role="progressbar" aria-label="Clip export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clipProgress?.percent ?? 0)}><i style={{ width: `${clipProgress?.percent ?? 0}%` }} /></div></div>}
      {props.missingTools.length > 0 && <p className="clip-guide" role="alert">Export needs these tools, and they are missing: {props.missingTools.join(', ')}. Open Settings → About to see what is missing.</p>}
      {!clip.completed && !clip.selfTuned && !clip.preserveImportedRecipe && !props.tuning && !props.retuning && <p className="clip-guide" role="alert"><b>No settings applied yet.</b> Self-tune hasn't run on this clip, so export would use the default recipe. Press “Re-tune this clip” first, or export anyway.</p>}
      <div className="export-row"><div><span className={`status-dot ${props.exporting ? 'working' : ''}`} />{props.status}</div>{props.exporting && <button className="ghost" onClick={props.onCancel}>Stop safely</button>}{clip.completed && clip.receiptPath && <button className="ghost" disabled={receiptLoading} title="Open the details for this export: settings, video info, and file locations." onClick={() => openReceipt(clip.receiptPath as string)}>{receiptLoading ? 'Loading…' : 'Export details'}</button>}<button className="primary" disabled={exportDisabled} aria-describedby={exportDescription} title={props.tuning && !props.retuning ? 'Self-tune is still adjusting this recipe.' : undefined} onClick={props.onExport}>{exportLabel}</button></div>
      </div>
    </div>
    <aside className={`process-list ${queueCollapsed ? 'collapsed' : ''}`}><button className="process-queue-head" title={queueCollapsed ? 'Show project clips' : 'Hide project clips'} onClick={() => setQueueCollapsed((value) => !value)}><span><b>Project clips</b><small>{props.session.clips.length} clips · {completedCount} exported</small></span><i>{queueCollapsed ? '›' : '‹'}</i></button>{!queueCollapsed && <><div className="process-filter-tabs" role="tablist">{(['all', 'ready', 'exported'] as const).map((tab) => <button key={tab} role="tab" aria-selected={processFilter === tab} onClick={() => setProcessFilter(tab)}>{tab === 'all' ? `All (${totalCount})` : tab === 'ready' ? `To export (${totalCount - completedCount})` : `Exported (${completedCount})`}</button>)}</div>
      <div className="process-clip-list">{props.session.clips.filter((item) => processFilter === 'all' || (processFilter === 'ready' ? !item.completed : item.completed)).map((item) => { const src = props.session.sources.find((s) => s.id === item.sourceId); return <button disabled={props.exporting} key={item.id} className={`process-clip-item ${item.id === clip.id ? 'active' : ''} ${item.completed ? 'complete' : ''}`} onClick={() => props.onSelect(item.id)}>{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" /> : src?.thumbnailUrl ? <img src={src.thumbnailUrl} alt="" /> : <span className="clip-thumb-empty">▶</span>}<div title={item.name}><b>{clipLabel(item.name).title}</b><small className="clip-status">{item.completed ? '✓ EXPORTED' : item.id === props.tuningClipId ? 'SELF-TUNING…' : 'TO EXPORT'}</small><small>{formatTime(item.start)} · {clipLength(item)}{item.selfTuned && !item.completed ? ' · auto-tuned' : ''}</small><small className="clip-source">{clipLabel(item.name).source}</small></div></button>; })}</div>
      {completedCount > 0 && <button className="process-reset-all ghost" title="Move every exported clip back to To export. Exports stay on disk." disabled={props.exporting} onClick={props.onResetAll}>Move all back to To export</button>}
      </>}</aside>
    {receipt && <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
  </section>;
}

function Settings({ session, preferences, runtime, saveState, onSession, onWorkspace, onPreferences, onError, onNotice, onShowWelcome, onWatch, busy }: { session: StudioSession; preferences: StudioPreferences; runtime: RuntimeStatus; saveState: SaveState; onSession(session: StudioSession): void; onWorkspace(workspace: Awaited<ReturnType<typeof window.cuttingFloor.loadWorkspace>>): void; onPreferences(preferences: StudioPreferences): Promise<void>; onError(error: unknown): void; onNotice(message: string): void; onShowWelcome(): void; onWatch(): void; busy: boolean }) {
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
  const [settingsTab, setSettingsTab] = useState<'general' | 'appearance' | 'folders' | 'about'>('general');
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
  const previewSource = session.sources.find((s) => s.thumbnailUrl);
  const legalCopy = {
    privacy: ['Privacy', 'Vapormint processes everything locally. Video, project files, and browser cookies read for a download stay on this machine. Vapormint does not upload your footage.'],
    terms: ['Terms', 'Vapormint is provided as-is for personal use. No warranty is expressed or implied.'],
    licenses: ['Licenses', 'Vapormint uses FFmpeg (LGPL), VapourSynth (LGPL), yt-dlp (Unlicense), Electron (MIT), and React (MIT).'],
  } as const;
  return <section className="page settings-page">
    <header className="settings-head"><div><span className="eyebrow">(04 / SETTINGS)</span><h1>Your workspace<span className="accent-dot">.</span><span className="accent-star">*</span></h1></div></header>
    <div className="settings-layout">
      <nav className="settings-nav" role="tablist" aria-label="Settings sections">{([['general', 'This project'], ['appearance', 'Appearance'], ['folders', 'Folders'], ['about', 'About']] as const).map(([key, label]) => <button key={key} role="tab" aria-selected={settingsTab === key} className={settingsTab === key ? 'active' : ''} onClick={() => setSettingsTab(key as typeof settingsTab)}>{label}</button>)}</nav>
      <div className="settings-main">
        {settingsTab === 'appearance' && <><h2 className="settings-section-title">Appearance</h2><p className="settings-scope">Applies to every project.</p>
          <div className="settings-row"><span className="settings-label">Theme</span><div className="theme-toggle" role="group" aria-label="Theme"><button aria-pressed={preferences.theme === 'dark'} className={preferences.theme !== 'light' ? 'active' : ''} onClick={() => void onPreferences({ ...preferences, theme: 'dark' })}>Dark</button><button aria-pressed={preferences.theme === 'light'} className={preferences.theme === 'light' ? 'active' : ''} onClick={() => void onPreferences({ ...preferences, theme: 'light' })}>Light</button></div><span className="settings-desc">Choose the overall interface theme.</span></div>
          <div className="settings-row"><span className="settings-label">Palette</span><select aria-label="Palette" value={preferences.palette ?? 'default'} onChange={(event) => void onPreferences({ ...preferences, palette: event.target.value as StudioPreferences['palette'] })}><option value="default">Vapormint mint</option><option value="cinema">Cinema red</option><option value="ocean">Ocean blue</option></select><span className="settings-desc">Accent color for buttons and highlights.</span></div>
          <div className="settings-row"><span className="settings-label">Expert mode</span><label className="toggle-switch"><input type="checkbox" aria-label="Expert mode" checked={preferences.expertMode} onChange={(event) => void onPreferences({ ...preferences, expertMode: event.target.checked })} /><span className="toggle-track" /></label><span className="settings-desc">Show manual processing settings and source analysis on Process clips. Self-tune is always shown.</span></div>
          <div className="settings-row"><span className="settings-label">Write receipts</span><label className="toggle-switch"><input type="checkbox" aria-label="Write receipts" checked={Boolean(preferences.writeReceipts)} onChange={(event) => void onPreferences({ ...preferences, writeReceipts: event.target.checked })} /><span className="toggle-track" /></label><span className="settings-desc">Save a .receipt.json file next to each export with its exact settings. Off by default.</span></div>
          <button className="ghost show-welcome" onClick={onShowWelcome}>Show welcome guide</button>
        </>}
        {settingsTab === 'general' && <><h2 className="settings-section-title">This project</h2><p className="settings-scope">Only changes <i>{session.name}</i>.</p>
          <div className="settings-row"><span className="settings-label">Project name</span><div className="location-row"><input aria-label="Project name" value={session.name} maxLength={100} onChange={(event) => onSession({ ...session, name: event.target.value })} /></div></div>
          <div className="settings-row stacked"><div><span className="settings-label">Watched folders</span><span className="settings-desc">New videos dropped in these folders are added to this project.</span></div>{session.watchFolders.length ? <ul className="watch-folder-list">{session.watchFolders.map((folder) => <li key={folder}><span title={folder}>{folder}</span><button className="ghost" onClick={() => onSession({ ...session, watchFolders: session.watchFolders.filter((item) => item !== folder) })}>Remove</button></li>)}</ul> : <span className="settings-desc">None configured for this project.</span>}<button className="ghost watch-add" disabled={busy} onClick={onWatch}>Watch a folder</button></div>
        </>}
        {settingsTab === 'folders' && <><h2 className="settings-section-title">Project locations</h2><p className="settings-scope">Default folders for every project.</p>
          <div className="settings-row"><span className="settings-label">Project library</span><span className="settings-desc">Main project data, timelines and metadata.</span><div className="location-row"><input readOnly title={preferences.libraryPath} value={preferences.libraryPath} /><button className="ghost" onClick={() => choose('libraryPath')}>Browse &rarr;</button></div></div>
          <div className="settings-row"><span className="settings-label">Source masters</span><span className="settings-desc">Original video files (read-only).</span><div className="location-row"><input readOnly title={preferences.downloadPath} value={preferences.downloadPath} /><button className="ghost" onClick={() => choose('downloadPath')}>Browse &rarr;</button></div></div>
          <div className="settings-row"><span className="settings-label">Finished clips + frames</span><span className="settings-desc">Exported clips and PNG frames.</span><div className="location-row"><input readOnly title={preferences.exportPath} value={preferences.exportPath} /><button className="ghost" onClick={() => choose('exportPath')}>Browse &rarr;</button></div></div>
        </>}
        {settingsTab === 'about' && <><h2 className="settings-section-title">About Vapormint</h2>
          <p className="settings-about-text">Version {appVersion} &middot; Local video processing with VapourSynth and FFmpeg.</p>
          <button className="ghost" onClick={() => void window.cuttingFloor.checkForUpdates().then((info) => { if (info.status === 'current') onNotice(info.message); }).catch(onError)}>Check for updates</button>
          <div className="settings-runtime">{tools.map(([name, ok, version]) => { const updatable = name === 'yt-dlp' && toolUpdates?.find((t) => t.name === 'yt-dlp')?.updateAvailable; return <div key={name}><i className={ok ? 'ok' : 'missing'} /><span>{name}</span>{version && ok ? <em className="tool-version" title={version}>{version}</em> : null}<b>{ok ? 'READY' : 'MISSING'}</b>{updatable && <button className="ghost tool-update-btn" disabled={!!toolUpdating} onClick={() => void updateTool('yt-dlp')}>{toolUpdating === 'yt-dlp' ? 'Updating…' : 'Update'}</button>}</div>; })}</div>
          <button className="ghost" disabled={toolChecking} onClick={() => void checkTools()}>{toolChecking ? 'Checking…' : 'Check for tool updates'}</button>
          {toolUpdates && !toolUpdates.some((t) => t.updateAvailable || t.checkFailed) && <small style={{ color: 'var(--muted)', marginLeft: 8 }}>Checked tools are up to date.</small>}
          {toolUpdates?.filter((t) => t.checkFailed).map((t) => <small key={t.name} role="alert">{t.name}: {t.note}</small>)}
          {navigator.userAgent.includes('Macintosh') && <p className="settings-desc">yt-dlp can update separately. FFmpeg, FFprobe and VapourSynth update with Vapormint.</p>}
          {runtime.error && <div className="runtime-error" role="alert"><b>Pipeline check details</b><p>{runtime.error}</p><button className="ghost" onClick={() => void copyDiagnostics()}>Copy diagnostics</button></div>}
        </>}
      </div>
      <aside className="settings-sidebar">
        <div className="settings-preview">{previewSource?.thumbnailUrl ? <img src={previewSource.thumbnailUrl} alt="" /> : <span style={{ display: 'grid', placeItems: 'center', height: '100%', color: 'var(--line-strong)' }}>No preview</span>}</div>
        <button className="settings-local-badge" onClick={() => setLegal('privacy')}>Local by design<small>Your videos never leave this computer. Read the privacy note.</small></button>
        <details className="settings-pipeline" open={!tools.every(([, ok]) => ok)}><summary><h3>Pipeline status</h3><span>{tools.every(([, ok]) => ok) ? '✓ All tools ready' : 'Some tools are missing'}</span></summary>
          <div className="settings-runtime">{tools.map(([name, ok]) => <div key={name}><span>{name}</span><b className={ok ? '' : 'missing'}>{ok ? 'Ready' : 'Missing'}</b></div>)}</div></details>
      </aside>
    </div>
    <footer className="settings-footer"><div className="settings-footer-links"><button onClick={() => setLegal('privacy')}>Privacy</button><button onClick={() => setLegal('terms')}>Terms</button><button onClick={() => setLegal('licenses')}>Licenses</button></div><span>Vapormint {appVersion}</span></footer>
    {legal && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLegal(undefined); }}><section className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="legal-title"><span className="eyebrow">VAPORMINT</span><h2 id="legal-title">{legalCopy[legal][0]}</h2><p>{legalCopy[legal][1]}</p><div className="dialog-actions"><button className="primary" onClick={() => setLegal(undefined)}>Close</button></div></section></div>}
  </section>;
}

function CropField({ label, value, onChange }: { label: string; value: number; onChange(value: number): void }) {
  return <label><span>{label} · {Math.round(value * 100)}%</span><input type="range" min="0" max="0.8" step="0.001" value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function CropMask({ recipe, source, onChange }: { recipe: ClipRecipe; source: StudioSource; onChange(recipe: ClipRecipe): void }) {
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
    <button title="Drag inside the crop box to move it." className="crop-drag" aria-label="Move crop" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, recipe }; }} onPointerMove={(event) => { if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return; const bounds = event.currentTarget.closest('.crop-preview')!.getBoundingClientRect(); onChange(moveCrop(drag.current.recipe, (event.clientX - drag.current.x) / bounds.width, (event.clientY - drag.current.y) / bounds.height)); }} />
    {handles.map(([position, edges]) => <button title="Drag to resize; the selected composition ratio stays locked." key={position} aria-label={`Resize crop ${position}`} className={`crop-handle ${position}`} onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={(event) => move(event, edges)} />)}
  </div>;
}

function NumberInput({ label, value, onChange }: { label: string; value: number | ''; onChange(value: number): void }) {
  return <label className="number-input"><span>{label}</span><input type="number" min="1" value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function Field({ label, tuned, children }: React.PropsWithChildren<{ label: string; tuned?: boolean | 'size' }>) {
  return <label className="field"><span>{label}{tuned === 'size' ? <em className="tuned-mark" title="Your Tumblr size switched this to Debilinear, the downscale gif makers use. Change it and this tag goes away.">AUTO · SIZE</em> : tuned && <TunedMark />}</span>{children}</label>;
}

function TunedMark() {
  return <em className="tuned-mark" title="Self-tune set this. The reason is in the self-tune result above. Change it and this tag goes away.">AUTO</em>;
}

function InfoTip({ children }: React.PropsWithChildren) {
  return <p className="info-tip"><span aria-hidden="true">ⓘ</span>{children}</p>;
}

function EmptyPage({ title, body, action, onAction }: { title: string; body: string; action: string; onAction?(): void }) {
  return <section className="empty-page"><div className="empty-symbol" aria-hidden="true">◇</div><h1>{title}</h1><p>{body}</p>{onAction && <button className="primary" onClick={onAction}>{action}</button>}<Steps /></section>;
}



