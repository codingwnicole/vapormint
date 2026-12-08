# First-run fixes: status and plan

Follows `docs/first-run-walkthrough.md`. Nothing here is committed.

## Done: plain-language pass

Changed visible labels in `src/App.tsx` on the first-run path only. Settings, Expert mode, and receipt contents were left alone. `npm run typecheck` passes.

| Before | After | Where |
|---|---|---|
| Add season folder | Add a folder of videos | Home |
| Watch folder | Watch a folder | Home |
| SOURCE(S) · CLIPS | VIDEO(S) · CLIPS | Home |
| + Add source | + Add video | Find moments |
| Source (picker label) | Video | Find moments |
| Analysis | Video details | Find moments |
| The selects | Clips | Find moments queue |
| Ready (tab) | To export | Find moments queue |
| Join touching | Merge overlapping | Find moments queue |
| Reset exported | Unmark all exported | Find moments queue |
| Clear ready | Remove unfinished | Find moments queue |
| Export ready clips → | Export all clips → | Find moments |
| IN / OUT (timeline, shortcut line) | Start / End | Find moments |
| QUEUE (shortcut line) | ADD CLIP | Find moments |
| BATCH EXPORT | EXPORTING CLIPS | Find moments |
| Analyze N empty sources (Mac-migration wording) | Read details for N videos | Find moments |
| Self-tuning… (button) | Getting settings ready… | Process clips |
| Receipt | Export details | Process clips |
| EXPORT LOCATION | SAVE TO | Process clips |
| Ready (Process tab) | To export | Process clips |

Still technical on purpose: Expert mode controls, the receipt contents, and Settings.

## Next fixes, in order

1. **Check the tools after import, not only on Export.** This is the most important one. Reuse the existing `runtime` state and the `tools` list already built for Settings (`src/App.tsx` ~1246). After an import finishes, if any tool is missing, show one plain notice: "Some video tools are missing. Export won't work until they're installed. Open Settings → About." Files: `src/App.tsx`. Ceiling: one check per launch, cached. Verify: remove one tool from the runtime folder and confirm the notice appears after import.

2. **Make the first Home action obvious.** When there are no projects yet, show "Add a video" as the one main button and move the other four into a "More ways to add" disclosure. Returning users keep the current layout. Files: `src/App.tsx` (Home), `src/styles.css`. Verify at 960×620 and 1280×800 in light and dark.

3. **Say why Export is greyed out.** The default view already shows "Preparing automatic settings… You can export when this finishes." Check that it appears in every tuning case, and tighten the wording if needed. Mostly covered by the new button label. Files: `src/App.tsx`. Verify by starting an export with tuning in progress.

4. **Explain the rest of the Find shortcut line.** Lower priority. Add a one-line tooltip for each queue button (most already have one). Files: `src/App.tsx`.

## Not planned

- Renaming "source" everywhere (including Settings and the code). The domain glossary (`CONTEXT.md`) uses "Source" on purpose. Only the visible first-run copy changed.
- Touching the Mac-migration path beyond the wording change above.

## Done: fix 1 (tool check)

After the launch tool check finishes, `src/App.tsx` builds a `missingTools` list (FFmpeg, FFprobe, VSPipe, VapourSynth plugins; yt-dlp excluded). Import shows an alert notice if anything is missing. Process clips shows the same list above the export row. Nothing is disabled; export still runs and fails with its own error. Typecheck and `npm run check` pass. Not yet tested with a tool removed.

## Done: fix 4 (tooltips)

Added tooltips to Mark reviewed, + Add video, the queue tabs, each clip's remove button, and Export all clips in `src/App.tsx`. Typecheck passes.

## Decided

Fix 2 shows the simpler Home for everyone: "Add video files" is the main button, and the other ways to add sit under "More ways to add." Implemented in `src/App.tsx` (Home) and `src/styles.css`. Typecheck passes; not yet checked on screen.

## Test run (dev app, real library)

Driven over the Chrome DevTools protocol (`--remote-debugging-port=9222`). Screenshots were taken and read.

- **Home, 960×620 and 1280×800, dark and light:** main "Add video files" button shows first; "More ways to add" expands to folder, watch, new project, and the public-link field. No overlap or clipping seen. The 960 expanded grid wraps "Add a folder of videos" onto two lines, which is acceptable.
- **Missing-tool warning on Process clips:** with `vspipe.exe` moved aside, reloading showed "Export needs these tools, and they are missing: VSPipe, VapourSynth plugins…" above the export row. Export stayed enabled. Restoring the file cleared the warning.
- **Not tested:** the import notice. Import opens a native file dialog, which cannot be driven over DevTools, so the code path is checked by reading only.
- **Not tested:** fix 3 (the tuning message). It needs an export or tuning run in progress.
- **Viewport:** Electron does not expose window resizing over DevTools, so sizes were set by viewport emulation. CSS breakpoints follow the viewport, so the layout matches a real window of that size.
- **Pre-existing, not changed:** the status bar reads "1 sources" (no plural handling).
