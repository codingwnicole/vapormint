# Vapormint feature map

Snapshot of what the app does, where each piece lives, and what was checked. Source of truth is the code; line numbers are approximate.

## Screens (`src/App.tsx`)

| Screen | Nav | What it does |
|---|---|---|
| Welcome guide | first run, or Settings → Appearance | 4-step modal intro. Escape or Skip closes it and marks onboarding done. |
| Home | Home | Project hero, Add season folder, Add video files, Watch folder, New project, paste a public link to download, Continue editing, Recent projects (open, rename, delete). |
| Find moments | Find moments | Video player with frame stepping, ±1 s, speed 1/2/3×, mute, scrub. Mark start/end (I / O), Add clip (Enter), then Review clip opens the selected range. The default view guides the next marking step. Source picker, Analysis popover, Reanalyze, Mark reviewed, Add source. "The selects" queue with filter, Join touching, Reset exported, Clear ready, per-clip remove, Export ready clips (batch export). |
| Process clips | Process clips | Clip playback loop, crop box (drag and resize, composition ratio), Compare this frame (real VapourSynth still with before/after split), export format and size in the default view. Expert mode reveals the manual recipe (cadence, look, denoise, sharpen, deband, reverse, fade, PNG frames, .vpy save), source guidance, self-tune details, Re-tune, and Apply recipe to other clips. Both modes offer Export clip, Choose folder, render receipts, and the clip rail with reorder and remove. |
| Settings | Settings | General (project name, watched folders, read only). Appearance (theme, palette, expert mode, welcome guide). Folders (library, source masters, exports). About (version, tool status, tool updates, update check, diagnostics copy). |

Global chrome: titlebar with nav, project name, Dark/Light toggle, New project. Update banner. Status bar with save state. Global task pill (import, reanalyze, download) with Stop safely. Notice toast with Undo for destructive list edits.

Keyboard: Find: Space, ←/→ frame, Shift+←/→ second, I, O, Enter, Ctrl+←/→ source, Ctrl+↑/↓ clip. Process: Space plays the clip.

## Main process and IPC (`src/main.ts`, `src/preload.ts`)

| Area | Channels | Notes |
|---|---|---|
| Workspace and projects | `workspace:load`, `project:create/open/rename/delete`, `session:save`, `reel:clips` | Projects live at `<libraryPath>/<id>/session.json`. `normalizeSession` fills defaults for old data. |
| Import | `source:import` (files, season, watch), `source:reanalyze`, `source:download` | Imports run `prepareSource` (ffprobe, playback copy, thumbnail, background VapourSynth index). Download uses yt-dlp, with optional browser cookies. |
| Watch folders | `watch:sources` event | Debounced rescan; a folder cannot be scanned twice at once. |
| Export | `export:start`, `export:progress`, `receipt:read`, `task:cancel` | `processClip` through VapourSynth. Writes a receipt JSON beside each master. |
| Preview and tune | `previewTune`, `previewTuneProgress`, `tune:cancel`, `still:render` | Self-tune loop renders short previews. Stills are cleaned up. Separate abort controllers keep tune, still, and export from cancelling each other. |
| Preferences | `preferences:save`, `location:choose`, `library:change`, `runtime:status` | |
| Tools | `tools:check`, `tools:update` | yt-dlp update (validated origin, hash, version). Mac tool updates too. |
| App update | `update:check`, `update:apply`, `update:progress` | GitHub Releases, platform/arch-specific asset. |
| Media protocol | `local-media://` | Byte-range streaming for video. Only media extensions are served. |

Media pipeline (`src/media.ts`): ffmpeg/ffprobe for probing and playback copies, VapourSynth (`vspipe`, BestSource, BM3D, CAS, MVTools, QTGMC/Bwdif, Debilinear) for processing, ffmpeg for muxing. Outputs: MP4 H.264, ProRes 422 or 4444 MOV, PNG frames, .vpy script, receipt JSON.

Pure logic (`src/shared.ts`): recipe defaults, source guidance text, self-tune rules (`previewSettingsForEvidence`, `runPreviewLoop`), crop math, clip join, output dimensions, byte ranges, receipts. Covered by `src/domain.selftest.mts`.

## Data layout

- Preferences: `<userData>/preferences.json`.
- Library: `preferences.libraryPath` (default `Documents/Vapormint/Projects`).
- Downloaded masters and finished clips: `Videos/Vapormint/...` by default.

## Responsive status

Window minimum is 960×620 (`createWindow`). Breakpoints in `styles.css`: 1150, 1050, 1000, 920, 820, 700 px, plus max-height 700.

Checked by screenshot (Playwright attached to the dev build, see Verification):

| Size | Home | Find | Process | Settings |
|---|---|---|---|---|
| 960×620 (min) | ok | ok, queue collapses | ok, recipe stacks and scrolls | not captured |
| 1024×700 | not captured | not captured | ok after fix | not captured |
| 1280×800 | ok | ok | ok after fix | ok |
| 1536×864 | ok, recent projects below fold | ok | not captured | not captured |
| 1920×1080 | not captured | not captured | ok after fix | not captured |
| 2560×1440 | not captured | scales up, queue rail fixed width (works, text small) | not captured | not captured |

## Verification done

- `npm run typecheck`: pass.
- `npm run check` (domain self-test, runtime lock): pass.
- `npm run check:mac` (mac migration, update, tool updater self-tests): pass.
- Real UI run in dev mode, isolated profile, generated 30 s test clip: Home, Find, Process, Settings render; source auto-analysis runs; Process export through VapourSynth produced a valid 1280×720 ProRes 422 MOV of 6.000 s plus PNG frames; dev-server log clean.

## Bugs fixed in this pass

1. **Whole window goes black on Process clips** when a clip's recipe has no `aspectPreset`. `normalizeSession` wrote `undefined` over the default, and `aspectRatio()` crashed. Fixed in `src/main.ts` (falls back to the default preset).
2. **Any render error blanked the entire app** because there was no error boundary. Added `ScreenBoundary` in `src/App.tsx`: the failing screen shows a recovery panel with Back to Home, and the rest of the window stays up.
3. **Continue editing** on Home always opened the first source. It now opens the active source.
4. **Process title overflowed its header bar** at all sizes (baseline alignment with a fixed 56 px line-height). Header is now a fixed 56 px, centered.
5. **"Play clip" button wrapped** and its Space hint overlapped the label at ~1024 px. Fixed with nowrap and inline layout.

Uncommitted changes from before this pass (stale-project guards, still-render cleanup, safer `local-media` handling, watch-folder rescan guard, and the log formatter) were kept as they were.

## Guided workflow

- Find moments provides contextual guidance for marking and adding a clip. Review clip opens it in Process clips.
- Process clips keeps framing, export format and size, destination, and export progress in the default view. Expert mode can be toggled from Process clips or Settings → Appearance and is saved in preferences.
- The welcome guide uses the same labels as the workflow.
- Windows Electron renderer smoke checks at 960×620 and 1280×800 exercised marking, review, Expert mode, undo, and Light theme using a fixture workspace.

- The Windows Electron integration run drove file, season, and watched-folder imports through the real preload and main process, with fixture paths supplied for the native folder and file pickers. It detected a later watched-folder addition, restored a removed clip with Undo, switched to Light, and exported two clips through VapourSynth with MOV masters, PNG frames, scripts, and receipts. A public MP4 link downloaded and imported through the bundled yt-dlp.

## Remaining verification

- A native macOS run is still pending. The macOS-related self-tests ran on Windows.

## Closed after the first map

- Watched folders can be removed in Settings → General. Saving the session drops the watcher.
- Titlebar button says New project. The project dialog closes on backdrop click.
- Privacy, Terms, and Licenses open a dialog instead of a toast.
- Titlebar nav no longer uses `overflow: hidden`; the project name shrinks first.
- Under 1000 px, Find stacks the queue under the player, and Process puts the clip rail in a short band above the recipe.
- `normalizeRecipe` / `normalizeSession` fill missing or unknown recipe and source fields. Covered by the legacy-session self-test.
