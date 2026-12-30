# LQ’s Cutting Floor — Changelog

## 2.5.0 — December 29, 2026

### New look

- Smoked-glass design across the whole app, with four palettes: Sage, Amber, Coral and Ice. Your earlier palette choice carries over. Reduce transparency turns the glass solid.
- Find moments has a waveform timeline and a single transport line.
- Settings is one page instead of tabs.
- Small text is at least 12px everywhere.

### Easier to follow

- Home explains what the app makes and shows the three steps. A Help dialog lists the steps and keyboard shortcuts.
- Process clips explains formats, sizes and self-tune, and shows where exports are saved, with an Open folder button.
- Empty pages say what is missing and how to add it.
- Deleting a project asks first, inside the app.

## 2.3.9 — December 6, 2026

### Faster imports

- Videos whose codec already plays (H.264, VP9, AV1) but sit in another container, like .mkv downloads, are rewrapped into MP4 in seconds instead of re-encoded. If rewrapping fails, it falls back to the full playback copy.
- The VapourSynth index now builds in the background after a video is added, so the video is ready to watch and mark right away. The first export of that video waits for the index if it isn't done yet.
- The three sample scans, the pixel analysis and the thumbnail run at the same time instead of one after another.

## 2.3.8 — December 6, 2026

### Fixed

- Source analysis now samples 32 frames spread across the video. It was reading the opening frame 32 times, so banding, noise and interlace checks only saw the first frame.

### Faster

- Exports cap VapourSynth's frame cache at a quarter of your RAM (1–4 GB) and keep frames at 16-bit unless restoration is on, so low-memory PCs swap less.
- The home screen no longer waits for the tool check; Settings fills it in a moment later.
- Watching a source saves its progress every 10 seconds instead of several times a second, and saving no longer rewrites your preferences each time.

## 2.3.7 — December 6, 2026

### Fixed

- Home screen fits the window: all four actions and the link field are visible, and recent projects wrap instead of being cut off.
- Importing no longer decodes the whole video to build its index, so long files finish importing much faster. Stopping during indexing now cancels the import.
- Stop now cancels self-tune.
- Download progress updates while a public video downloads.
- Watch folders save into the current project library after the library is moved.
- A clip opened while another task runs now self-tunes when the task finishes.
- Tools no longer reports an ffmpeg update that can't be installed.
- Mac updater restores the app if the final swap fails.
- Video playback handles every byte range Chromium asks for.

### Changed

- Fonts are bundled, so the app looks the same offline and makes no font requests.
- Accessibility: stronger contrast on filled buttons, labelled source picker and project name, a visible focus ring on the link field, and larger click targets.
- Palettes renamed to Cinema red, Mint and Ocean blue. Saved choices carry over.
- diagnostics.log rotates at 5 MB.

## 2.3.6 — November 27, 2026

### Added

- **Linux (Arch / CachyOS) build.** A pacman package (`vapormint-bin-2.3.6-1-x86_64.pkg.tar.zst`) with the same fully bundled toolchain as Windows: Python 3.12, FFmpeg/FFprobe, yt-dlp, and VapourSynth R79 with every plugin, AKARIN and VSZip included.
- Check for updates recognizes Linux packages.

### Fixed

- Mac updater no longer fails with ENOTEMPTY when replacing the running app.
- Home screen: switching clips no longer jumps or flashes, and project thumbnails show again.

## 2.3.5 — November 24, 2026

### Fixed

- Exports no longer carry the source's chapter track or 5.1 audio (now stereo), both suspects for Photoshop refusing to open clips.
- Self-tune no longer overwrites recipe edits when you leave and return to Process clips, and Export waits until self-tune finishes.
- Self-tune judges interlacing, banding, noise, and softness independently instead of nearly always choosing denoise only; interlace detection now works on real footage.
- Rotation is applied in FFmpeg compatibility exports and self-tune previews.
- Batch export locks the workspace, keeps going past a failed clip, and can be stopped from Find moments.
- Receipts are named after the actual output file and appear after single exports; the Engine Policy menu shows the clip's real setting; cancelling no longer shows an error.
- Mac updater: a full disk can no longer crash the app, and a failed copy can no longer remove the installed app.

### Added

- Windows in-app updates: "Install update" downloads and installs the new version, then asks to restart.
- "✦ self-tune applied this" marks on settings self-tune turned on.
- Sources with an empty analysis (imported from the old Mac app) analyze themselves when opened, plus an "Analyze N empty sources" button.

## 0.3.24 — September 25, 2026

### Fixed

- YouTube’s “Sign in to confirm you’re not a bot” response no longer leaves the user at a raw yt-dlp error.
- Failed authenticated downloads reopen the download setup instead of creating duplicate projects.
- Browser-cookie extraction failures now produce clear recovery instructions.

### Added

- Optional browser sign-in for YouTube and other yt-dlp-supported sites using Edge, Chrome, Firefox, or Brave.
- Browser cookies are read directly by yt-dlp for the requested download; Cutting Floor does not save or export them.
- A Windows update helper that locates the standard installation, verifies the release checksum and version, updates in place, and reopens the app.

### Source guidance

- Analysis now samples multiple locations across a source instead of relying only on its opening seconds.
- Guidance distinguishes metadata from measured cadence, frame-timing, color, freeze, and decode evidence.
- Findings include confidence levels and playback checks.
- Suggested recipes no longer automatically enable denoise, sharpening, restoration, debanding, inverse telecine, or motion interpolation without sufficient evidence.
- Existing projects can reanalyze sources to generate the improved guidance.

### Notes

- Public downloads still depend on the source website and yt-dlp. Authentication, DRM, regional restrictions, expired browser sessions, or website changes can still prevent individual downloads.
- Existing projects, source files, settings, and completed exports are preserved during installation updates.

## 0.3.23 — September 23, 2026

- Introduced distributed source analysis and confidence-based processing guidance.
- Added timestamp-based variable-frame-rate clues and safer color/cadence recommendations.
- Changed new clip recipes to begin without automatic cleanup filters.

