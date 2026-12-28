# Changelog

All notable changes to **SVG Organize** are documented in this file.

## [0.1.1] - 2026-12-27

### Added

- **Windows Explorer Thumbnail Provider**: Added native Rust COM `IThumbnailProvider` DLL (`svg-thumbnail-provider`) to render crisp `.svg` and `.svgz` thumbnails directly in Windows File Explorer.
- **SVG Organize & Layer Tree Upgrades**:
  - Search and filter layers by `#id`, tag type (`path`, `g`, `text`), color, or hidden state.
  - Multi-select (`Ctrl` / `Shift` click) with batch hide/show, batch fill recolor, batch delete, and drag-and-drop reordering across `<g>` groups.
  - Group (`Ctrl+G`) / Ungroup (`Ctrl+Shift+G`), move down, bring to front, and send to back actions.
  - **Global Color Palette**: Extract all `fill`, `stroke`, and `stop-color` colors with usage counts, highlight matching elements on the canvas, and batch replace colors (including one-click `currentColor`).
  - **Organize Toolbox**: Fit `viewBox` to content (with optional padding and square centering), remove empty `<g>` groups, remove hidden elements, flatten single-child nested groups, deduplicate IDs, and bake simple `translate(...)` transforms.
- **Viewer, Folder Gallery & Clipboard Workflows**:
  - Sibling directory navigation (`←` / `→` and toolbar buttons) to browse adjacent `.svg` / `.svgz` files in the same folder.
  - **Folder Gallery Mode**: Drop or open a folder to browse thumbnails with search, size slider, background toggle, batch OXVG optimization, batch 2x PNG export, and SVG Sprite (`<symbol>`) packaging.
  - **Clipboard Workflows**: Global `Ctrl+V` to paste `<svg>` markup into a new tab; one-click copy as SVG source, transparent 2x PNG bitmap, React JSX component, Vue SFC, or CSS Data URI.
  - **Export Enhancements**: Multi-size Windows `.ico` export (`16 / 32 / 48 / 256 px`, GUI + CLI) and `@1x / @2x / @3x` multi-scale batch export.
- **Timeline Director & Animation Export**:
  - Sketch retry workflow (draw and erase offset draft strokes before final strokes).
  - Smart draw-order sorting (`DOM`, `Area`, `Top → Bottom`, `Left → Right`, `Strokes first`, `Group by color`) with one-click apply to DOM.
  - Custom node timeline roles (`static` background / `no-draft` skip sketch retry) via layer context menu.
  - Export timeline playback to standalone **Animated SVG** (embedded CSS `@keyframes`) or record **WebM** video.
- **Editor, Canvas & Inspector Polish**:
  - Shadow DOM SVG rendering with `<script>` / unsafe URL sanitization and adaptive light checkerboard background for dark SVGs.
  - Cursor-anchored wheel zoom, `Ctrl+0` fit to viewport, `Ctrl+1` 100% reset, wireframe mode, and manual canvas background switcher (`Checkerboard` / `White` / `Black` / `Gray`).
  - `Ctrl+D` duplicate element, arrow-key nudging (`1px` / `Shift` `10px`), and horizontal/vertical flip.
  - Source view line numbers, one-click XML Prettify, and auto-scroll to selected element `#id`.
  - Inspector generic Key-Value custom attribute editor and collapsible `<defs>` & gradient `<stop>` color editor.
  - Unsaved changes close confirmation (tab & window) and external disk modification detection with one-click reload banner.
- **Configurable Rust OXVG Optimization**: Added CLI `optimize` subcommand and GUI preset controls (`Preserve IDs`, `Preserve viewBox`, `Safe mode`, `Multipass`).

### Changed

- Migrated SVG optimization from frontend SVGO to native Rust `oxvg` (`src-tauri/src/optimize.rs`) and SVG path splitting to Rust (`src-tauri/src/path_split.rs`).
- Updated dependencies and standardized on `pnpm` package manager.

---

## [0.1.0] - Initial Release

### Added

- Lightweight Tauri 2.0 + Rust + React 19 + HeroUI v3 + Tailwind CSS v4 desktop application for viewing, organizing, and editing `.svg` and `.svgz` files.
- Native Windows `.svg` / `.svgz` file associations, `tauri-plugin-single-instance`, drag-and-drop file opening, and portable `svg-assoc.cmd` / `svg-assoc.ps1` registration scripts.
- Lossless SVG / SVGZ DOM editing with multi-tab workspace, undo/redo history, virtualized layer tree, element inspector, and live split XML source view.
- Step-by-step Timeline drawing and brush-mask coloring playback with complexity-weighted timing and `sync` / `group` / `post` color modes.
- High-speed Rust `resvg` + `image` raster export to PNG, JPEG, and WebP in both GUI and headless CLI (`export` and `info` subcommands).
- Bilingual Simplified Chinese / English (`中文 / EN`) interface and Dark / Light theme switching.
