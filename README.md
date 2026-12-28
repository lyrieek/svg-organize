# SVG Organize

**English** | [简体中文](README_zh.md)

A fast, lightweight desktop SVG / SVGZ viewer, organizer, editor, and CLI raster exporter built with **Tauri 2.0**, **Rust**, **React 19**, **HeroUI v3**, and **Tailwind CSS v4**.

![SVG Organize Preview](docs/preview.png)

---

## Features

- **Native Windows "Open With" & Explorer Thumbnails**: Built-in `.svg` / `.svgz` file associations, `tauri-plugin-single-instance`, and a native Rust COM Windows Explorer Thumbnail Provider (`svg-thumbnail-provider`) for crisp `.svg`/`.svgz` thumbnails directly in File Explorer.
- **Tiny Binary & Fast Cold Start**: Uses system WebView2 (no bundled Chromium), with Rust `resvg` + `tiny-skia` + `image`, `oxvg` for native SVG optimization, `flate2` for `.svgz` gzip handling, and Release LTO/size optimizations.
- **Powerful SVG Organizer & Layer Tree**: Search/filter layers, multi-select (`Ctrl`/`Shift`), drag-and-drop reordering across groups, Group (`Ctrl+G`) / Ungroup (`Ctrl+Shift+G`), batch hide/recolor/delete, split long paths (Rust backend), global **Color Palette** with batch recolor (`currentColor`), and an **Organize Toolbox** (Fit `viewBox`, remove empty groups / hidden elements, flatten nested groups, deduplicate IDs, bake `translate` transforms).
- **Viewer, Folder Gallery & Clipboard Workflows**: Browse sibling SVGs in the same directory with `←`/`→`, drop/open a folder for **Gallery Mode** (batch optimize, batch PNG export, SVG Sprite packager), `Ctrl+V` paste SVG markup into a new tab, and one-click copy as SVG, transparent PNG bitmap, React JSX, Vue SFC, or CSS Data URI.
- **Timeline Director & Animation Export**: Step-by-step drawing/coloring playback with stroke animation, sketch retry drafts, brush-mask coloring, custom node roles (`static` / `no-draft`), smart draw-order sorting (area, top-down, strokes-first, color), and export to standalone **Animated SVG** or **WebM video**.
- **Lossless Editing, Inspector & Configurable OXVG**: Cursor-anchored zoom, wireframe mode, canvas background toggle, element duplicate/flip/nudge, custom Key-Value attributes, `<defs>` gradient stop editor, XML source prettifier with line numbers, unsaved close protection, external file change reload, and configurable Rust **OXVG** optimization presets.
- **High-Speed Raster & Icon Export (GUI + CLI)**: Export to **PNG**, **JPEG**, **WebP**, multi-size **ICO** (`16/32/48/256 px`), and `@1x/@2x/@3x` sets, plus headless CLI `export`, `optimize`, and `info` subcommands.
- **Bilingual UI & Themes**: Instant switching between English and Simplified Chinese (`EN / 中文`) as well as Dark and Light themes.

---

## Tech Stack

| Layer                   | Technology                                                                                             |
| :---------------------- | :----------------------------------------------------------------------------------------------------- |
| **Desktop Shell & CLI** | Tauri 2.0 (Rust) + `clap` + `flate2` + `oxvg` + `tauri-plugin-single-instance` + `tauri-plugin-dialog` |
| **SVG Rasterization**   | `resvg` (`usvg` + `tiny-skia`) + `image` (`png`, `jpeg`, `webp`) + native `.ico` writer                |
| **Frontend**            | React 19 + TypeScript + Vite                                                                           |
| **UI & Styling**        | HeroUI v3 (`@heroui/react`, `@heroui/styles`) + Tailwind CSS v4 + `lucide-react`                       |
| **State & SVG Tools**   | Zustand + Native SVG DOM                                                                               |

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

### Optimize SVG / SVGZ (OXVG)

```bash
# Optimize in-place or to an output directory
svg-organize.exe optimize ./icons/*.svg -o ./dist-svg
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

| Shortcut                        | Action                                  |
| :------------------------------ | :-------------------------------------- |
| `Ctrl + O`                      | Open SVG / SVGZ file(s)                 |
| `Ctrl + S`                      | Save                                    |
| `Ctrl + Shift + S`              | Save As                                 |
| `Ctrl + E`                      | Export PNG / JPEG / WebP / ICO          |
| `Ctrl + Z`                      | Undo                                    |
| `Ctrl + Y` / `Ctrl + Shift + Z` | Redo                                    |
| `Ctrl + G` / `Ctrl + Shift + G` | Group / Ungroup selected layers         |
| `Ctrl + D`                      | Duplicate selected element              |
| `Ctrl + V`                      | Paste SVG markup into new tab           |
| `Ctrl + 0` / `Ctrl + 1`         | Fit canvas to viewport / Reset 100%     |
| `F2` / `Delete`                 | Rename layer ID / Delete selected       |
| `Arrow Keys` (+ `Shift`)        | Nudge element (1px / 10px) or prev/next |
| `Mouse Wheel`                   | Cursor-anchored zoom                    |
| `Space + Drag` / `Middle Drag`  | Pan canvas                              |
| `Alt + Drag`                    | Move selected element                   |

---

## Project Structure

```text
svg-organize/
├── CHANGELOG.md                # Release history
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
    │   ├── optimize.rs         # Rust OXVG optimizer with configurable presets
    │   └── path_split.rs       # Rust SVG path splitting engine
    ├── svg-thumbnail-provider/ # Windows Explorer COM IThumbnailProvider DLL
    ├── capabilities/
    │   └── default.json        # Tauri v2 permissions
    ├── Cargo.toml              # Rust workspace, dependencies & release LTO profile
    └── tauri.conf.json         # Window config & Windows .svg/.svgz fileAssociations
```

---

## License

[AGPL-3.0](LICENSE)
