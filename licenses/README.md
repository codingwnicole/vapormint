# Third-party software in Vapormint

Vapormint's own code is under the [GNU General Public License](../LICENSE), version 2 or later. It runs the tools below as separate programs. They keep their own licenses, and their source code is at the links. Source archives for the GPL and LGPL tools are also attached to the [2.5.0 release](https://github.com/codingwnicole/vapormint/releases/tag/v2.5.0).

| Software | License | Source |
|:--|:--|:--|
| FFmpeg and FFprobe, Windows (n9.0.1-29-gad500d59cb) | GPL 3 or later | [FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/ad500d59cb), [build scripts and libraries](https://github.com/BtbN/FFmpeg-Builds) |
| FFmpeg and FFprobe, Linux (n9.0.2-982-g836df4e858) | GPL 3 or later | [FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/836df4e858), [build scripts and libraries](https://github.com/BtbN/FFmpeg-Builds) |
| FFmpeg and FFprobe, Mac (9.0.1) | GPL 3 or later | [FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/n9.0.1), [build scripts and libraries](https://git.martin-riedl.de/ffmpeg/build-script) |
| yt-dlp 2026.08.19 | GPL 3 or later as a packaged program; yt-dlp's own code is Unlicense | [yt-dlp](https://github.com/yt-dlp/yt-dlp/tree/2026.08.19), and the projects in `yt-dlp-third-party.txt` |
| MVTools 29 | GPL 2 | [vapoursynth-mvtools](https://github.com/dubhatervapoursynth/vapoursynth-mvtools/tree/v29) |
| MVUtensils 8 | GPL 2 | [mvutensils](https://github.com/myrsloik/mvutensils/tree/v8) |
| ZNEDI3 3.3 | GPL 2 | [znedi3](https://github.com/sekrit-twc/znedi3/tree/r3.3) |
| FFTW, inside MVTools, MVUtensils and BM3D | GPL 2 or later | [fftw3](https://github.com/FFTW/fftw3) |
| BestSource | MIT, but it contains FFmpeg libraries built under GPL 3 or later | [bestsource](https://github.com/vapoursynth/bestsource), [FFmpeg](https://github.com/FFmpeg/FFmpeg) |
| VapourSynth (R79; R80 on Mac) | LGPL 2.1 or later | [vapoursynth](https://github.com/vapoursynth/vapoursynth) |
| AKARIN 1.5.0 | LGPL 3 | [akarin-vapoursynth-plugin](https://github.com/Jaded-Encoding-Thaumaturgy/akarin-vapoursynth-plugin) |
| Bwdif 5.1 | LGPL 3 or later | [VapourSynth-Bwdif](https://github.com/HomeOfVapourSynthEvolution/VapourSynth-Bwdif) |
| Resize2 0.5.1 | LGPL 2.1 | [vapoursynth-resize2](https://github.com/Jaded-Encoding-Thaumaturgy/vapoursynth-resize2) |
| VIVTC 2.0 | LGPL 2.1 or later | [vivtc](https://github.com/vapoursynth/vivtc) |
| Other VapourSynth plugins, Python and its packages | MIT, BSD, PSF and similar | In each package's `.dist-info` folder |
| Electron, React and other npm packages | MIT, Apache 2.0 | `npm-packages.txt` |
| IBM Plex Mono, Schibsted Grotesk | SIL Open Font License 1.1 | `font-*.txt` |

License texts that aren't in this folder are inside the app's `runtime` folder, next to each tool. Electron's Chromium notices are in `LICENSES.chromium.html`.
