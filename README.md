<div align="center">

<img src="assets/icon-256.png" width="112" height="112" alt="Vapormint icon" />

# Vapormint

**VapourSynth, made easy.**<br/>
Turn long videos into gif-ready clips and PNG frames.

[![Latest release](https://img.shields.io/github/v/release/codingwnicole/vapormint?label=latest&style=flat-square&labelColor=12170f&color=7fb55a)](https://github.com/codingwnicole/vapormint/releases/latest)
![Windows, macOS and Linux](https://img.shields.io/badge/runs_on-Windows_·_macOS_·_Linux-7fb55a?style=flat-square&labelColor=12170f)
[![License: GPL-2.0-or-later](https://img.shields.io/badge/license-GPL--2.0--or--later-7fb55a?style=flat-square&labelColor=12170f)](#license)

[**Download**](https://github.com/codingwnicole/vapormint/releases/latest) · [Install](#install) · [How it works](#how-it-works) · [Self-tune](#self-tune) · [Shortcuts](#shortcuts) · [Build](#build-from-source)

<br/>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/home-light.webp" />
  <img src="docs/readme/home-dark.webp" alt="Vapormint's Home screen, with a project called Night Shoots, its clip counts, and cards for downloading, adding and watching videos" />
</picture>

</div>

<br/>

Vapormint is a desktop app for gif makers. Give it an episode, a concert recording or a video link, mark the moments you want, and it cleans up, crops and exports each one through VapourSynth. You don't write a script or hunt for plugins, because Python, FFmpeg, yt-dlp and VapourSynth all come inside the app.

Processing happens on your computer, and your original videos are never changed.

## How it works

### 1. Find the moment

Play or scrub through the video. Press <kbd>I</kbd> where the clip starts, <kbd>O</kbd> where it ends, and <kbd>Enter</kbd> to keep it. You can add single files, a whole folder, a public link, or a watched folder that picks up new videos by itself.

<img src="docs/readme/find.webp" alt="The Find moments screen, with a video player, a waveform timeline with a marked range, and the list of clips" />

### 2. Frame it

Pick a gif size and drag the crop box where you want it. The Tumblr sizes are built in:

| Layout | Sizes |
|:--|:--|
| One column | 540×304, 540×540, 540×675, 540×810 |
| Two columns | 268×151, 268×268, 268×350, 268×400 |
| Three columns | 177×100, 177×177, 177×250 |
| Roleplay and icons | 268×150, 250×250, 100×100 |

You can also crop freely or type your own ratio. **Compare this frame** renders the frame you're on through the real recipe, with a slider to check it against the original.

<img src="docs/readme/process.webp" alt="The Process clips screen, with a crop box over the video, framing controls, and the settings self-tune chose" />

### 3. Export

Export one clip, or all of them in one go.

| Format | Good for |
|:--|:--|
| **ProRes 422 HQ** (`.mov`) | Opening in Photoshop. This is the default. |
| **ProRes 4444** (`.mov`) | Keeping every color detail, at a much larger file size |
| **H.264** (`.mp4`) | Sharing, or gif makers that take MP4 |

Any export can also save its frames as PNGs and its VapourSynth script as a `.vpy` file.

## Self-tune

Every new clip gets its cleanup settings automatically. Vapormint test-renders a short piece of the clip, measures the pixels, and adjusts the recipe until the preview comes out clean or stops improving.

| What it finds | What it does |
|:--|:--|
| Combing on moving edges | Deinterlaces with QTGMC |
| Film pulldown (telecine) | Restores the original frames with inverse telecine |
| Grain and noise | Denoises with BM3D, harder on grainier video |
| Banding in skies and shadows | Debands |
| HDR color | Converts to SDR |

It finishes with a light CAS sharpen, gentler at the small gif sizes. The result is listed in plain words on the clip, and you can change any of it. **Expert mode** opens the manual controls, including restoration, frame rate, color, rotation and field order, along with the measurements behind each suggestion.

## Install

Get the file for your system from the [**latest release**](https://github.com/codingwnicole/vapormint/releases/latest). The builds aren't signed by Microsoft or Apple, so your computer will probably warn you the first time.

<details open>
<summary><b>Windows</b> · 10 (22H2) or 11, 64-bit</summary>
<br/>

1. Download and run `VapormintSetup.exe`.
2. If you see "Windows protected your PC", choose **More info**, then **Run anyway**.

</details>

<details>
<summary><b>macOS</b> · 15 or later, Apple silicon (M1 and up)</summary>
<br/>

1. Download the `.dmg`, open it, and drag Vapormint into Applications.
2. Open Vapormint. If macOS can't verify it, go to **System Settings → Privacy & Security** and choose **Open Anyway**.
3. If macOS says the app is damaged, run this once in Terminal and open it again:

   ```bash
   sudo xattr -cr /Applications/Vapormint.app
   ```

Projects from the older LQ's Cutting Floor Mac app are copied in on first launch. The originals stay where they are.

</details>

<details>
<summary><b>Linux</b> · Arch, CachyOS, Manjaro and other Arch-based distros, x86_64</summary>
<br/>

1. Download the `.pkg.tar.zst` file. If the latest release doesn't have one, use the newest [release](https://github.com/codingwnicole/vapormint/releases) that does.
2. Install it from the folder you saved it in:

   ```bash
   sudo pacman -U vapormint-bin-*-x86_64.pkg.tar.zst
   ```

3. Open Vapormint from your app menu, or run `vapormint`.

To update, install the newer package the same way. To remove it, run `sudo pacman -R vapormint-bin`.

</details>

You'll want at least 8 GB of RAM, and 16 GB or more is better for HD and 4K. You don't need a graphics card for processing. Vapormint checks for new versions when it opens.

## Shortcuts

These work in Find moments. <kbd>Space</kbd> also plays the clip in Process clips.

| Key | Action |
|:--|:--|
| <kbd>Space</kbd> | Play or pause |
| <kbd>←</kbd> <kbd>→</kbd> | One frame back or forward |
| <kbd>Shift</kbd> + <kbd>←</kbd> <kbd>→</kbd> | One second back or forward |
| <kbd>I</kbd> / <kbd>O</kbd> | Mark the start / end |
| <kbd>Enter</kbd> | Add the marked clip |
| <kbd>Ctrl</kbd> + <kbd>←</kbd> <kbd>→</kbd> | Previous or next video |
| <kbd>Ctrl</kbd> + <kbd>↑</kbd> <kbd>↓</kbd> | Previous or next clip |

## Good to know

<details>
<summary><b>Where are my files?</b></summary>
<br/>

Projects save themselves to `Documents/Vapormint/Projects`. Downloads and finished clips go to a `Vapormint` folder inside your Videos folder (Movies on a Mac). You can change all three in Settings.

</details>

<details>
<summary><b>YouTube says to sign in to confirm I'm not a bot</b></summary>
<br/>

Try the download again and choose a browser where you're signed in to YouTube. Vapormint doesn't store your cookies; yt-dlp reads them for that one download. If the browser's sign-in can't be read, close the browser completely first.

</details>

<details>
<summary><b>Exporting is slow</b></summary>
<br/>

VapourSynth runs on your processor, and 4K video, QTGMC, BM3D and 60 fps motion are the heaviest parts. The first export of a new video may also wait for its index to finish.

</details>

<details>
<summary><b>Something broke</b></summary>
<br/>

[Open an issue](https://github.com/codingwnicole/vapormint/issues) with your Vapormint version, the kind of video, and the full error message. If Settings shows a problem with the video tools, use **Copy diagnostics** there and paste that in too.

</details>

## Build from source

You need Node.js 22 or newer.

```bash
git clone https://github.com/codingwnicole/vapormint.git
cd vapormint
npm ci
npm run typecheck
npm run check
```

The video tools aren't stored in git, so put them together once for your system before you package the app:

| System | Assemble the tools | Build the app |
|:--|:--|:--|
| Windows | `node scripts/build-runtime.cjs --build` | `npm run make` |
| macOS | See [README_MAC.txt](README_MAC.txt) | `npm run make` |
| Linux | `sh scripts/build-linux-runtime.sh` | `npm run package`, then `makepkg -f` in `packaging/arch` |

Vapormint is built with Electron, React and TypeScript. The interface is in `src/App.tsx`, the recipe and self-tune rules are in `src/shared.ts`, and the VapourSynth and FFmpeg pipeline is in `src/media.ts`. The [feature map](docs/feature-map.md) covers the rest, and [the changelog](CHANGELOG.md) lists what's new.

## Thanks

Vapormint stands on [VapourSynth](https://www.vapoursynth.com/), [FFmpeg](https://ffmpeg.org/), [yt-dlp](https://github.com/yt-dlp/yt-dlp) and the people who write VapourSynth plugins. Its defaults come from the tutorials gif makers have shared over the years.

## License

Copyright (C) 2026 E Nicole

Vapormint is free software. You can use, share and change it under the [GNU General Public License](LICENSE), version 2 or (at your option) any later version. If you share a changed version, you must share its source code under the same license. It comes with no warranty.

The bundled tools keep their own licenses, listed with source links in [licenses](licenses/README.md).
