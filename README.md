# SVG Organize

**English** | [简体中文](README_zh.md)

A fast, lightweight desktop SVG / SVGZ viewer, organizer, editor, and CLI raster exporter built with **Tauri 2.0**, **Rust**, **React 19**, **HeroUI v3**, and **Tailwind CSS v4**.

![SVG Organize Preview](docs/preview.png)

---

## Features

- **Native Windows "Open With" Integration**: Configured with `.svg` and `.svgz` file associations (`image/svg+xml`) and `tauri-plugin-single-instance`. Double-clicking `.svg` / `.svgz` files in Windows Explorer or dragging and dropping them onto the window opens them directly in tabs inside the existing instance.
- **Tiny Binary & Fast Cold Start**: Uses Windows WebView2 instead of bundling Chromium, with `resvg` + `tiny-skia` + `image` (PNG/JPEG/WebP-only features), `flate2` for `.svgz` gzip handling, and Rust release LTO/size optimizations (`opt-level = "s"`, `strip = true`, `panic = "abort"`).
- **Lossless SVG & SVGZ Editing**: Directly parses and serializes the native SVG DOM so attributes, `<defs>`, gradients, and structure are preserved without destructive rewrites. Supports saving as both `.svg` and compressed `.svgz`.
- **Layers & Inspector**: Click elements on the canvas or in the layer tree to inspect/edit `id` (with duplicate ID warnings), `fill`, `stroke`, `stroke-width`, `opacity`, `transform`, path `d`, text content, and root `width` / `height` / `viewBox`. Supports creating/deleting/reordering elements, merging/nesting groups, splitting paths, and filling backgrounds.
- **Timeline Animation Preview**: Step-by-step drawing/coloring playback bar with configurable step duration, length-weighted timing, stroke-draw animation, and group/color modes.
- **Live Split Code View & SVGO Optimization**: Toggle raw XML source side-by-side with the canvas and optimize SVGs in one click using SVGO.
- **High-Speed Raster Export (GUI + CLI)**: Export SVGs to **PNG**, **JPEG**, and **WebP** with custom scale (`1x`, `2x`, `4x`), explicit pixel dimensions, JPEG quality, and background color.
- **Bilingual UI & Themes**: Instant switching between English and Simplified Chinese (`EN / 中文`) as well as Dark and Light themes.

---

## Tech Stack

| Layer                   | Technology                                                                                                  |
| :---------------------- | :---------------------------------------------------------------------------------------------------------- |
| **Desktop Shell & CLI** | Tauri 2.0 (Rust) + `clap` + `flate2` + `tauri-plugin-single-instance` + `tauri-plugin-dialog` + `opener`    |
| **SVG Rasterization**   | `resvg` (`usvg` + `tiny-skia`) + `image` (`png`, `jpeg`, `webp`)                                            |
| **Frontend**            | React 19 + TypeScript + Vite                                                                                |
| **UI & Styling**        | HeroUI v3 (`@heroui/react`, `@heroui/styles`) + Tailwind CSS v4 + `lucide-react`                            |
| **State & SVG Tools**   | Zustand + SVGO + Native SVG DOM                                                                             |

---

## Prerequisites

- **Node.js** >= 20 and **pnpm** >= 9
- **Rust** (stable toolchain via `rustup`)
- **Windows**: Microsoft Edge WebView2 Runtime (pre-installed on Windows 10/11) and Visual Studio C++ Build Tools

---

## Development

```bash
# Install frontend dependencies
pnpm install

# Run Tauri desktop app in development mode
pnpm tauri dev

# Test opening an SVG file directly via command-line argument
pnpm tauri dev -- "C:\path\to\icon.svg"

# Check or apply code formatting (oxfmt)
pnpm format:check
pnpm format
```

---

## Building the Release `.exe` & Installer

```bash
# Build optimized release binary and Windows NSIS/MSI installers
pnpm tauri build

# Or build standalone .exe only and copy association scripts to src-tauri/target/release/
pnpm build-win
```

Output locations:

- **Standalone executable**: `src-tauri/target/release/svg-organize.exe`
- **Installers (registers `.svg` / `.svgz` Windows "Open With" file association)**:
  - `src-tauri/target/release/bundle/nsis/`
  - `src-tauri/target/release/bundle/msi/`

### Portable `.exe` Windows File Association (Optional)

If you use the standalone `svg-organize.exe` without running an installer, copy `scripts/svg-assoc.cmd` and `scripts/svg-assoc.ps1` into the same directory as `svg-organize.exe` and double-click `svg-assoc.cmd`. It detects your system language (Chinese/English) and lets you register, clear, or switch `.svg` back to Chrome/Edge (current user `HKCU`, no UAC required).

---

## CLI Usage

`svg-organize.exe` works as both a GUI app and a headless CLI tool (without launching a WebView window when running CLI subcommands).

### Open SVG(s) in GUI

```bash
svg-organize.exe icon.svg
svg-organize.exe icon1.svg icon2.svgz
```

### Export to PNG, JPEG, or WebP

```bash
# Export to PNG at 2x scale
svg-organize.exe export icon.svg -o icon.png --scale 2

# Export to JPEG with custom width, quality, and background color
svg-organize.exe export icon.svg -o icon.jpg --format jpeg --width 1024 --quality 92 --bg "#ffffff"

# Export to lossless WebP
svg-organize.exe export icon.svg -o icon.webp --format webp --scale 3

# Batch export multiple SVGs into an output directory
svg-organize.exe export ./icons/*.svg -o ./dist-png --format png --scale 2
```

### Inspect SVG Metadata

```bash
svg-organize.exe info icon.svg
```

### Help & Version

```bash
svg-organize.exe --help
svg-organize.exe export --help
svg-organize.exe --version
```

---

## Keyboard Shortcuts (GUI)

| Shortcut                           | Action                   |
| :--------------------------------- | :----------------------- |
| `Ctrl + O`                         | Open SVG / SVGZ file(s)  |
| `Ctrl + S`                         | Save                     |
| `Ctrl + Shift + S`                 | Save As                  |
| `Ctrl + E`                         | Export PNG / JPEG / WebP |
| `Ctrl + Z`                         | Undo                     |
| `Ctrl + Y` / `Ctrl + Shift + Z`    | Redo                     |
| `Ctrl + Mouse Wheel`               | Zoom in / out            |
| `Space + Drag` / `Middle Drag`     | Pan canvas               |
| `Alt + Drag`                       | Move selected element    |

---

## Project Structure

```text
svg-organize/
├── docs/
│   └── preview.png             # README preview screenshot
├── public/
│   └── favicon.svg             # App icon
├── scripts/
│   ├── svg-assoc.cmd           # Double-click launcher for Windows file association
│   └── svg-assoc.ps1           # Bilingual HKCU .svg/.svgz association manager
├── src/                        # React + HeroUI frontend
│   ├── components/
│   │   ├── ExportModal.tsx     # PNG/JPEG/WebP export dialog
│   │   ├── InspectorPanel.tsx  # Attribute & root canvas inspector
│   │   ├── LayerTree.tsx       # SVG DOM layer hierarchy & actions
│   │   ├── SvgCanvas.tsx       # Native SVG viewport, pan/zoom & selection box
│   │   └── TimelineBar.tsx     # Step-by-step drawing/coloring playback bar
│   ├── store/
│   │   └── editorStore.ts      # Zustand multi-tab, theme, lang & undo/redo state
│   ├── utils/
│   │   ├── brushMask.ts        # Brush mask utilities
│   │   ├── pathSplit.ts        # Path splitting helpers
│   │   ├── svgDom.ts           # Lossless DOMParser/XMLSerializer & SVGO helpers
│   │   └── timeline.ts         # Timeline step & complexity weight builders
│   ├── App.tsx                 # Main layout, toolbar, shortcuts, Tauri events
│   ├── i18n.ts                 # English & Simplified Chinese translations
│   ├── index.css               # Tailwind CSS v4 + HeroUI styles
│   └── main.tsx                # React entry point
└── src-tauri/                  # Rust backend & CLI
    ├── src/
    │   ├── cli.rs              # Headless CLI (export, info) + Windows console attach
    │   ├── export.rs           # resvg + image rasterizer (PNG/JPEG/WebP) & SVGZ support
    │   ├── lib.rs              # Tauri commands & single-instance file handler
    │   └── main.rs             # Dual GUI/CLI entrypoint
    ├── capabilities/
    │   └── default.json        # Tauri v2 permissions
    ├── Cargo.toml              # Rust dependencies & release size/LTO profile
    └── tauri.conf.json         # Window config & Windows .svg/.svgz fileAssociations
```

---

## License

[AGPL-3.0](LICENSE)
