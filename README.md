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

`--html` writes a standalone page:
- **Modes:** Turntable, **Scene** (Living Diorama with **Neon Street** and **Meadow Island** procedural stacked props, unified Y-sorting, and multi-PNG drop / `+ Add Prop`), Slice scan, Exploded view, and **Play** mode (**Drive** with WASD/arrows + drift across infinite Street/Meadow/Grid worlds, **Wind** sway, **Shatter** & rebuild).
- **Lighting & Weather:** Live **Time of Day** (Day → Sunset → Night with auto-emissive glow and ground light pools), draggable sun (`Shift+drag`) with projected 3D shadows, and **Weather** (**Rain** with pixel streaks, ground ripples, and wavy upside-down wet reflections; **Snow** with real-time snow cap accumulation on upward-facing voxels via `normZ`).
- **Performance:** Vectorized NumPy carving, zero-allocation typed-array software rasterizer, and angle/lighting-keyed prop sprite caching (~0.2–1.5 ms/frame in Chrome).
- **Export & 3D Rigs:** 16-direction baked PNG sprite sheet export and one-click **Record 360°** WebM turntable capture. Both `skills/sprite-stacking/scripts/viewer.html` and the articulated 3D rig viewer `skills/sprite-stacking/scripts/rig_viewer.html` open on their own with built-in demos and drag-and-drop loading.

## Performance and benchmarks

"Sprite stacking is heavier than a 3D engine" mixes up two different tools and usually describes a naive loop that draws every slice back-to-front on the CPU. Sprite stacking is not a 3D engine. It packs an object into one PNG strip and spins it on a plain 2D canvas with no WebGL context, no shader compiler, and no GPU. A naive slice loop really does waste CPU overdrawing hidden interior pixels. `skills/sprite-stacking/scripts/runtime.js` avoids that with front-to-back early-Z rejection, exact rotated-quad scanline clipping, local-space cel shading through a lookup table, packed palette storage, dirty-rect outlines, and an optional opaque-span turntable cache (`createTurntableCache`).

### Footprint and startup

Tree-shaken with `bun build --minify` and compressed with `gzip -9` on minimal named-import entry points (binary `KiB` / `MiB`). Cold start is the median of 5 fresh Chromium contexts after script load and PNG decode, from renderer/stage creation through the first completed `640x360` frame.

| Target | Minified | Gzip (`-9`) | WebGL contexts | Cold first frame (Metal) | Cold first frame (no GPU) |
| --- | ---: | ---: | --- | ---: | ---: |
| `runtime.js` (renderer only) | 14.4 KiB | 6.1 KiB | 0 (2D Canvas) | 5.6 ms | 5.7 ms |
| `runtime.js` (renderer + span cache) | 16.9 KiB | 7.2 KiB | 0 (2D Canvas) | 5.6 ms | 5.7 ms |
| `runtime.js` (full: IK, gait, splines, VFX) | 29.1 KiB | 12.5 KiB | 0 (2D Canvas) | 5.6 ms | 5.7 ms |
| `runtime.js` (unminified source) | 63.8 KiB | 18.6 KiB | 0 (2D Canvas) | 5.6 ms | 5.7 ms |
| `ogl` 1.0.11 (minimal WebGL wrapper) | 46.8 KiB | 13.2 KiB | 1 | not measured | not measured |
| `three` 0.187.0 (ortho + Lambert + instancing) | 531.6 KiB | 130.6 KiB | 1 | 21.1 ms (+7.5 ms mesh build) | 69.5 ms (+7.6 ms mesh build) |
| `@babylonjs/core` 9.40.0 (minimal scene) | 1.50 MiB | 353.4 KiB | 1 | not measured | not measured |
| `playcanvas` 2.25.0 (`Application` + scene) | 2.49 MiB | 660.2 KiB | 1 | not measured | not measured |

Two practical differences show up before frame 2. First, `runtime.js` with caching is 18x smaller gzipped than minimal tree-shaken Three.js (10x smaller even if you ship the entire un-shaken `runtime.js` with IK and flight physics), and 49x smaller than `@babylonjs/core`. Second, Chromium caps active WebGL2 contexts at 16 per page. Opening 24 separate `64x64` canvases on one page kept all 24 alive on 2D Canvas, while WebGL2 evicted the oldest context when the 17th opened (leaving 16 alive). A gallery page with 20 spinning sprites works on separate 2D canvases without a shared-canvas scissor pipeline, and the same module runs unchanged in OffscreenCanvas, Node, and Bun.

### Frame time at `640x360` vs Three.js

Same `26x48x14` Monaco F1 car (3,576 occupied voxels, 6,712 triangles when meshed with 6-neighbour face culling), spinning at `640x360` (`dpr = 1`) in Chromium 159. All `runtime.js` rows include `applyOutlines` and `ctx.putImageData` to the visible 2D canvas. Three.js uses plain `MeshLambertMaterial` with vertex colours, no outline pass, and no shadows. For Three.js on Metal, the first number is main-thread JS submit time and the second is GPU-completed time.

| Spinning cars | `runtime.js` live (CPU) | `runtime.js` 72-angle cache, depth-tested (CPU) | `runtime.js` 72-angle cache, Y-sorted (CPU) | Three.js `InstancedMesh`, 1 draw call (Metal GPU) | Three.js separate `Mesh`, N draw calls (Metal GPU) | Three.js `InstancedMesh` (SwiftShader CPU) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0.078 ms | 0.051 ms | 0.049 ms | 0.006 / 0.015 ms | 0.002 / 0.011 ms | 0.685 ms |
| 20 | 0.987 ms | 0.133 ms | 0.049 ms | 0.003 / 0.072 ms | 0.012 / 0.090 ms | not measured |
| 100 | 3.522 ms | 0.278 ms | 0.092 ms | 0.004 / 0.292 ms | 0.046 / 0.399 ms | 50.916 ms |
| 1,000 | 23.859 ms | 1.914 ms | 0.582 ms | 0.018 / 2.777 ms | 0.487 / 3.898 ms | not measured |

Each column matches what you would expect from the hardware:

- On the live uncached path, a real GPU beats pure-CPU slice rasterization at every count and leaves the main thread almost idle (`0.004` to `0.018 ms` submit). At 1,000 uncached cars (`23.86 ms`), `runtime.js` misses a `16.6 ms` 60 fps frame budget.
- With `createTurntableCache` enabled (72 angles, 5-degree steps, 26.0 ms one-time warm, 536.1 KiB cache), `runtime.js` copies only opaque horizontal pixel spans instead of re-rasterizing 671k triangles at 100 cars or 6.7 million at 1,000. At both counts, cached CPU blits finish faster end-to-end than Metal-GPU Three.js `InstancedMesh`. The tradeoff is fixed lighting and 5-degree yaw steps.
- Without a hardware GPU (SwiftShader software WebGL in headless CI, VMs, or blocked drivers), even uncached `runtime.js` is 14.7x faster than Three.js `InstancedMesh` at 100 cars in that same SwiftShader pass (`3.46 ms` vs `50.92 ms`), and cached blits are 179x to 579x faster (`0.285 ms` and `0.088 ms`).

### Memory and multi-part rigs

Measured in Node `v24.14.0` (`--expose-gc`, `process.memoryUsage().arrayBuffers` delta) comparing `runtime.js` before (`4293ace`) and after (`92724ec`) the rasterizer and memory rewrite, alongside the equivalent 6-neighbour-culled unmerged `BufferGeometry` (`Float32` position, normal, and colour plus `Uint16`/`Uint32` indices).

| Asset | Occupied voxels | PNG on disk | `runtime.js` RAM (`4293ace` -> `92724ec`) | Culled unmerged mesh |
| --- | ---: | ---: | ---: | --- |
| F1 car (`26x48x14`) | 3,576 | 1.2 KiB | 341.7 KiB -> 38.3 KiB (8.9x less) | 6,712 tris, 511.3 KiB |
| 12 ship parts (3 rigs, 4 map channels) | 97,718 | 47.4 KiB slices (127.3 KiB all maps) | 7.51 MiB -> 1.22 MiB (6.1x less) | 144,236 tris, 10.73 MiB |

Per-frame Node `v24.14.0` timings (median of 7 batches, CPU rasterizer + `applyOutlines`, pixel parity vs `4293ace` is `100%` on the F1 car and `99.924%` on the X-Wing):

| Workload | `4293ace` | `92724ec` | Speedup |
| --- | ---: | ---: | ---: |
| 1 F1 car, live (`208x208`) | 0.369 ms | 0.042 ms | 8.8x |
| 20 F1 cars, live (`640x360`) | 6.617 ms | 0.958 ms | 6.9x |
| 100 F1 cars, live (`640x360`) | 29.613 ms | 3.426 ms | 8.6x |
| 6-part articulated X-Wing, level (`208x208`) | 2.478 ms | 0.503 ms | 4.9x |
| 6-part articulated X-Wing, barrel roll (`208x208`) | 1.254 ms | 0.352 ms | 3.6x |
| 100 F1 cars, cached depth-tested / Y-sorted | 29.613 ms | 0.164 ms / 0.072 ms | 181x / 411x |
| 1,000 F1 cars, cached depth-tested / Y-sorted | not measured | 1.481 ms / 0.625 ms | - |
| 100 / 1,000 6-part X-Wings, cached Y-sorted | not measured | 0.377 ms / 3.625 ms | - |

One-time decode on `92724ec` is `0.55 ms` for the F1 car (down from `0.69 ms`) and `12.41 ms` for all 12 ship parts with normals, materials, and emissive maps (up from `9.10 ms` because it computes 3-axis tight slice bounds and deduplicates the palette upfront). Warming all 72 cache angles for the 6-part X-Wing takes `42.6 ms` once and uses `3.27 MiB`.

### When to use a 3D engine instead

- You need true perspective cameras, full free-look (including looking straight underneath models), or smooth arbitrary-angle rotations on huge foreground models without angle caching.
- You want fullscreen 1080p or 4K fill rate, thousands of unique uncached objects, or low main-thread CPU cost for other gameplay work. Software rasterization scales with drawn pixels and slices; a GPU shades them in parallel.
- You need PBR materials, dynamic shadow maps, volumetric post-processing, or skeletal mesh skinning.
- Your app already loads Three.js, Babylon.js, or PlayCanvas on the same page and does not hit the 16-context WebGL limit.

### Methodology

Run on Apple M4 Pro, macOS 27.2.1, Node `v24.14.0`, Bun `1.4.3`, and Chromium `159.0.8154.6` (`ANGLE Metal Renderer: Apple M4 Pro` via `--use-gl=angle --use-angle=metal --ignore-gpu-blocklist`, plus default `SwiftShader`). Browser pages were served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` for high-resolution timers, and every Three.js batch ended with a single `1x1` `gl.readPixels` barrier (bare median `0.045 ms` over 20 to 150 frames on Metal; `0.065 ms` over 6 to 25 frames on SwiftShader) because `gl.finish()` does not block Chromium's headless GPU process. `BufferGeometry` uses 6-neighbour face culling without greedy meshing, so greedy-merged quads or packed `Float16`/`Uint8` vertex attributes would reduce Three.js triangle counts, RAM, and GPU time on flat regions. `ogl` was measured only for bundle size because it is a low-level WebGL wrapper with no built-in lighting or shader pipeline. The standalone `viewer.html`, `rig_viewer.html`, and site `docs/stack.js` use separate renderers and are not covered by these `runtime.js` numbers.

## Community Gallery

Browse live spinning community sprites, download slice strips, or drop your own PNG strip to preview and submit at [sprite-stacking.dev/gallery](https://sprite-stacking.dev/gallery). The site lives in `docs/` (`bun dev` to run it locally, deployed on Vercel). Share cards and icons are drawn by `python3 docs/build_social.py`. To add a sprite via PR, drop `*_slices.png` into `docs/sprites/`, add an entry to `docs/gallery.json`, and run `python3 docs/build_bundle.py && python3 tests/check.py`.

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
