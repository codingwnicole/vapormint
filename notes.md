## What's new in Vapormint 2.3.9

- Fixed the Home screen layout jump when switching clips.
- Fresh installs no longer automatically import old Cutting Floor projects.
- Imports are faster. Supported codecs are remuxed without re-encoding, and source indexing runs in the background.
- Capped VapourSynth's cache memory to reduce memory use during processing.
- Mint is now the default theme. The Process screen has three panes for the clip list, preview, and recipe controls.
- Compare the original and processed versions of the same frame using your current recipe.
- Self-tune analyzes queued clips in the background and adjusts its recommendations when you choose a Tumblr output size.

## What's new in Vapormint 2.3.12

- Seamless auto-update: the update banner shows a download progress bar. No more modal restart dialogs. A "Restart to update" button appears when the update is ready.
- A changelog popup on first launch after an update lists what's new (one entry per version).
- Tracks the last version you saw in preferences, and fetches release notes from GitHub during the update check.

## Known issues / upcoming fixes

- Self-tune is hidden behind Expert mode on the Process screen. It should be visible to all users.
- Source guidance column scaling is off (rigid 112px first column in guidance cards).
- The Expert panel needs a rework to separate always-visible self-tune from expert-only manual controls.
- Source guidance says "leave cadence processing off until moving edges confirm...", but the self-tune preview loop actually measures comb pixels. The wording may be inaccurate.
