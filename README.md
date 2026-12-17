# sprite-stacking

An agent skill that turns four pixel art views into fake-3D sprites you can spin. By Daniel White.

![MIT](https://img.shields.io/badge/licence-MIT-111?style=flat-square)
![Agent skill](https://img.shields.io/badge/agent-skill-111?style=flat-square)
![Python 3 + Pillow + NumPy](https://img.shields.io/badge/Python%203-Pillow%20%2B%20NumPy-111?style=flat-square)
![Works with](https://img.shields.io/badge/works%20with-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20Cursor%20%C2%B7%20OpenCode%20%C2%B7%20Gemini%20CLI%20%C2%B7%20Pi-111?style=flat-square)

![Six sprite-stacked assets spinning](media/showcase.gif)

## Install

```bash
npx skills add danielwh2/sprite-stacking
```

Installs to the current project. Add `-g` for every project, `-a claude-code` (or `codex`, `cursor`, ...) to pick an agent. Uses the [skills CLI](https://github.com/vercel-labs/skills), Node 22.20 or later.

Or copy `skills/sprite-stacking` into your agent's skills folder:

| Agent | Folder |
| --- | --- |
| Claude Code | `~/.claude/skills/` |
| Codex, Cursor, OpenCode, Gemini CLI, Pi | `~/.agents/skills/` |

## Use

Ask your agent:

- "Make a rotatable pixel art car."
- "Sprite stack this 4-view sheet and give me a turntable."
- "Add a fake 3D pixel art tree to my Godot game."

No image generator? The agent draws the views itself in a short Python script.

## How it works

![Sheet to slices to render](media/pipeline.png)

1. **Views:** top, side, front and back, orthographic, one row.
2. **Carve:** a voxel survives only where all four views cover it.
3. **Slices:** the volume is cut into a strip of flat layers, ground first.
4. **Render:** each layer is rotated, squashed for pitch and lifted 1 px.

## Slicer CLI

```bash
python3 skills/sprite-stacking/scripts/views_to_slices.py views.png slices.png \
  --slices 36 --preview check.png --html viewer.html
```

- `--slices N`: layer count. 15-20 chunky, 32-48 detailed.
- `--order reading`: force TOP, SIDE, FRONT, BACK. Default matches views by proportion.
- `--round`: towers, balloons, pots carve round, not square.
- `--bevel N`: chamfer harsh 3-axis outer box corners (`1`–`2`) while preserving flat walls and thin antennas/fins.
- `--side-nose right`: the side view faces right.
- `--colours N`: shared palette size, `0` keeps every colour.
- `--normals path.png`: save a matching 3D normal-map slice strip.
- `--emissive path.png`: save an auto-detected emissive mask strip (headlights, windows, neon).

## Viewer

`--html` writes a standalone page (also built into `skills/sprite-stacking/scripts/viewer.html` and `rig_viewer.html` with drag-and-drop demos):

- **Modes:** Turntable, Scene (Neon Street and Meadow Island), Slice scan, Exploded view, and Play (drive, wind sway, shatter).
- **Lighting & weather:** Day, sunset, and night with emissive glow, draggable sun (`Shift+drag`), rain, and snow.
- **Export:** 16-direction PNG sprite sheets and one-click 360° WebM recording.

## Benchmarks

Sprite stacking is not a 3D engine. It packs a sprite into one PNG strip and draws it on a plain 2D canvas with no WebGL context, no shaders, and no GPU. A naive slice loop is slow because it redraws hidden layers back-to-front; `skills/sprite-stacking/scripts/runtime.js` walks front-to-back with early-Z rejection, tight scanline clipping, packed palettes, and an optional 72-angle span cache.

### Bundle size and startup

Tree-shaken (`bun build --minify`, `gzip -9`). First frame is measured after script load and PNG decode in fresh Chromium contexts (`640x360`).

| Library | Gzip (`-9`) | WebGL | First frame (GPU / no GPU) |
| --- | ---: | ---: | ---: |
| `runtime.js` (renderer only) | 6.1 KiB | 0 | 5.6 ms / 5.7 ms |
| `runtime.js` (renderer + cache) | 7.2 KiB | 0 | 5.6 ms / 5.7 ms |
| `runtime.js` (full: IK, gait, VFX) | 12.5 KiB | 0 | 5.6 ms / 5.7 ms |
| `ogl` 1.0.11 (WebGL wrapper) | 13.2 KiB | 1 | - |
| `three` 0.187.0 (minimal scene) | 130.6 KiB | 1 | 21.1 ms / 69.5 ms |
| `@babylonjs/core` 9.40.0 (minimal) | 353.4 KiB | 1 | - |
| `playcanvas` 2.25.0 (`Application`) | 660.2 KiB | 1 | - |

`runtime.js` + cache is 18x smaller gzipped than minimal Three.js and needs no WebGL context. Chromium caps active WebGL2 contexts at 16 per page (a 17th evicts the oldest), while 24 separate 2D canvases all stayed alive.

### Frame time vs Three.js

Spinning `26x48x14` Monaco F1 car (3,576 voxels, 6,712 culled tris) at `640x360` in Chromium 159. `runtime.js` includes outlines and `putImageData`; Three.js uses `InstancedMesh` with plain `MeshLambertMaterial` (no outlines or shadows) and shows GPU-completed time.

| Cars | Live (CPU) | Cached, depth (CPU) | Cached, sorted (CPU) | Three.js (Metal GPU) | Three.js (no GPU) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0.078 ms | 0.051 ms | 0.049 ms | 0.015 ms | 0.685 ms |
| 20 | 0.987 ms | 0.133 ms | 0.049 ms | 0.072 ms | - |
| 100 | 3.522 ms | 0.278 ms | 0.092 ms | 0.292 ms | 50.916 ms |
| 1,000 | 23.859 ms | 1.914 ms | 0.582 ms | 2.777 ms | - |

- **Live uncached:** a real GPU wins at every count (and at 1,000 uncached cars, CPU exceeds a 16.6 ms 60 fps frame).
- **72-angle cache:** copying only visible pixels beats Metal end-to-end at 100 and 1,000 cars (tradeoff: fixed lighting and 5-degree steps).
- **No GPU (SwiftShader):** even uncached CPU is 14.7x faster at 100 cars; cached is 179x to 579x faster.

### Memory

| Asset | PNG | `runtime.js` RAM | Culled mesh RAM |
| --- | ---: | ---: | ---: |
| F1 car (`26x48x14`, 3,576 voxels) | 1.2 KiB | 38.3 KiB (was 341.7 KiB) | 511.3 KiB (6,712 tris) |
| 12 ship parts (3 rigs, 97,718 voxels) | 47.4 KiB slices | 1.22 MiB (was 7.51 MiB) | 10.73 MiB (144,236 tris) |

A 6-part articulated X-Wing renders in 0.503 ms live in Node (was 2.478 ms), or 0.377 ms for 100 cached and 3.625 ms for 1,000 cached.

### Use a 3D engine instead when

- You need perspective cameras or full free-look.
- You need fullscreen 1080p/4K fill rate or thousands of unique uncached objects.
- You need PBR, dynamic shadow maps, or skeletal skinning.
- You already load Three.js, Babylon.js, or PlayCanvas on the page.

<details>
<summary>Full numbers and methodology</summary>

Tested on Apple M4 Pro, macOS 27.2.1, Node `v24.14.0`, Bun `1.4.3`, and Chromium `159.0.8154.6` (`ANGLE Metal` via `--use-gl=angle --use-angle=metal --ignore-gpu-blocklist`, plus default `SwiftShader`). Pages used `COOP`/`COEP` headers for high-resolution timers, and each Three.js batch ended with a single `1x1` `gl.readPixels` barrier (`0.045 ms` bare median over 20 to 150 frames on Metal; `0.065 ms` over 6 to 25 frames on SwiftShader) because `gl.finish()` does not block Chromium's headless GPU process.

- **Minified sizes:** `runtime.js` renderer 14.4 KiB, renderer + cache 16.9 KiB, full 29.1 KiB (unminified source 63.8 KiB / 18.6 KiB gzip), `ogl` 46.8 KiB, `three` 531.6 KiB, `@babylonjs/core` 1.50 MiB, `playcanvas` 2.49 MiB.
- **Cold start note:** excludes download, JS parse, and PNG decode. Three.js client-side voxel meshing adds 7.5 ms on Metal (7.6 ms on SwiftShader).
- **Three.js JS submit / Metal GPU-done:** `InstancedMesh` 0.006 / 0.015 ms (1), 0.003 / 0.072 ms (20), 0.004 / 0.292 ms (100), 0.018 / 2.777 ms (1,000). Separate `Mesh` (N draw calls): 0.002 / 0.011 ms (1), 0.012 / 0.090 ms (20), 0.046 / 0.399 ms (100), 0.487 / 3.898 ms (1,000).
- **SwiftShader pass (100 cars):** `runtime.js` ran 3.458 ms live, 0.285 ms cached depth-tested, and 0.088 ms cached sorted vs 50.916 ms for Three.js `InstancedMesh`.
- **Node `v24.14.0` before/after (`4293ace` -> `92724ec`, median of 7):** 1 F1 live `0.369 -> 0.042 ms` (8.8x), 20 F1 `6.617 -> 0.958 ms` (6.9x), 100 F1 `29.613 -> 3.426 ms` (8.6x), X-Wing level `2.478 -> 0.503 ms` (4.9x), X-Wing barrel roll `1.254 -> 0.352 ms` (3.6x). Cached: 100 F1 `0.164 ms` depth / `0.072 ms` sorted (181x / 411x); 1,000 F1 `1.481 ms` / `0.625 ms`. Pixel parity: 100% (F1) and 99.924% (X-Wing).
- **Decode and cache warm:** F1 decode `0.69 -> 0.55 ms`; 12 ship parts (all 4 map PNGs, 127.3 KiB on disk) `9.10 -> 12.41 ms`. Warming 72 cache angles takes 26.0 ms / 536.1 KiB (F1) and 42.6 ms / 3.27 MiB (X-Wing).
- **Caveats:** `BufferGeometry` uses 6-neighbour face culling without greedy meshing (`Float32` pos/normal/colour, `Uint16`/`Uint32` indices); greedy meshing or packed attributes shrink Three.js geometry and speed it up on flat faces. `viewer.html`, `rig_viewer.html`, and the site renderer use separate code and are not included in these numbers.

</details>

## Community gallery

Browse, download, or submit spinning sprites at [sprite-stacking.dev/gallery](https://sprite-stacking.dev/gallery), or open a sprite submission issue in this repo.

## Requirements

Python 3 with Pillow and NumPy (`pip install pillow numpy`).

## Contributing

```bash
python3 tests/check.py
```

Prints `ok`.

## Prior art

Sprite stacking is a long-standing indie game technique, not invented here. This skill adds the four-view carving and the agent workflow.

## Licence

MIT
