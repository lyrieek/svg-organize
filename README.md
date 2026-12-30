<div align="center">

<img src="src-tauri/icons/128x128.png" width="84" height="84" alt="SVG Organize logo" />

# SVG Organize

**A fast, lightweight desktop SVG / SVGZ viewer, organizer, lossless editor, timeline animator, and CLI exporter.**

Built with **Tauri 2.0**, **Rust**, **React 19**, **HeroUI v3**, and **Tailwind CSS v4**.

[![Release](https://img.shields.io/github/v/release/lyrieek/svg-organize?style=flat-square&color=3b82f6)](https://github.com/lyrieek/svg-organize/releases)
[![Stars](https://img.shields.io/github/stars/lyrieek/svg-organize?style=flat-square&color=f59e0b)](https://github.com/lyrieek/svg-organize/stargazers)
[![License](https://img.shields.io/github/license/lyrieek/svg-organize?style=flat-square&color=8b5cf6)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D4?style=flat-square&logo=windows&logoColor=white)](#building-the-release-exe--installer)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-24C8DB?style=flat-square&logo=tauri&logoColor=white)](#tech-stack)
[![Rust](https://img.shields.io/badge/Rust-1.85%2B-000000?style=flat-square&logo=rust&logoColor=white)](#tech-stack)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](#tech-stack)

**English** · [简体中文](README_zh.md)

[Features](#features) · [Quick Start](#development) · [CLI Usage](#cli-usage) · [Shortcuts](#keyboard-shortcuts-gui) · [Roadmap](PLAN.md) · [Changelog](CHANGELOG.md)

<br />

<img src="docs/preview.png" alt="SVG Organize Preview" width="100%" />

</div>

---

## Features

| Pillar                                    | What It Does                                                                                                                                                                                                                                                                                                               |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Native Windows Viewer & Thumbnails**    | Built-in `.svg` / `.svgz` file associations, single-instance opening, sibling directory browsing (`←` / `→`), and a native Rust COM **Windows Explorer Thumbnail Provider** (`svg-thumbnail-provider`) for crisp thumbnails directly in File Explorer.                                                                     |
| **Lossless SVG Organizer & Layer Tree**   | Search/filter layers, multi-select (`Ctrl` / `Shift`), drag-and-drop across groups, Group / Ungroup, Rust path splitting, global **Color Palette** (highlight + batch recolor / `currentColor`), and an **Organize Toolbox** (Fit `viewBox`, clean empty/hidden nodes, flatten groups, deduplicate IDs, bake `translate`). |
| **Folder Gallery & Dev Workflows**        | Drop or open a folder for **Gallery Mode** (batch `svgm-core` optimization, batch PNG export, SVG Sprite `<symbol>` packaging), global `Ctrl+V` paste SVG into a new tab, and one-click copy as SVG, 2x transparent PNG, React JSX, Vue SFC, or CSS Data URI.                                                              |
| **Timeline Director & Animation Export**  | Step-by-step drawing & coloring playback with stroke progression, sketch retry drafts, brush-mask coloring, custom node roles (`static` / `no-draft`), smart draw-order sorting, and export to standalone **Animated SVG** or **WebM video**.                                                                              |
| **High-Speed Rust Export (GUI + CLI)**    | Native `resvg` + `tiny-skia` + `image` export to **PNG**, **JPEG**, **WebP**, multi-size **ICO** (`16/32/48/256 px`), and `@1x/@2x/@3x` sets — plus headless CLI `export`, `optimize`, and `info` subcommands without launching a window.                                                                                  |
| **Inspector, Source View & Optimization** | Shadow DOM rendering, cursor-anchored zoom, wireframe & background switcher, element duplicate/flip/nudge, `<defs>` gradient stop & custom attribute editors, prettified XML view with line numbers, external file reload, and configurable Rust `svgm-core` optimization.                                                 |

> [!TIP]
> Curious about what is coming next (Visual Pixel Diff, SVG Linter & Auto-Fix, Batch Normalize, `vtracer` Image-to-SVG, and MCP integration)? Check out the full [Roadmap (PLAN.md)](PLAN.md).

---

## Tech Stack

| Layer                   | Technology                                                                                                  |
| :---------------------- | :---------------------------------------------------------------------------------------------------------- |
| **Desktop Shell & CLI** | Tauri 2.0 (Rust) + `clap` + `flate2` + `svgm-core` + `tauri-plugin-single-instance` + `tauri-plugin-dialog` |
| **SVG Rasterization**   | `resvg` (`usvg` + `tiny-skia`) + `image` (`png`, `jpeg`, `webp`) + native multi-size `.ico` encoder         |
| **Frontend**            | React 19 + TypeScript + Vite                                                                                |
| **UI & Styling**        | HeroUI v3 (`@heroui/react`, `@heroui/styles`) + Tailwind CSS v4 + `lucide-react`                            |
| **State & SVG Tools**   | Zustand + Native SVG DOM + Shadow DOM                                                                       |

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

# Or build standalone .exe + Windows thumbnail provider DLL and copy association scripts to src-tauri/target/release/
pnpm build-win
```

Output locations:

- **Standalone executable & Thumbnail DLL**:
  - `src-tauri/target/release/svg-organize.exe`
  - `src-tauri/target/release/svg_thumbnail_provider.dll`
- **Installers (registers `.svg` / `.svgz` Windows "Open With" file association)**:
  - `src-tauri/target/release/bundle/nsis/`
  - `src-tauri/target/release/bundle/msi/`

> [!NOTE]
> **Portable `.exe` Windows File Association**: If you use the standalone `svg-organize.exe` without running an installer, copy `scripts/svg-assoc.cmd` and `scripts/svg-assoc.ps1` into the same directory as `svg-organize.exe` and double-click `svg-assoc.cmd`. It detects your system language (Chinese/English) and lets you register, clear, or switch `.svg` back to Chrome/Edge under current user (`HKCU`, no UAC required).

---

## CLI Usage

`svg-organize.exe` works as both a GUI app and a headless CLI tool (without launching a WebView window when running CLI subcommands).

### Open SVG(s) in GUI

```bash
svg-organize.exe icon.svg
svg-organize.exe icon1.svg icon2.svgz
```

### Export to PNG, JPEG, WebP, or ICO

```bash
# Export to PNG at 2x scale
svg-organize.exe export icon.svg -o icon.png --scale 2

# Export to JPEG with custom width, quality, and background color
svg-organize.exe export icon.svg -o icon.jpg --format jpeg --width 1024 --quality 92 --bg "#ffffff"

# Export to lossless WebP
svg-organize.exe export icon.svg -o icon.webp --format webp --scale 3

# Export to multi-size Windows ICO (16/32/48/256 px)
svg-organize.exe export icon.svg -o icon.ico --format ico

# Batch export multiple SVGs into an output directory
svg-organize.exe export ./icons/*.svg -o ./dist-png --format png --scale 2
```

### Optimize SVG / SVGZ (`svgm-core`)

```bash
# Optimize in-place or to an output directory
svg-organize.exe optimize ./icons/*.svg -o ./dist-svg
```

### Inspect SVG Metadata & Help

```bash
svg-organize.exe info icon.svg
svg-organize.exe --help
svg-organize.exe export --help
svg-organize.exe --version
```

---

## Keyboard Shortcuts (GUI)

| Shortcut                                     | Action                                  |
| :------------------------------------------- | :-------------------------------------- |
| `Ctrl + O`                                   | Open SVG / SVGZ file(s)                 |
| `Ctrl + S` / `Ctrl + Shift + S`              | Save / Save As                          |
| `Ctrl + E`                                   | Export PNG / JPEG / WebP / ICO          |
| `Ctrl + Z` / `Ctrl + Y` (`Ctrl + Shift + Z`) | Undo / Redo                             |
| `Ctrl + G` / `Ctrl + Shift + G`              | Group / Ungroup selected layers         |
| `Ctrl + D`                                   | Duplicate selected element              |
| `Ctrl + V`                                   | Paste SVG markup into new tab           |
| `Ctrl + 0` / `Ctrl + 1`                      | Fit canvas to viewport / Reset 100%     |
| `F2` / `Delete`                              | Rename layer ID / Delete selected       |
| `Arrow Keys` (+ `Shift`)                     | Nudge element (1px / 10px) or prev/next |
| `Mouse Wheel`                                | Cursor-anchored zoom                    |
| `Space + Drag` / `Middle Drag`               | Pan canvas                              |
| `Alt + Drag`                                 | Move selected element                   |

---

## Project Structure

<details>
<summary>Click to expand repository layout</summary>

```text
svg-organize/
├── CHANGELOG.md                # Release history
├── PLAN.md                     # Future roadmap & architecture plan
├── docs/
│   └── preview.png             # README preview screenshot
├── public/
│   └── favicon.svg             # App icon
├── scripts/
│   ├── svg-assoc.cmd           # Double-click launcher for Windows file association
│   └── svg-assoc.ps1           # Bilingual HKCU .svg/.svgz association manager
├── src/                        # React + HeroUI frontend
│   ├── components/
│   │   ├── ColorPalettePanel.tsx # Global color palette & batch color replacement
│   │   ├── ExportModal.tsx     # PNG/JPEG/WebP/ICO & @1x/@2x/@3x export dialog
│   │   ├── GalleryView.tsx     # Folder thumbnail gallery, batch ops & SVG Sprite
│   │   ├── InspectorPanel.tsx  # Element, custom attributes & <defs> inspector
│   │   ├── LayerTree.tsx       # Searchable multi-select drag-drop layer tree
│   │   ├── SvgCanvas.tsx       # Shadow DOM SVG viewport, zoom/pan, wireframe & handles
│   │   └── TimelineBar.tsx     # Drawing/coloring playback, ordering & export bar
│   ├── store/
│   │   └── editorStore.ts      # Zustand multi-tab, selection, theme, lang & history
│   ├── utils/
│   │   ├── brushMask.ts        # Brush mask animation utilities
│   │   ├── svgDarkness.ts      # Adaptive dark-SVG background detector
│   │   ├── svgDom.ts           # Lossless DOMParser/XMLSerializer helpers
│   │   ├── svgOrganize.ts      # Organize, palette, clipboard, sprite & XML tools
│   │   └── timeline.ts         # Timeline steps, ordering & animated SVG exporter
│   ├── App.tsx                 # Main layout, toolbar, shortcuts, Tauri events
│   ├── i18n.ts                 # English & Simplified Chinese translations
│   ├── index.css               # Tailwind CSS v4 + HeroUI styles
│   └── main.tsx                # React entry point
└── src-tauri/                  # Rust backend, CLI & Windows Thumbnail Provider
    ├── src/
    │   ├── cli.rs              # Headless CLI (export, optimize, info) + Windows console
    │   ├── export.rs           # resvg + image rasterizer (PNG/JPEG/WebP/ICO) & SVGZ
    │   ├── lib.rs              # Tauri commands, file mtime & single-instance handler
    │   ├── main.rs             # Dual GUI/CLI entrypoint
    │   ├── optimize.rs         # Rust svgm-core optimizer with configurable presets
    │   └── path_split.rs       # Rust SVG path splitting engine
    ├── svg-thumbnail-provider/ # Windows Explorer COM IThumbnailProvider DLL
    ├── capabilities/
    │   └── default.json        # Tauri v2 permissions
    ├── Cargo.toml              # Rust workspace, dependencies & release LTO profile
    └── tauri.conf.json         # Window config & Windows .svg/.svgz fileAssociations
```

</details>

---

## License

Released under the [AGPL-3.0](LICENSE) License.
