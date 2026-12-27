# First run: one video in, one clip out

Walkthrough of the first-time path for someone with a single video file. Each step is checked against the code (file and line are approximate). "Stall" marks a place a newcomer is likely to get stuck.

## Steps

1. **Launch.** The welcome guide opens automatically because `onboardingComplete` is false (`src/App.tsx:161`). Four steps: welcome, find, check framing, export.
2. **Close the guide.** Escape or Skip marks onboarding done. It can be reopened from Settings → Appearance. The guide's own text says "Import a file, a folder, or a link," but the guide never says where to click for that.
3. **Home.** Buttons: Add season folder, Add video files, Watch folder, New project, plus a public-link field. The cue for a single file is "Add video files" only by convention. Nothing on the page ranks the options. **Stall:** choosing between five entry points with no guidance.
4. **Import.** Pick the file. `prepareSource` probes it, makes a playback copy if needed, and indexes it in the background. The status line shows progress. **Stall (minor):** a background index is still running while the user is already trying to play.
5. **Find moments.** Empty state if no source: "No videos in this project yet", with an Add video files button. With a source: play, then I (mark start), O (mark end), Enter (add clip). The guide line under the player updates with each step (`markHelp`, `src/App.tsx` ~936). **Stall:** "source," "queue," "selects," and "Join touching" are used without definitions. The shortcut line is small and unlabeled.
6. **Add more clips (optional).** Queue appears as "The selects." Empty state: "Mark a start and end, then add the clip." Fine.
7. **Process clips.** Opened with Review clip, or from the queue. Default view: framing, format and size, export. Self-tune runs in the background and disables the export button with "Self-tuning…" until it finishes. **Stall:** the button is greyed out for a while with no explanation beyond the label. The "Preparing automatic settings" line is only shown in the default view and says "You can export when this finishes," which is useful.
8. **Export clip.** Button label is "Export clip →" (`src/App.tsx` ~1215). Destination is shown as EXPORT LOCATION with a Choose folder control. Progress and Stop safely appear during export. A Receipt button appears afterwards.
   - **Stall (important):** Nothing checks VapourSynth or ffmpeg before this step. Tool status is only checked in Settings (`src/App.tsx:155`, comment: "Only Settings shows the tool check"). If a tool is missing, the failure appears only after clicking Export, and the error text is technical.
9. **Finish.** Output path and receipt are shown. The queue marks the clip as exported.

## Where a newcomer is most likely to stop

| # | Where | What goes wrong | Smallest fix to consider |
|---|---|---|---|
| 1 | Home | Five entry points, no hint which to use for one file | Single primary action for a first project ("Add a video"), other options under a disclosure |
| 2 | Find moments | Jargon: source, queue, selects, Join touching, Reset exported | Plain labels or a one-line tooltip per control. Rename "The selects" to "Clips" in the default view |
| 3 | Find moments | Shortcut line is the only key help | Show I/O/Enter as labeled buttons (already true) and move the shortcut line into the guide text |
| 4 | Process clips | Export button disabled during self-tune with no reason beyond the label | Keep the label, and add a visible status line under the button in the default view |
| 5 | Export | Missing tools discovered on click | Run the runtime check once after import, and show a one-line warning on Process if anything is missing |
| 6 | Find moments | "Analyze N empty sources" appears for people who never used the old Mac app | Hide that button unless the project came from an import that had empty sources |

## Not verified

- No one has run this path with a new user. The steps above come from reading code, not watching someone use it.
- Export with a missing tool was not run; step 8 is inferred from the code that gates the checks.
