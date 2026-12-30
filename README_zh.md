<div align="center">

<img src="src-tauri/icons/128x128.png" width="84" height="84" alt="SVG Organize logo" />

# SVG Organize

**轻量、高速的桌面端 SVG / SVGZ 查看、整理、无损编辑、时间线动画与命令行导出工具。**

基于 **Tauri 2.0**、**Rust**、**React 19**、**HeroUI v3** 与 **Tailwind CSS v4** 构建。

[![Release](https://img.shields.io/github/v/release/lyrieek/svg-organize?style=flat-square&color=3b82f6)](https://github.com/lyrieek/svg-organize/releases)
[![Stars](https://img.shields.io/github/stars/lyrieek/svg-organize?style=flat-square&color=f59e0b)](https://github.com/lyrieek/svg-organize/stargazers)
[![License](https://img.shields.io/github/license/lyrieek/svg-organize?style=flat-square&color=8b5cf6)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D4?style=flat-square&logo=windows&logoColor=white)](#构建发布版-exe-与安装包)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-24C8DB?style=flat-square&logo=tauri&logoColor=white)](#技术栈)
[![Rust](https://img.shields.io/badge/Rust-1.85%2B-000000?style=flat-square&logo=rust&logoColor=white)](#技术栈)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](#技术栈)

[English](README.md) · **简体中文**

[核心特性](#核心特性) · [本地开发](#本地开发) · [命令行用法](#命令行cli用法) · [快捷键](#快捷键gui) · [路线图](PLAN.md) · [更新日志](CHANGELOG.md)

<br />

<img src="docs/preview.png" alt="SVG Organize 界面预览" width="100%" />

</div>

---

## 核心特性

| 核心能力                       | 功能亮点                                                                                                                                                                                                                                                 |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **原生 Windows 看图与缩略图**  | 内置 `.svg` / `.svgz`「打开方式」文件关联、`tauri-plugin-single-instance` 单实例打开、`←`/`→` 浏览同目录上下张，以及独立 Rust COM 扩展（`svg-thumbnail-provider`），让 Windows 资源管理器原生显示高清缩略图。                                            |
| **强大的 SVG 整理与图层树**    | 图层树搜索/类型过滤、多选（`Ctrl`/`Shift`）、跨组拖拽重排、编组/解组、Rust 后端路径拆分；内置**全局调色板**（高亮定位与一键批量换色 / `currentColor`）与**整理工具箱**（Fit `viewBox`、清理空组与隐藏元素、扁平化嵌套、修复重复 ID、烘焙 `translate`）。 |
| **文件夹图库与开发者工作流**   | 拖入/打开文件夹进入**图库模式**（批量 `svgm-core` 压缩、批量导出 PNG、一键打包 SVG Sprite）、`Ctrl+V` 直接粘贴 SVG 源码新建标签页、一键复制为纯净 SVG / 透明 2x PNG 位图 / React JSX / Vue SFC / CSS Data URI。                                          |
| **时间线导演与动画导出**       | 逐步绘制/上色回放，支持描边渐进、草稿试错、笔刷多轮上色、节点自定义角色（`static` / `no-draft`）、智能绘制排序（按面积/从上到下/线稿优先/同色聚类），可导出为**独立动画 SVG** 或录制 **WebM 视频**。                                                     |
| **高速 Rust 栅格与图标导出**   | 基于 `resvg` + `tiny-skia` + `image` 原生渲染，支持 **PNG**、**JPEG**、**WebP**、多尺寸 **ICO**（`16/32/48/256 px`）及 `@1x/@2x/@3x` 套图，并提供无头 CLI `export`、`optimize`、`info` 子命令批处理。                                                    |
| **无损编辑、检查器与双语主题** | Shadow DOM 安全渲染、鼠标锚点缩放、线框模式与底色切换、复制/翻转/方向键微调、`<defs>` 渐变色标与自定义属性编辑、带行号与格式化的分栏源码视图、外部修改热重载、可配置 `svgm-core` 优化，以及中英双语与深浅色主题切换。                                    |

> [!TIP]
> 想了解后续演进方向（优化前后像素级 Diff 对比、SVG 健康诊断与一键修复、图库批量规范化、`vtracer` 位图矢量化与 MCP 接入）？请查看完整规划文档 [PLAN.md](PLAN.md)。

---

## 技术栈

| 层级                | 技术选型                                                                                                    |
| :------------------ | :---------------------------------------------------------------------------------------------------------- |
| **桌面壳与 CLI**    | Tauri 2.0 (Rust) + `clap` + `flate2` + `svgm-core` + `tauri-plugin-single-instance` + `tauri-plugin-dialog` |
| **SVG 栅格化**      | `resvg` (`usvg` + `tiny-skia`) + `image` (`png`, `jpeg`, `webp`) + 原生多尺寸 `.ico` 编码                   |
| **前端框架**        | React 19 + TypeScript + Vite                                                                                |
| **UI 与样式**       | HeroUI v3 (`@heroui/react`, `@heroui/styles`) + Tailwind CSS v4 + `lucide-react`                            |
| **状态与 SVG 工具** | Zustand + 原生 SVG DOM + Shadow DOM                                                                         |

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

# 构建独立的 .exe、Windows 缩略图 DLL，并复制关联脚本到 src-tauri/target/release/
pnpm build-win
```

构建产物路径：

- **独立可执行文件与缩略图扩展 DLL**：
  - `src-tauri/target/release/svg-organize.exe`
  - `src-tauri/target/release/svg_thumbnail_provider.dll`
- **安装包（自动注册 `.svg` / `.svgz` Windows「打开方式」文件关联）**：
  - `src-tauri/target/release/bundle/nsis/`
  - `src-tauri/target/release/bundle/msi/`

> [!NOTE]
> **绿色版 `.exe` Windows 文件关联**：如果直接使用独立的 `svg-organize.exe`（未运行安装包），可将 `scripts/svg-assoc.cmd` 和 `scripts/svg-assoc.ps1` 复制到 `svg-organize.exe` 同级目录并双击 `svg-assoc.cmd`。脚本会根据系统语言自动切换中英文，支持当前用户（`HKCU`，无需 UAC）一键挂载 `.svg` / `.svgz` 关联、清除关联或切回 Chrome / Edge（同时清除 `.svgz` 关联）。

---

## 命令行（CLI）用法

`svg-organize.exe` 同时支持 GUI 桌面模式与无头 CLI 模式（运行 CLI 子命令时不会启动 WebView 窗口）。

### 在 GUI 中打开 SVG

```bash
svg-organize.exe icon.svg
svg-organize.exe icon1.svg icon2.svgz
```

### 导出为 PNG、JPEG、WebP 或 ICO

```bash
# 以 2 倍缩放导出为 PNG
svg-organize.exe export icon.svg -o icon.png --scale 2

# 导出为 JPEG，并指定宽度、压缩质量与背景色
svg-organize.exe export icon.svg -o icon.jpg --format jpeg --width 1024 --quality 92 --bg "#ffffff"

# 以 3 倍缩放导出为无损 WebP
svg-organize.exe export icon.svg -o icon.webp --format webp --scale 3

# 导出为多尺寸 Windows ICO 图标 (16/32/48/256 px)
svg-organize.exe export icon.svg -o icon.ico --format ico

# 批量导出多个 SVG 到指定输出目录
svg-organize.exe export ./icons/*.svg -o ./dist-png --format png --scale 2
```

### 压缩优化 SVG / SVGZ（`svgm-core`）

```bash
# 原地覆盖压缩或批量输出到指定目录
svg-organize.exe optimize ./icons/*.svg -o ./dist-svg
```

### 查看 SVG 元信息与帮助

```bash
svg-organize.exe info icon.svg
svg-organize.exe --help
svg-organize.exe export --help
svg-organize.exe --version
```

---

## 快捷键（GUI）

| 快捷键                                        | 功能                                   |
| :-------------------------------------------- | :------------------------------------- |
| `Ctrl + O`                                    | 打开 SVG / SVGZ 文件                   |
| `Ctrl + S` / `Ctrl + Shift + S`               | 保存 / 另存为                          |
| `Ctrl + E`                                    | 导出 PNG / JPEG / WebP / ICO           |
| `Ctrl + Z` / `Ctrl + Y`（`Ctrl + Shift + Z`） | 撤销 / 重做                            |
| `Ctrl + G` / `Ctrl + Shift + G`               | 编组 / 解组选中图层                    |
| `Ctrl + D`                                    | 复制选中元素                           |
| `Ctrl + V`                                    | 粘贴剪贴板 SVG 源码新建标签页          |
| `Ctrl + 0` / `Ctrl + 1`                       | 适应画布窗口 / 重置 100% 缩放          |
| `F2` / `Delete`                               | 重命名选中图层 ID / 删除选中图层       |
| `方向键`（+ `Shift`）                         | 微调选中元素 (1px / 10px) 或切换上下张 |
| `鼠标滚轮`                                    | 以鼠标指针为锚点缩放画布               |
| `空格 + 拖拽` / `鼠标中键拖拽`                | 平移画布                               |
| `Alt + 拖拽`                                  | 移动选中元素                           |

---

## 项目结构

<details>
<summary>点击展开目录结构</summary>

```text
svg-organize/
├── CHANGELOG.md                # 版本更新日志
├── PLAN.md                     # 后续路线图与拓展规划
├── docs/
│   └── preview.png             # README 预览截图
├── public/
│   └── favicon.svg             # 应用图标
├── scripts/
│   ├── svg-assoc.cmd           # Windows 文件关联双击启动器
│   └── svg-assoc.ps1           # 中英双语 HKCU .svg/.svgz 关联管理脚本
├── src/                        # React + HeroUI 前端
│   ├── components/
│   │   ├── ColorPalettePanel.tsx # 全局调色板与一键批量换色面板
│   │   ├── ExportModal.tsx     # PNG/JPEG/WebP/ICO 与 @1x/@2x/@3x 导出弹窗
│   │   ├── GalleryView.tsx     # 文件夹缩略图图库、批处理与 SVG Sprite 打包
│   │   ├── InspectorPanel.tsx  # 元素属性、自定义属性与 <defs> 渐变检查器
│   │   ├── LayerTree.tsx       # 支持搜索、多选与拖拽重排的 SVG 图层树
│   │   ├── SvgCanvas.tsx       # Shadow DOM SVG 视口、缩放平移、线框与选区
│   │   └── TimelineBar.tsx     # 逐步绘制/上色回放、排序与动画导出条
│   ├── store/
│   │   └── editorStore.ts      # Zustand 多标签页、选区、主题、语言与撤销重做
│   ├── utils/
│   │   ├── brushMask.ts        # 画笔遮罩动画工具函数
│   │   ├── svgDarkness.ts      # 暗色 SVG 自适应背景检测
│   │   ├── svgDom.ts           # 无损 DOMParser/XMLSerializer 封装
│   │   ├── svgOrganize.ts      # 整理工具箱、调色板、剪贴板转换与 Sprite 打包
│   │   └── timeline.ts         # 时间线步骤、智能排序与独立动画 SVG 导出
│   ├── App.tsx                 # 主界面布局、工具栏、快捷键与 Tauri 事件监听
│   ├── i18n.ts                 # 简体中文与英文翻译词条
│   ├── index.css               # Tailwind CSS v4 + HeroUI 样式
│   └── main.tsx                # React 入口文件
└── src-tauri/                  # Rust 后端、CLI 与 Windows 缩略图扩展
    ├── src/
    │   ├── cli.rs              # 无头 CLI（export、optimize、info）与控制台挂载
    │   ├── export.rs           # resvg + image 栅格化（PNG/JPEG/WebP/ICO）与 SVGZ
    │   ├── lib.rs              # Tauri 命令、文件修改检测与单实例处理
    │   ├── main.rs             # GUI / CLI 双模式入口
    │   ├── optimize.rs         # Rust svgm-core 压缩引擎与可配置预设
    │   └── path_split.rs       # Rust 路径拆分引擎
    ├── svg-thumbnail-provider/ # Windows 资源管理器 COM IThumbnailProvider DLL
    ├── capabilities/
    │   └── default.json        # Tauri v2 权限配置
    ├── Cargo.toml              # Rust 工作区、依赖与 Release 体积/LTO 优化配置
    └── tauri.conf.json         # 窗口配置与 Windows .svg/.svgz 文件关联
```

</details>

---

## 开源协议

基于 [AGPL-3.0](LICENSE) 协议开源。
