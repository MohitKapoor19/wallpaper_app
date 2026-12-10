<img src="assets/icon.svg" width="64" height="64" alt="">

# Lumen — live wallpapers for Windows

Lumen plays animated HTML/WebGL (or video) wallpapers **behind your desktop icons**,
on every monitor. It lives in the system tray.

## Wallpapers

25 built-in wallpapers: real-time shaders that follow your cursor with a little parallax, photo composites, and seamless video loops.

| | |
| --- | --- |
| **Aurora Lake** | northern lights over a mountain lake, Milky Way, shooting stars |
| **Neon Horizon** | synthwave sunset over a scrolling neon grid |
| **Golden Sea** | sunset ocean with real reflections, sun glitter, clouds and birds |
| **Rainy Night** | raindrops sliding down a window over blurred city lights |
| **Firefly Forest** | misty moonlit pine forest with blinking fireflies |
| **Liquid Glow** | slow glowing liquid colour (lightest on battery) |
| **Nebula Drift** | turning nebula, twinkling stars and a ringed planet |
| **Baku · RB19 / W11 — Real** | real photo of the 2023 RB19 or 2020 W11 in front of the real Flame Towers: lens blur, scrolling tarmac, spinning wheels, heat haze, sparks |
| **Spa · W11 / RB19 — Real** | the same cars in front of the real Eau Rouge / Raidillon |
| **Pillars of Creation** | the James Webb image of the Eagle Nebula, with depth parallax, drifting star layers and glowing gas |
| **Mercedes · Neon / Red Bull · Night — Video** | 4K rendered F1 clips cut into seamless 1440p loops |
| **Ferrari 488 Pista · Night — Video** | supercar on a rain-soaked road at night |
| **Cats — Video** | Sleeping Cat · Winter Window, Black Cat · Rainy Night, Kittens · Grooming, Calico Cat · Slow Motion |
| **Anime — Video** | Neon Street, Rainy Balcony, Sakura Moon, Pink Sky City (original anime-style loops) |
| **Your Video / GIF** | loop any MP4, WebM or GIF from your PC |

### Import your own clips

*Settings → Import folder of videos / GIFs…* turns every clip in a folder (and its sub-folders) into its own
wallpaper card, named after the file and grouped by sub-folder. Lumen saves a poster for each, and clips whose last
frame doesn't match the first get a short crossfade so the loop doesn't jump. Clips are copied into
`%APPDATA%\Lumen\wallpapers` on your PC only; hover a card and click **×** to remove one (your original file
stays). Importing the same folder again only adds new files. Use clips you have the rights to.

## Download (for friends)

Grab **`Lumen-Setup-x.y.z.exe`** from the [latest release](https://github.com/MohitKapoor19/wallpaper_app/releases/latest)
and run it. It installs for your user only (no admin), adds Start Menu / Desktop shortcuts and can start with Windows.
Windows SmartScreen may say "Windows protected your PC" because the installer isn't code-signed:
click **More info → Run anyway**. Uninstall from *Settings → Apps*.

Then click the Lumen tray icon to pick a wallpaper.

## Build from source

```sh
npm install
npm run install-app
```

Builds `Lumen.exe` from the local Electron (no download), installs it to
`%LOCALAPPDATA%\Programs\Lumen`, adds Desktop + Start Menu shortcuts, sets Windows to run it
on the power-saving GPU, turns on *Start with Windows* and launches it.
For development, use `npm start`. `npm run setup` builds the installer `dist/Lumen-Setup-<version>.exe`.

## Battery

- **On battery → Saver** (default): 30 fps and lower render resolution, applied instantly when you unplug.
  *Pause* stops it entirely on battery.
- **Auto-pause**: stops on a monitor covered by a maximized or fullscreen app.
- **Idle pause**: stops after 10 min without input (3 min on battery), and while locked.
- Paused wallpapers stop their render loop completely; settings previews animate only on hover.
- Soft wallpapers (Liquid Glow) render at low resolution, which looks the same and costs far less.

## Using it

- **Tray icon**: click to open settings, right-click to switch wallpaper, pause or quit.
- **Settings**: wallpaper gallery, frame rate (30/60/120), quality (Eco/Balanced/Sharp),
  battery behaviour, start with Windows, video wallpapers.

## Make your own wallpaper

Create a folder in your wallpapers directory (*Settings → Open my wallpapers folder*, i.e.
`%APPDATA%\Lumen\wallpapers\<name>\`) with:

- `index.html`: any web page; canvas, WebGL, CSS animation, whatever you like
- `wallpaper.json` (optional): `{ "name": "...", "description": "..." }`

Your page receives these via `window.addEventListener('message', ...)`:

| message | meaning |
| --- | --- |
| `{ type: 'wallpaper:state', playing }` | pause / resume your animation |
| `{ type: 'wallpaper:cursor', x, y }` | cursor position on this monitor, 0..1 |

Query params `?fps=&quality=` carry the user's settings, and `{ type: 'wallpaper:settings', fps, quality }`
updates them live. The easiest route is the shared runtime: write only a fragment shader and call
`Lumen.shader({ frag })` from `wallpapers/_lib/lumen.js`, as every built-in wallpaper does.

## How it works

`src/desktop.js` uses Win32 (via [koffi](https://koffi.dev)) to re-parent each wallpaper
window into Explorer's desktop. It supports both the classic `WorkerW` layout and the
Windows 11 24H2+ layout, where the window goes inside `Progman` between the icon view
(`SHELLDLL_DefView`) and `WorkerW`. When Lumen quits, it makes Explorer redraw your normal wallpaper.

`npx electron tools/snapshot.js aurora out.png 1600 1000` renders a wallpaper to a PNG.

## Credits

Every wallpaper's `wallpaper.json` lists its sources and licences.

- *Real* F1 wallpapers: photos from Wikimedia Commons (CC BY-SA 4.0 / CC0). The cars were cut out with BiRefNet (MIT) and composited.
- *Pillars of Creation*: NASA, ESA, CSA, STScI; image processing by Joseph DePasquale, Anton M. Koekemoer and Alyssa Pagan (STScI). Public domain.
- *Video* wallpapers: Creative Commons Attribution (CC BY) clips from YouTube, trimmed to one loop cycle and re-encoded:
  - Mercedes · Neon: BFAC Film and Music
  - Red Bull · Night and Ferrari 488: Mr. Majestic
  - Sleeping Cat: Animated Background Loops
  - Kittens and Calico Cat: 4K Free - No Copyright
  - Black Cat and the four Anime loops: Free Dream Vault
