# SVG Organize

[English](README.md) | **简体中文**

基于 **Tauri 2.0**、**Rust**、**React 19**、**HeroUI v3** 与 **Tailwind CSS v4** 构建的轻量级高速桌面端 SVG / SVGZ 查看、整理、编辑与命令行栅格导出工具。

![SVG Organize 界面预览](docs/preview.png)

---

## 核心特性

- **原生 Windows「打开方式」集成**：内置 `.svg` 与 `.svgz` 文件关联（`image/svg+xml`）及 `tauri-plugin-single-instance` 单实例支持。在资源管理器中双击文件或直接拖拽到窗口，即可在现有窗口的新标签页中打开。
- **极小体积与快速冷启动**：使用系统自带的 Windows WebView2（无需打包 Chromium），后端基于 `resvg` + `tiny-skia` + `image`（仅启用 PNG/JPEG/WebP）、`flate2`（处理 `.svgz` gzip 压缩/解压），并启用了 Rust Release LTO 与体积优化（`opt-level = "s"`, `strip = true`, `panic = "abort"`）。
- **无损 SVG / SVGZ 编辑**：直接解析与序列化原生 SVG DOM，完整保留属性、`<defs>`、渐变和层级结构，不做破坏性重写；支持保存为 `.svg` 或压缩格式 `.svgz`。
- **图层管理与属性检查器**：可在画布或图层树中点选元素，检查和编辑 `id`（带重复 ID 警告）、`fill`、`stroke`、`stroke-width`、`opacity`、`transform`、`d` 路径数据、文本内容以及画布根节点的 `width` / `height` / `viewBox`。支持新建/删除/上移元素、合并或嵌套组、拆分路径以及一键填充背景。
- **时间线绘制回放**：提供逐步绘制/上色回放控制条，支持自定义步长、按节点复杂度加权计时、线条描边渐进动画及分组/上色模式切换。
- **实时分栏源码视图与 SVGO 压缩**：支持画布与原始 XML 源码双栏并排编辑，并可通过 SVGO 一键压缩优化 SVG。
- **高速栅格导出（GUI + CLI）**：支持将 SVG 导出为 **PNG**、**JPEG** 和 **WebP**，可自定义缩放倍率（`1x`、`2x`、`4x`）、指定像素宽高、JPEG 质量与背景色，并支持 CLI 批量导出。
- **双语界面与主题切换**：支持简体中文与英文（`中文 / EN`）以及深色/浅色主题实时切换。

---

## 技术栈

| 层级                   | 技术选型                                                                                                     |
| :--------------------- | :----------------------------------------------------------------------------------------------------------- |
| **桌面壳与 CLI**       | Tauri 2.0 (Rust) + `clap` + `flate2` + `tauri-plugin-single-instance` + `tauri-plugin-dialog` + `opener`     |
| **SVG 栅格化**         | `resvg` (`usvg` + `tiny-skia`) + `image` (`png`, `jpeg`, `webp`)                                             |
| **前端框架**           | React 19 + TypeScript + Vite                                                                                 |
| **UI 与样式**          | HeroUI v3 (`@heroui/react`, `@heroui/styles`) + Tailwind CSS v4 + `lucide-react`                             |
| **状态与 SVG 工具**    | Zustand + SVGO + 原生 SVG DOM                                                                                |

---

## 环境要求

- **Node.js** >= 20 与 **pnpm** >= 9
- **Rust**（通过 `rustup` 安装的稳定版工具链）
- **Windows**：Microsoft Edge WebView2 Runtime（Windows 10/11 已预装）及 Visual Studio C++ Build Tools

---

## 本地开发

```bash
# 安装前端依赖
pnpm install

# 启动 Tauri 桌面端开发模式
pnpm tauri dev

# 通过命令行参数直接测试打开指定 SVG 文件
pnpm tauri dev -- "C:\path\to\icon.svg"

# 检查或执行代码格式化 (oxfmt)
pnpm format:check
pnpm format
```

---

## 构建发布版 `.exe` 与安装包

```bash
# 构建优化后的 Release 可执行文件及 Windows NSIS/MSI 安装包
pnpm tauri build

# 仅构建独立的 .exe 可执行文件，并顺带复制关联脚本到 src-tauri/target/release/
pnpm build-win
```

构建产物路径：

- **独立可执行文件**：`src-tauri/target/release/svg-organize.exe`
- **安装包（自动注册 `.svg` / `.svgz` Windows「打开方式」文件关联）**：
  - `src-tauri/target/release/bundle/nsis/`
  - `src-tauri/target/release/bundle/msi/`

### 绿色版 `.exe` Windows 文件关联（可选）

如果直接使用独立的 `svg-organize.exe`（未运行安装包），可将 `scripts/svg-assoc.cmd` 和 `scripts/svg-assoc.ps1` 复制到 `svg-organize.exe` 同级目录并双击 `svg-assoc.cmd`。脚本会根据系统语言自动切换中英文，支持当前用户（`HKCU`，无需 UAC）一键挂载 `.svg` / `.svgz` 关联、清除关联或切回 Chrome / Edge（同时清除 `.svgz` 关联）。

---

## 命令行（CLI）用法

`svg-organize.exe` 同时支持 GUI 桌面模式与无头 CLI 模式（运行 CLI 子命令时不会启动 WebView 窗口）。

### 在 GUI 中打开 SVG

```bash
svg-organize.exe icon.svg
svg-organize.exe icon1.svg icon2.svgz
```

### 导出为 PNG、JPEG 或 WebP

```bash
# 以 2 倍缩放导出为 PNG
svg-organize.exe export icon.svg -o icon.png --scale 2

# 导出为 JPEG，并指定宽度、压缩质量与背景色
svg-organize.exe export icon.svg -o icon.jpg --format jpeg --width 1024 --quality 92 --bg "#ffffff"

# 以 3 倍缩放导出为无损 WebP
svg-organize.exe export icon.svg -o icon.webp --format webp --scale 3

# 批量导出多个 SVG 到指定输出目录
svg-organize.exe export ./icons/*.svg -o ./dist-png --format png --scale 2
```

### 查看 SVG 元信息

```bash
svg-organize.exe info icon.svg
```

### 帮助与版本信息

```bash
svg-organize.exe --help
svg-organize.exe export --help
svg-organize.exe --version
```

---

## 快捷键（GUI）

| 快捷键                             | 功能                     |
| :--------------------------------- | :----------------------- |
| `Ctrl + O`                         | 打开 SVG / SVGZ 文件     |
| `Ctrl + S`                         | 保存                     |
| `Ctrl + Shift + S`                 | 另存为                   |
| `Ctrl + E`                         | 导出 PNG / JPEG / WebP   |
| `Ctrl + Z`                         | 撤销                     |
| `Ctrl + Y` / `Ctrl + Shift + Z`    | 重做                     |
| `Ctrl + 鼠标滚轮`                  | 放大 / 缩小画布          |
| `空格 + 拖拽` / `鼠标中键拖拽`     | 平移画布                 |
| `Alt + 拖拽`                       | 移动选中元素             |

---

## 项目结构

```text
svg-organize/
├── docs/
│   └── preview.png             # README 预览截图
├── public/
│   └── favicon.svg             # 应用图标
├── scripts/
│   ├── svg-assoc.cmd           # Windows 文件关联双击启动器
│   └── svg-assoc.ps1           # 中英双语 HKCU .svg/.svgz 关联管理脚本
├── src/                        # React + HeroUI 前端
│   ├── components/
│   │   ├── ExportModal.tsx     # PNG/JPEG/WebP 导出弹窗
│   │   ├── InspectorPanel.tsx  # 元素属性与画布根节点检查器
│   │   ├── LayerTree.tsx       # SVG DOM 图层树与操作菜单
│   │   ├── SvgCanvas.tsx       # 原生 SVG 视口、缩放平移与选区框
│   │   └── TimelineBar.tsx     # 逐步绘制/上色时间线回放条
│   ├── store/
│   │   └── editorStore.ts      # Zustand 多标签页、主题、语言与撤销重做状态
│   ├── utils/
│   │   ├── brushMask.ts        # 画笔遮罩工具函数
│   │   ├── pathSplit.ts        # 路径拆分辅助函数
│   │   ├── svgDom.ts           # 无损 DOMParser/XMLSerializer 与 SVGO 封装
│   │   └── timeline.ts         # 时间线步骤与节点复杂度权重构建
│   ├── App.tsx                 # 主界面布局、工具栏、快捷键与 Tauri 事件监听
│   ├── i18n.ts                 # 简体中文与英文翻译词条
│   ├── index.css               # Tailwind CSS v4 + HeroUI 样式
│   └── main.tsx                # React 入口文件
└── src-tauri/                  # Rust 后端与 CLI
    ├── src/
    │   ├── cli.rs              # 无头 CLI（export、info）与 Windows 控制台挂载
    │   ├── export.rs           # resvg + image 栅格化渲染（PNG/JPEG/WebP）与 SVGZ 支持
    │   ├── lib.rs              # Tauri 命令与单实例文件打开处理
    │   └── main.rs             # GUI / CLI 双模式入口
    ├── capabilities/
    │   └── default.json        # Tauri v2 权限配置
    ├── Cargo.toml              # Rust 依赖与 Release 体积/LTO 优化配置
    └── tauri.conf.json         # 窗口配置与 Windows .svg/.svgz 文件关联
```

---

## 开源协议

[AGPL-3.0](LICENSE)
