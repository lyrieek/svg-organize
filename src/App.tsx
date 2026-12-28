import { Button, Checkbox, Popover, Separator } from "@heroui/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  AlertCircle,
  AlignLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Film,
  FolderOpen,
  Grid2x2,
  LayoutGrid,
  Languages,
  Layers,
  Maximize2,
  Moon,
  Palette,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ColorPalettePanel } from "./components/ColorPalettePanel";
import { ExportModal } from "./components/ExportModal";
import { GalleryView } from "./components/GalleryView";
import { InspectorPanel } from "./components/InspectorPanel";
import { LayerTree } from "./components/LayerTree";
import { CanvasBgMode, SvgCanvas, SvgCanvasHandle } from "./components/SvgCanvas";
import { TimelineBar } from "./components/TimelineBar";
import { t } from "./i18n";
import { useEditorStore } from "./store/editorStore";
import {
  CreatableSvgTag,
  createSvgBackgroundRect,
  createSvgChildElement,
  deleteSvgNode,
  findNodeInTree,
  isSupportedSvgFileName,
  isSvgIdDuplicate,
  mergeSvgGroupWithChild,
  mergeSvgGroupWithParent,
  moveSvgNodeUp,
  parseSvgTree,
  readBrowserSvgFile,
  replaceSvgPathNodeWithParts,
  toggleSvgNodeVisibility,
  updateSvgNodeAttribute,
  updateSvgNodeTextContent,
} from "./utils/svgDom";
import {
  bakeSimpleTransforms,
  batchDeleteSvgNodes,
  batchRecolorSvgNodes,
  batchSetSvgNodesVisibility,
  convertSvgToDataUri,
  convertSvgToJsx,
  convertSvgToVue,
  deduplicateSvgIds,
  duplicateSvgNode,
  fitSvgViewBox,
  flattenSingleChildGroups,
  flipSvgNode,
  groupSvgNodes,
  moveSvgNodeDown,
  moveSvgNodeRelative,
  moveSvgNodeToEdge,
  nudgeSvgNode,
  prettifySvgXml,
  removeEmptyGroups,
  removeHiddenElements,
  replaceSvgColor,
  ungroupSvgNode,
  updateGradientStop,
} from "./utils/svgOrganize";
import {
  applyOrderToSvgDom,
  buildTimelineSteps,
  collectNoDraftKeys,
  collectPlayableGroups,
  computeNodeComplexityWeights,
  exportAnimatedSvg,
  getDefaultTimelineStepMs,
  getTimelineStepDurationMs,
  MAX_TIMELINE_NODES,
  reorderPlayableGroups,
  TimelineColorMode,
  TimelineOrderMode,
} from "./utils/timeline";

export function App() {
  const {
    tabs,
    activeTabId,
    theme,
    lang,
    showCode,
    zoom,
    pan,
    statusMessage,
    highlightedPaths,
    openTab,
    closeTab,
    setActiveTab,
    updateContent,
    markSaved,
    undo,
    redo,
    setSelectedPath,
    setSelectedPaths,
    setHighlightedPaths,
    setZoom,
    setPan,
    resetView,
    toggleCode,
    toggleTheme,
    toggleLang,
    setStatusMessage,
  } = useEditorStore();

  const canvasRef = useRef<SvgCanvasHandle | null>(null);
  const codeTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const codeGutterRef = useRef<HTMLDivElement | null>(null);
  const fileMtimesRef = useRef<Map<string, number>>(new Map());
  const recorderRef = useRef<{ stop: () => void } | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [organizePopoverOpen, setOrganizePopoverOpen] = useState(false);
  const [optimizePopoverOpen, setOptimizePopoverOpen] = useState(false);
  const [copyPopoverOpen, setCopyPopoverOpen] = useState(false);
  const [leftTab, setLeftTab] = useState<"layers" | "colors">("layers");
  const [fitPadding, setFitPadding] = useState("0");
  const [wireframe, setWireframe] = useState(false);
  const [canvasBg, setCanvasBg] = useState<CanvasBgMode>("auto");
  const [optPreserveIds, setOptPreserveIds] = useState(true);
  const [optPreserveViewBox, setOptPreserveViewBox] = useState(true);
  const [optSafeMode, setOptSafeMode] = useState(false);
  const [optMultipass, setOptMultipass] = useState(true);
  const [externalChangedPath, setExternalChangedPath] = useState<string | null>(null);
  const [galleryState, setGalleryState] = useState<{ dirPath: string; files: string[] } | null>(
    null,
  );
  const [siblingFiles, setSiblingFiles] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [timelineRecording, setTimelineRecording] = useState(false);
  const [timelineStep, setTimelineStep] = useState(0);
  const [customStepMs, setCustomStepMs] = useState<number | null>(null);
  const [timelineStrokeAnim, setTimelineStrokeAnim] = useState(true);
  const [timelineSketchRetry, setTimelineSketchRetry] = useState(true);
  const [timelineLengthWeighted, setTimelineLengthWeighted] = useState(true);
  const [timelineColorMode, setTimelineColorMode] = useState<TimelineColorMode>("group");
  const [timelineOrderMode, setTimelineOrderMode] = useState<TimelineOrderMode>("dom");
  const [chromaticRounds, setChromaticRounds] = useState<Map<string, number>>(() => new Map());
  const [draftKeys, setDraftKeys] = useState<Set<string>>(() => new Set());

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  const parsed = useMemo(() => parseSvgTree(activeTab.content), [activeTab.content]);

  const rawPlayableGroups = useMemo(() => collectPlayableGroups(parsed.root), [parsed.root]);

  const playableGroups = useMemo(() => {
    if (timelineOrderMode === "dom") return rawPlayableGroups;
    const boxes = canvasRef.current?.getNodeBBoxes(rawPlayableGroups.flat());
    return reorderPlayableGroups(rawPlayableGroups, parsed.root, timelineOrderMode, boxes);
  }, [rawPlayableGroups, parsed.root, timelineOrderMode]);

  const playablePaths = useMemo(() => playableGroups.flat(), [playableGroups]);

  const chromaticKeys = useMemo(() => new Set(chromaticRounds.keys()), [chromaticRounds]);

  const noDraftKeys = useMemo(() => collectNoDraftKeys(parsed.root), [parsed.root]);

  const activeDraftKeys = useMemo(() => {
    if (!timelineStrokeAnim || !timelineSketchRetry) return new Set<string>();
    if (noDraftKeys.size === 0) return draftKeys;
    const filtered = new Set<string>();
    for (const k of draftKeys) {
      if (!noDraftKeys.has(k)) filtered.add(k);
    }
    return filtered;
  }, [timelineStrokeAnim, timelineSketchRetry, draftKeys, noDraftKeys]);

  const timelineSteps = useMemo(
    () =>
      buildTimelineSteps(
        playableGroups,
        timelineColorMode,
        chromaticKeys,
        chromaticRounds,
        activeDraftKeys,
      ),
    [playableGroups, timelineColorMode, chromaticKeys, chromaticRounds, activeDraftKeys],
  );

  const nodeComplexityWeights = useMemo(
    () => computeNodeComplexityWeights(parsed.root),
    [parsed.root],
  );

  const effectiveStepMs = customStepMs ?? getDefaultTimelineStepMs(playablePaths.length);

  const activeStepDurationMs = useMemo(() => {
    if (timelineStep <= 0 || timelineStep > timelineSteps.length) {
      return effectiveStepMs;
    }
    return getTimelineStepDurationMs(
      timelineSteps[timelineStep - 1],
      effectiveStepMs,
      timelineLengthWeighted,
      nodeComplexityWeights,
    );
  }, [timelineStep, timelineSteps, effectiveStepMs, timelineLengthWeighted, nodeComplexityWeights]);

  const prevStepsLenRef = React.useRef(timelineSteps.length);

  useEffect(() => {
    setTimelinePlaying(false);
    setTimelineStep(timelineSteps.length);
    prevStepsLenRef.current = timelineSteps.length;
  }, [activeTab.id]);

  useEffect(() => {
    const prevLen = prevStepsLenRef.current;
    prevStepsLenRef.current = timelineSteps.length;
    setTimelineStep((prev) =>
      prev >= prevLen ? timelineSteps.length : Math.min(prev, timelineSteps.length),
    );
  }, [timelineSteps.length]);

  const timelineStepRef = React.useRef(timelineStep);
  timelineStepRef.current = timelineStep;

  useEffect(() => {
    if (!showTimeline || !timelinePlaying) return;
    if (
      playablePaths.length === 0 ||
      playablePaths.length > MAX_TIMELINE_NODES ||
      timelineSteps.length === 0
    ) {
      setTimelinePlaying(false);
      return;
    }
    if (timelineStepRef.current >= timelineSteps.length) {
      setTimelinePlaying(false);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let accumulatedMs = 0;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTime));
      lastTime = now;
      accumulatedMs += dt;

      let step = timelineStepRef.current;
      let advanced = false;

      while (step < timelineSteps.length) {
        const neededMs =
          step === 0
            ? Math.min(effectiveStepMs, 60)
            : getTimelineStepDurationMs(
                timelineSteps[step - 1],
                effectiveStepMs,
                timelineLengthWeighted,
                nodeComplexityWeights,
              );
        if (accumulatedMs < neededMs) break;
        accumulatedMs -= neededMs;
        step += 1;
        advanced = true;
      }

      if (advanced) {
        timelineStepRef.current = step;
        setTimelineStep(step);
      }

      if (step >= timelineSteps.length) {
        setTimelinePlaying(false);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    showTimeline,
    timelinePlaying,
    playablePaths.length,
    timelineSteps,
    effectiveStepMs,
    timelineLengthWeighted,
    nodeComplexityWeights,
  ]);

  const timelineState = useMemo(
    () =>
      showTimeline
        ? {
            active: true,
            playablePaths,
            steps: timelineSteps,
            currentStep: timelineStep,
            colorMode: timelineColorMode,
            strokeAnim: timelineStrokeAnim,
            isPlaying: timelinePlaying,
            stepMs: activeStepDurationMs,
          }
        : undefined,
    [
      showTimeline,
      playablePaths,
      timelineSteps,
      timelineStep,
      timelineColorMode,
      timelineStrokeAnim,
      timelinePlaying,
      activeStepDurationMs,
    ],
  );

  const selectedNode = useMemo(() => {
    if (!activeTab.selectedPath) return null;
    return findNodeInTree(parsed.root, activeTab.selectedPath);
  }, [parsed.root, activeTab.selectedPath]);

  const flashStatus = useCallback(
    (msg: string) => {
      setStatusMessage(msg);
      window.setTimeout(() => {
        setStatusMessage(null);
      }, 3500);
    },
    [setStatusMessage],
  );

  const openGalleryForDir = useCallback(
    async (dirPath: string) => {
      try {
        const files = await invoke<string[]>("list_dir_svgs", { dirPath });
        setGalleryState({ dirPath, files });
      } catch (err) {
        flashStatus(`${t(lang, "openFailed")}: ${err}`);
      }
    },
    [flashStatus, lang],
  );

  const openFilesFromPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 1 && isTauriRuntime()) {
        try {
          const isDir = await invoke<boolean>("is_directory", { path: paths[0] });
          if (isDir) {
            await openGalleryForDir(paths[0]);
            return;
          }
        } catch {
          // fall through
        }
      }

      const supported = paths.filter((p) => isSupportedSvgFileName(p));
      if (paths.length > 0 && supported.length === 0) {
        flashStatus(t(lang, "unsupportedDrop"));
        return;
      }
      for (const path of supported) {
        try {
          const content = await invoke<string>("read_svg_file", { path });
          openTab(path, content);
          setGalleryState(null);
          setExternalChangedPath(null);
          invoke<number>("get_file_mtime", { path })
            .then((mtime) => fileMtimesRef.current.set(path, mtime))
            .catch(() => {});
          flashStatus(`${t(lang, "openedFile")}: ${path.split(/[/\\]/).pop()}`);
        } catch (err) {
          flashStatus(`${t(lang, "openFailed")}: ${err}`);
        }
      }
    },
    [openTab, openGalleryForDir, flashStatus, lang],
  );

  const handleOpenFolderDialog = useCallback(async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({ directory: true });
    if (!selected || Array.isArray(selected)) return;
    await openGalleryForDir(selected);
  }, [openGalleryForDir]);

  // Load sibling SVG files for Prev/Next navigation when active tab has a disk path
  useEffect(() => {
    if (!isTauriRuntime() || !activeTab.filePath) {
      setSiblingFiles([]);
      return;
    }
    let cancelled = false;
    invoke<string[]>("list_sibling_svgs", { path: activeTab.filePath })
      .then((list) => {
        if (!cancelled) setSiblingFiles(list);
      })
      .catch(() => {
        if (!cancelled) setSiblingFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab.filePath]);

  const currentSiblingIndex = useMemo(() => {
    if (!activeTab.filePath || siblingFiles.length === 0) return -1;
    const target = activeTab.filePath.toLowerCase();
    return siblingFiles.findIndex((p) => p.toLowerCase() === target);
  }, [activeTab.filePath, siblingFiles]);

  const navigateSibling = useCallback(
    async (delta: -1 | 1) => {
      if (siblingFiles.length <= 1 || currentSiblingIndex < 0) return;
      const nextIdx = (currentSiblingIndex + delta + siblingFiles.length) % siblingFiles.length;
      const nextPath = siblingFiles[nextIdx];
      try {
        const content = await invoke<string>("read_svg_file", { path: nextPath });
        openTab(nextPath, content);
        flashStatus(`${nextIdx + 1}/${siblingFiles.length} · ${nextPath.split(/[/\\]/).pop()}`);
      } catch (err) {
        flashStatus(`${t(lang, "openFailed")}: ${err}`);
      }
    },
    [siblingFiles, currentSiblingIndex, openTab, flashStatus, lang],
  );

  const isTauriRuntime = () =>
    typeof window !== "undefined" &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    invoke<string[]>("get_initial_files")
      .then((paths) => {
        if (paths.length > 0) {
          void openFilesFromPaths(paths);
        }
      })
      .catch(() => {});

    const unlistenPromise = listen<string[]>("open-files", (event) => {
      if (event.payload.length > 0) {
        void openFilesFromPaths(event.payload);
      }
    }).catch(() => undefined);

    let unlistenDrag: (() => void) | undefined;
    try {
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setIsDragging(true);
          } else if (event.payload.type === "leave") {
            setIsDragging(false);
          } else if (event.payload.type === "drop") {
            setIsDragging(false);
            void openFilesFromPaths(event.payload.paths);
          }
        })
        .then((fn) => {
          unlistenDrag = fn;
        })
        .catch(() => {});
    } catch {
      // Running in plain browser (pnpm dev) without Tauri webview
    }

    let unlistenClose: (() => void) | undefined;
    try {
      void getCurrentWindow()
        .onCloseRequested((event) => {
          const dirty = useEditorStore
            .getState()
            .tabs.some((tab) => tab.content !== tab.savedContent);
          if (dirty && !window.confirm(t(useEditorStore.getState().lang, "unsavedCloseConfirm"))) {
            event.preventDefault();
          }
        })
        .then((fn) => {
          unlistenClose = fn;
        })
        .catch(() => {});
    } catch {
      // ignore in browser mode
    }

    return () => {
      void unlistenPromise.then((unlisten) => unlisten?.());
      if (unlistenDrag) unlistenDrag();
      if (unlistenClose) unlistenClose();
    };
  }, [openFilesFromPaths]);

  // Poll active disk file mtime to detect external edits
  useEffect(() => {
    const filePath = activeTab.filePath;
    if (!isTauriRuntime() || !filePath) {
      setExternalChangedPath(null);
      return;
    }

    let cancelled = false;
    const checkMtime = async () => {
      try {
        const mtime = await invoke<number>("get_file_mtime", { path: filePath });
        if (cancelled) return;
        const known = fileMtimesRef.current.get(filePath);
        if (known === undefined) {
          fileMtimesRef.current.set(filePath, mtime);
        } else if (mtime > known) {
          setExternalChangedPath(filePath);
        }
      } catch {
        // ignore stat errors
      }
    };

    const timer = window.setInterval(() => void checkMtime(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeTab.filePath]);

  // Auto-scroll source textarea to selected node's id when showCode is open
  useEffect(() => {
    if (!showCode || !selectedNode?.domId || !codeTextareaRef.current) return;
    const needle = `id="${selectedNode.domId}"`;
    const idx = activeTab.content.indexOf(needle);
    if (idx < 0) return;
    const before = activeTab.content.slice(0, idx);
    const lineNum = before.split("\n").length - 1;
    const ta = codeTextareaRef.current;
    const approxLineHeight = 21;
    ta.scrollTop = Math.max(0, lineNum * approxLineHeight - ta.clientHeight * 0.35);
    if (codeGutterRef.current) {
      codeGutterRef.current.scrollTop = ta.scrollTop;
    }
  }, [showCode, selectedNode?.domId, activeTab.id]);

  const handleBrowserDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setIsDragging(true);
    }
  };

  const handleBrowserDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  };

  const handleBrowserDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    const supported = files.filter((f) => isSupportedSvgFileName(f.name));
    if (supported.length === 0) {
      flashStatus(t(lang, "unsupportedDrop"));
      return;
    }

    for (const file of supported) {
      try {
        const content = await readBrowserSvgFile(file);
        openTab(null, content, file.name);
        flashStatus(`${t(lang, "openedFile")}: ${file.name}`);
      } catch (err) {
        flashStatus(`${t(lang, "openFailed")}: ${err}`);
      }
    }
  };

  const handleOpenDialog = useCallback(async () => {
    if (!isTauriRuntime()) {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".svg,.svgz";
      input.multiple = true;
      input.onchange = async () => {
        const files = Array.from(input.files ?? []);
        for (const file of files) {
          if (!isSupportedSvgFileName(file.name)) continue;
          try {
            const content = await readBrowserSvgFile(file);
            openTab(null, content, file.name);
            flashStatus(`${t(lang, "openedFile")}: ${file.name}`);
          } catch (err) {
            flashStatus(`${t(lang, "openFailed")}: ${err}`);
          }
        }
      };
      input.click();
      return;
    }

    const selected = await open({
      multiple: true,
      filters: [{ name: "SVG / SVGZ", extensions: ["svg", "svgz"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    await openFilesFromPaths(paths);
  }, [openFilesFromPaths, openTab, flashStatus, lang]);

  const handleSaveAs = useCallback(
    async (format: "svg" | "svgz" = "svg") => {
      setSavePopoverOpen(false);
      const rawName = (activeTab.filePath ?? activeTab.name).split(/[/\\]/).pop() || "image";
      const baseName = rawName.replace(/\.svgz?$/i, "");

      if (!isTauriRuntime()) {
        const fileName = `${baseName}.${format}`;
        let blob: Blob;
        if (format === "svgz" && typeof CompressionStream !== "undefined") {
          const rawBlob = new Blob([activeTab.content], { type: "image/svg+xml;charset=utf-8" });
          const compressedStream = rawBlob.stream().pipeThrough(new CompressionStream("gzip"));
          blob = await new Response(compressedStream, {
            headers: { "Content-Type": "application/gzip" },
          }).blob();
        } else {
          blob = new Blob([activeTab.content], { type: "image/svg+xml;charset=utf-8" });
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        markSaved(activeTab.id);
        flashStatus(`${t(lang, "savedTo")} ${fileName}`);
        return;
      }

      const fullBaseName = (activeTab.filePath ?? activeTab.name).replace(/\.svgz?$/i, "");
      const targetPath = await save({
        defaultPath: `${fullBaseName}.${format}`,
        filters: [
          format === "svgz"
            ? { name: "Compressed SVG (SVGZ)", extensions: ["svgz"] }
            : { name: "SVG Vector Image", extensions: ["svg"] },
        ],
      });
      if (!targetPath) return;
      await invoke("write_svg_file", { path: targetPath, content: activeTab.content });
      invoke<number>("get_file_mtime", { path: targetPath })
        .then((mtime) => fileMtimesRef.current.set(targetPath, mtime))
        .catch(() => {});
      setExternalChangedPath(null);
      markSaved(activeTab.id, targetPath);
      flashStatus(`${t(lang, "savedTo")} ${targetPath}`);
    },
    [activeTab, markSaved, flashStatus, lang],
  );

  const handleSave = useCallback(async () => {
    setSavePopoverOpen(false);
    if (!isTauriRuntime() || !activeTab.filePath) {
      await handleSaveAs("svg");
      return;
    }
    await invoke("write_svg_file", {
      path: activeTab.filePath,
      content: activeTab.content,
    });
    invoke<number>("get_file_mtime", { path: activeTab.filePath })
      .then((mtime) => fileMtimesRef.current.set(activeTab.filePath!, mtime))
      .catch(() => {});
    setExternalChangedPath(null);
    markSaved(activeTab.id);
    flashStatus(`${t(lang, "savedFile")} ${activeTab.name}`);
  }, [activeTab, handleSaveAs, markSaved, flashStatus, lang]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((item) => item.id === tabId);
      if (target && target.content !== target.savedContent) {
        if (!window.confirm(t(lang, "unsavedCloseConfirm"))) return;
      }
      closeTab(tabId);
    },
    [tabs, lang, closeTab],
  );

  const handleReloadExternal = useCallback(async () => {
    if (!externalChangedPath) return;
    try {
      const content = await invoke<string>("read_svg_file", { path: externalChangedPath });
      const mtime = await invoke<number>("get_file_mtime", { path: externalChangedPath });
      fileMtimesRef.current.set(externalChangedPath, mtime);
      openTab(externalChangedPath, content);
      setExternalChangedPath(null);
      flashStatus(`${t(lang, "openedFile")}: ${externalChangedPath.split(/[/\\]/).pop()}`);
    } catch (err) {
      flashStatus(`${t(lang, "openFailed")}: ${err}`);
    }
  }, [externalChangedPath, openTab, flashStatus, lang]);

  const handleOptimize = useCallback(async () => {
    setOptimizePopoverOpen(false);
    const tabId = activeTab.id;
    const snapshot = activeTab.content;
    try {
      const res = await invoke<{
        data: string;
        originalBytes: number;
        optimizedBytes: number;
      }>("optimize_svg", {
        svgContent: snapshot,
        options: {
          preserveIds: optPreserveIds,
          preserveViewBox: optPreserveViewBox,
          safeMode: optSafeMode,
          multipass: optMultipass,
        },
      });
      const currentTab = useEditorStore.getState().tabs.find((item) => item.id === tabId);
      if (!currentTab || currentTab.content !== snapshot) return;
      updateContent(tabId, res.data);
      const savedPct =
        res.originalBytes > 0
          ? Math.round(((res.originalBytes - res.optimizedBytes) / res.originalBytes) * 100)
          : 0;
      flashStatus(
        `${t(lang, "optimizedMsg")}: ${res.originalBytes} B → ${res.optimizedBytes} B (${t(lang, "savedPct")} ${savedPct}%)`,
      );
    } catch (err) {
      flashStatus(`Optimize failed: ${err}`);
    }
  }, [
    activeTab.id,
    activeTab.content,
    optPreserveIds,
    optPreserveViewBox,
    optSafeMode,
    optMultipass,
    updateContent,
    flashStatus,
    lang,
  ]);

  const handleExportAnimatedSvg = useCallback(async () => {
    const animated = exportAnimatedSvg(
      activeTab.content,
      timelineSteps,
      effectiveStepMs,
      timelineLengthWeighted,
      nodeComplexityWeights,
      timelineStrokeAnim,
    );
    if (!animated) return;
    const stem = activeTab.name.replace(/\.svgz?$/i, "");
    if (!isTauriRuntime()) {
      const blob = new Blob([animated], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${stem}-animated.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      flashStatus(`${t(lang, "exportedMsg")} ${stem}-animated.svg`);
      return;
    }
    const targetPath = await save({
      defaultPath: `${stem}-animated.svg`,
      filters: [{ name: "Animated SVG", extensions: ["svg"] }],
    });
    if (!targetPath) return;
    await invoke("write_svg_file", { path: targetPath, content: animated });
    flashStatus(`${t(lang, "exportedMsg")} ${targetPath}`);
  }, [
    activeTab.content,
    activeTab.name,
    timelineSteps,
    effectiveStepMs,
    timelineLengthWeighted,
    nodeComplexityWeights,
    timelineStrokeAnim,
    flashStatus,
    lang,
  ]);

  const handleRecordWebm = useCallback(() => {
    if (timelineRecording && recorderRef.current) {
      recorderRef.current.stop();
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      flashStatus("MediaRecorder is not supported in this environment");
      return;
    }
    const initialSnap = canvasRef.current?.serializeLiveSvg();
    if (!initialSnap) return;

    const maxDim = 1280;
    const scale = Math.min(2, maxDim / Math.max(initialSnap.width, initialSnap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(64, Math.round(initialSnap.width * scale));
    canvas.height = Math.max(64, Math.round(initialSnap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
    const stream = canvas.captureStream(24);
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    let stopped = false;
    let capturing = false;
    let intervalId = 0;

    const drawFrame = async () => {
      if (stopped || capturing) return;
      const snap = canvasRef.current?.serializeLiveSvg();
      if (!snap) return;
      capturing = true;
      const blob = new Blob([snap.markup], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("frame error"));
          img.src = url;
        });
        ctx.fillStyle = theme === "dark" ? "#18181b" : "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      } catch {
        // skip dropped frame
      } finally {
        URL.revokeObjectURL(url);
        capturing = false;
      }
    };

    const finishRecording = () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(intervalId);
      setTimelineRecording(false);
      recorderRef.current = null;
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
    };

    recorder.onstop = async () => {
      const videoBlob = new Blob(chunks, { type: "video/webm" });
      const stem = activeTab.name.replace(/\.svgz?$/i, "");
      if (!isTauriRuntime()) {
        const url = URL.createObjectURL(videoBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${stem}-timeline.webm`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        flashStatus(`${t(lang, "exportedMsg")} ${stem}-timeline.webm`);
        return;
      }
      const targetPath = await save({
        defaultPath: `${stem}-timeline.webm`,
        filters: [{ name: "WebM Video", extensions: ["webm"] }],
      });
      if (!targetPath) return;
      const arr = Array.from(new Uint8Array(await videoBlob.arrayBuffer()));
      await invoke("write_binary_file", { path: targetPath, bytes: arr });
      flashStatus(`${t(lang, "exportedMsg")} ${targetPath}`);
    };

    recorderRef.current = { stop: finishRecording };
    setTimelineRecording(true);
    setTimelineStep(0);
    setTimelinePlaying(true);
    recorder.start(200);
    intervalId = window.setInterval(() => {
      void drawFrame();
      if (timelineStepRef.current >= timelineSteps.length) {
        window.setTimeout(finishRecording, 350);
      }
    }, 42);
  }, [timelineRecording, activeTab.name, theme, timelineSteps.length, flashStatus, lang]);

  const handleCopyText = useCallback(
    async (text: string, label: string) => {
      setCopyPopoverOpen(false);
      try {
        await navigator.clipboard.writeText(text);
        flashStatus(`${t(lang, "copiedMsg")}: ${label}`);
      } catch (err) {
        flashStatus(`Copy failed: ${err}`);
      }
    },
    [flashStatus, lang],
  );

  const handleCopyPng = useCallback(async () => {
    setCopyPopoverOpen(false);
    try {
      let blob: Blob;
      if (isTauriRuntime()) {
        const bytes = await invoke<number[]>("render_svg_png_bytes", {
          svgContent: activeTab.content,
          scale: 2,
        });
        blob = new Blob([new Uint8Array(bytes)], { type: "image/png" });
      } else {
        const svgBlob = new Blob([activeTab.content], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(svgBlob);
        try {
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("SVG image load failed"));
            img.src = url;
          });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, img.naturalWidth * 2);
          canvas.height = Math.max(1, img.naturalHeight * 2);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas 2D unavailable");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          blob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error("toBlob failed"))),
              "image/png",
            ),
          );
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      flashStatus(`${t(lang, "copiedMsg")}: PNG`);
    } catch (err) {
      flashStatus(`Copy PNG failed: ${err}`);
    }
  }, [activeTab.content, flashStatus, lang]);

  const handleFitViewBox = useCallback(
    (square: boolean) => {
      setOrganizePopoverOpen(false);
      const bbox = canvasRef.current?.getContentBBox();
      if (!bbox) return;
      const padding = Math.max(0, Number.parseFloat(fitPadding) || 0);
      const updated = fitSvgViewBox(activeTab.content, bbox, { padding, square });
      if (updated) {
        updateContent(activeTab.id, updated);
        flashStatus(t(lang, "cleanedMsg"));
      }
    },
    [activeTab.id, activeTab.content, fitPadding, updateContent, flashStatus, lang],
  );

  // Global Ctrl+V paste SVG markup into a new tab
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      const text = e.clipboardData?.getData("text/plain")?.trim();
      if (!text || !/<svg[\s>]/i.test(text)) return;
      const parsedPaste = parseSvgTree(text);
      if (!parsedPaste.valid) return;
      e.preventDefault();
      openTab(null, text, "pasted.svg");
      setGalleryState(null);
      flashStatus(t(lang, "pastedSvgMsg"));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [openTab, flashStatus, lang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const inEditable =
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLInputElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);

      if (!e.ctrlKey && !e.metaKey && !e.altKey && !inEditable && !galleryState) {
        const hasSelectedEl = Boolean(activeTab.selectedPath && activeTab.selectedPath.length > 0);
        if (
          hasSelectedEl &&
          (e.key === "ArrowLeft" ||
            e.key === "ArrowRight" ||
            e.key === "ArrowUp" ||
            e.key === "ArrowDown")
        ) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          const updated = nudgeSvgNode(activeTab.content, activeTab.selectedPath!, dx, dy);
          if (updated) updateContent(activeTab.id, updated);
          return;
        }
        if (e.key === "ArrowLeft" && siblingFiles.length > 1) {
          e.preventDefault();
          void navigateSibling(-1);
          return;
        }
        if (e.key === "ArrowRight" && siblingFiles.length > 1) {
          e.preventDefault();
          void navigateSibling(1);
          return;
        }
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "o") {
        e.preventDefault();
        void handleOpenDialog();
      } else if (key === "s" && e.shiftKey) {
        e.preventDefault();
        void handleSaveAs();
      } else if (key === "s") {
        e.preventDefault();
        void handleSave();
      } else if (key === "e") {
        e.preventDefault();
        setExportOpen(true);
      } else if (key === "0" && !inEditable) {
        e.preventDefault();
        canvasRef.current?.fitToViewport();
      } else if (key === "1" && !inEditable) {
        e.preventDefault();
        resetView();
      } else if (
        key === "d" &&
        !inEditable &&
        activeTab.selectedPath &&
        activeTab.selectedPath.length > 0
      ) {
        e.preventDefault();
        const res = duplicateSvgNode(activeTab.content, activeTab.selectedPath);
        if (res) {
          updateContent(activeTab.id, res.content);
          setSelectedPath(activeTab.id, res.newPath);
        }
      } else if (key === "z" && !inEditable) {
        e.preventDefault();
        if (e.shiftKey) redo(activeTab.id);
        else undo(activeTab.id);
      } else if (key === "y" && !inEditable) {
        e.preventDefault();
        redo(activeTab.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab.id,
    activeTab.content,
    activeTab.selectedPath,
    galleryState,
    siblingFiles.length,
    navigateSibling,
    handleOpenDialog,
    handleSave,
    handleSaveAs,
    resetView,
    updateContent,
    setSelectedPath,
    redo,
    undo,
  ]);

  const contentBytes = useMemo(() => new Blob([activeTab.content]).size, [activeTab.content]);

  return (
    <div
      onDragOver={handleBrowserDragOver}
      onDragLeave={handleBrowserDragLeave}
      onDrop={handleBrowserDrop}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground"
    >
      {/* Top Toolbar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface/60 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" onPress={handleOpenDialog} className="text-[13px]">
            <FolderOpen className="h-3.5 w-3.5" />
            {t(lang, "open")}
          </Button>
          {isTauriRuntime() && (
            <Button
              size="sm"
              variant={galleryState ? "primary" : "ghost"}
              isIconOnly
              onPress={() => void handleOpenFolderDialog()}
              aria-label={t(lang, "openFolder")}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </Button>
          )}
          {siblingFiles.length > 1 && !galleryState && (
            <div className="flex items-center gap-0.5">
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={() => void navigateSibling(-1)}
                aria-label={t(lang, "prevFile")}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-1 font-mono text-[11px] text-muted tabular-nums">
                {currentSiblingIndex + 1}/{siblingFiles.length}
              </span>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                onPress={() => void navigateSibling(1)}
                aria-label={t(lang, "nextFile")}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
          <Popover isOpen={savePopoverOpen} onOpenChange={setSavePopoverOpen}>
            <Popover.Trigger>
              <Button size="sm" variant="secondary" className="text-[13px]">
                <Save className="h-3.5 w-3.5" />
                {t(lang, "save")}
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </Popover.Trigger>
            <Popover.Content placement="bottom start" className="min-w-44 p-1.5">
              <Popover.Dialog className="flex flex-col gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={!activeTab.filePath}
                  onPress={() => void handleSave()}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "overwriteOriginal")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => void handleSaveAs("svg")}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "saveAsSvg")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => void handleSaveAs("svgz")}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "saveAsSvgz")}
                </Button>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            isDisabled={activeTab.historyIndex <= 0}
            onPress={() => undo(activeTab.id)}
            aria-label={t(lang, "undo")}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            isDisabled={activeTab.historyIndex >= activeTab.history.length - 1}
            onPress={() => redo(activeTab.id)}
            aria-label={t(lang, "redo")}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            size="sm"
            variant={showTimeline ? "primary" : "secondary"}
            onPress={() => {
              setShowTimeline((prev) => {
                const next = !prev;
                if (next) {
                  setTimelineStep(timelineSteps.length);
                } else {
                  setTimelinePlaying(false);
                }
                return next;
              });
            }}
            className="text-[13px]"
          >
            <Film className="h-3.5 w-3.5" />
            {t(lang, "timeline")}
          </Button>
          <Popover isOpen={organizePopoverOpen} onOpenChange={setOrganizePopoverOpen}>
            <Popover.Trigger>
              <Button size="sm" variant="secondary" className="text-[13px]">
                <Wand2 className="h-3.5 w-3.5" />
                {t(lang, "organize")}
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </Popover.Trigger>
            <Popover.Content placement="bottom start" className="min-w-60 p-1.5">
              <Popover.Dialog className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-muted">
                  <span>{t(lang, "fitViewBoxPadding")}</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={fitPadding}
                    onChange={(e) => setFitPadding(e.target.value)}
                    className="h-6 w-16 rounded border border-border bg-background px-1.5 font-mono text-xs text-foreground"
                  />
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => handleFitViewBox(false)}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "fitViewBox")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => handleFitViewBox(true)}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "fitViewBoxSquare")}
                </Button>
                <Separator className="my-0.5" />
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setOrganizePopoverOpen(false);
                    const res = removeEmptyGroups(activeTab.content);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      flashStatus(`${t(lang, "cleanedMsg")} (-${res.removed} <g>)`);
                    } else {
                      flashStatus(t(lang, "nothingToClean"));
                    }
                  }}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "removeEmptyGroups")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setOrganizePopoverOpen(false);
                    const res = removeHiddenElements(activeTab.content);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, null);
                      flashStatus(`${t(lang, "cleanedMsg")} (-${res.removed})`);
                    } else {
                      flashStatus(t(lang, "nothingToClean"));
                    }
                  }}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "removeHidden")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setOrganizePopoverOpen(false);
                    const res = flattenSingleChildGroups(activeTab.content);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, null);
                      flashStatus(`${t(lang, "cleanedMsg")} (${res.flattened} <g>)`);
                    } else {
                      flashStatus(t(lang, "nothingToClean"));
                    }
                  }}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "flattenGroups")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setOrganizePopoverOpen(false);
                    const res = deduplicateSvgIds(activeTab.content);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      flashStatus(`${t(lang, "cleanedMsg")} (${res.fixed} IDs)`);
                    } else {
                      flashStatus(t(lang, "nothingToClean"));
                    }
                  }}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "deduplicateIds")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setOrganizePopoverOpen(false);
                    const res = bakeSimpleTransforms(activeTab.content);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      flashStatus(`${t(lang, "cleanedMsg")} (${res.baked} transforms)`);
                    } else {
                      flashStatus(t(lang, "nothingToClean"));
                    }
                  }}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "bakeTransforms")}
                </Button>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>

          <Popover isOpen={optimizePopoverOpen} onOpenChange={setOptimizePopoverOpen}>
            <Popover.Trigger>
              <Button size="sm" variant="secondary" className="text-[13px]">
                <Sparkles className="h-3.5 w-3.5" />
                {t(lang, "optimize")}
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </Popover.Trigger>
            <Popover.Content placement="bottom start" className="w-60 p-2.5">
              <Popover.Dialog className="flex flex-col gap-2 text-xs">
                <Checkbox isSelected={optPreserveIds} onChange={setOptPreserveIds}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-2 select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "optimizePreserveIds")}</span>
                  </Checkbox.Content>
                </Checkbox>
                <Checkbox isSelected={optPreserveViewBox} onChange={setOptPreserveViewBox}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-2 select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "optimizePreserveViewBox")}</span>
                  </Checkbox.Content>
                </Checkbox>
                <Checkbox isSelected={optSafeMode} onChange={setOptSafeMode}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-2 select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "optimizeSafeMode")}</span>
                  </Checkbox.Content>
                </Checkbox>
                <Checkbox isSelected={optMultipass} onChange={setOptMultipass}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-2 select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "optimizeMultipass")}</span>
                  </Checkbox.Content>
                </Checkbox>
                <Separator className="my-0.5" />
                <Button size="sm" variant="primary" onPress={() => void handleOptimize()}>
                  <Sparkles className="h-3.5 w-3.5" />
                  {t(lang, "optimizeQuick")}
                </Button>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>

          <Popover isOpen={copyPopoverOpen} onOpenChange={setCopyPopoverOpen}>
            <Popover.Trigger>
              <Button size="sm" variant="secondary" className="text-[13px]">
                <Copy className="h-3.5 w-3.5" />
                {t(lang, "copy")}
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </Popover.Trigger>
            <Popover.Content placement="bottom start" className="min-w-48 p-1.5">
              <Popover.Dialog className="flex flex-col gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => void handleCopyText(activeTab.content, "SVG")}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "copySvg")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => void handleCopyPng()}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "copyPng")}
                </Button>
                <Separator className="my-0.5" />
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    const stem = activeTab.name
                      .replace(/\.svgz?$/i, "")
                      .replace(/[^a-zA-Z0-9]+/g, " ")
                      .trim();
                    const comp =
                      stem
                        .split(/\s+/)
                        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
                        .join("")
                        .replace(/^[0-9]/, "Icon$&") || "SvgIcon";
                    void handleCopyText(convertSvgToJsx(activeTab.content, comp), "React JSX");
                  }}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "copyJsx")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => void handleCopyText(convertSvgToVue(activeTab.content), "Vue SFC")}
                  className="justify-start text-[13px]"
                >
                  {t(lang, "copyVue")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() =>
                    void handleCopyText(convertSvgToDataUri(activeTab.content), "CSS Data URI")
                  }
                  className="justify-start text-[13px]"
                >
                  {t(lang, "copyDataUri")}
                </Button>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>

          <Button
            size="sm"
            variant="primary"
            onPress={() => setExportOpen(true)}
            className="text-[13px]"
          >
            <Download className="h-3.5 w-3.5" />
            {t(lang, "export")}
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant={wireframe ? "primary" : "ghost"}
            isIconOnly
            onPress={() => setWireframe((v) => !v)}
            aria-label={t(lang, "wireframeMode")}
          >
            <Grid2x2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              const order: CanvasBgMode[] = ["auto", "light", "dark", "gray"];
              setCanvasBg((cur) => order[(order.indexOf(cur) + 1) % order.length]);
            }}
            className="px-1.5 text-xs text-muted"
          >
            {canvasBg === "auto"
              ? t(lang, "canvasBgAuto")
              : canvasBg === "light"
                ? t(lang, "canvasBgLight")
                : canvasBg === "dark"
                  ? t(lang, "canvasBgDark")
                  : t(lang, "canvasBgGray")}
          </Button>
          <Button
            size="sm"
            variant={showCode ? "primary" : "ghost"}
            onPress={toggleCode}
            className="text-[13px]"
          >
            <Code2 className="h-3.5 w-3.5" />
            {t(lang, "code")}
          </Button>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            onPress={() => setZoom(zoom / 1.2)}
            aria-label={t(lang, "zoomOut")}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            onPress={() => canvasRef.current?.fitToViewport()}
            aria-label={t(lang, "fitToView")}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            onPress={resetView}
            aria-label={t(lang, "resetView")}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            onPress={() => setZoom(zoom * 1.2)}
            aria-label={t(lang, "zoomIn")}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            size="sm"
            variant="ghost"
            onPress={toggleLang}
            aria-label={t(lang, "switchLang")}
            className="px-2 font-mono text-[13px]"
          >
            <Languages className="h-3.5 w-3.5" />
            {lang === "zh" ? "中文" : "EN"}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            onPress={toggleTheme}
            aria-label={t(lang, "toggleTheme")}
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </header>

      {/* Multi-File Tabs */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-background px-2 py-1">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          const isDirty = tab.content !== tab.savedContent;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`group flex shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1 text-[13px] transition-colors ${
                isActive
                  ? "bg-default font-medium text-foreground"
                  : "text-muted hover:bg-default/40 hover:text-foreground"
              }`}
            >
              <span className="max-w-44 truncate">
                {tab.name}
                {isDirty ? " •" : ""}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseTab(tab.id);
                }}
                className="rounded p-0.5 opacity-60 hover:bg-default-foreground/10 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* External File Change Reload Banner */}
      {externalChangedPath && externalChangedPath === activeTab.filePath && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-warning/40 bg-warning/15 px-3 py-1.5 text-xs text-foreground">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 text-warning" />
            <span>{t(lang, "externalChangeBanner")}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="primary"
              onPress={() => void handleReloadExternal()}
              className="h-6 px-2 text-xs"
            >
              <RefreshCw className="h-3 w-3" />
              {t(lang, "reloadFile")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                invoke<number>("get_file_mtime", { path: externalChangedPath })
                  .then((mtime) => fileMtimesRef.current.set(externalChangedPath, mtime))
                  .catch(() => {});
                setExternalChangedPath(null);
              }}
              className="h-6 px-2 text-xs"
            >
              {t(lang, "ignoreChange")}
            </Button>
          </div>
        </div>
      )}

      {/* Main 3-Pane Workspace or Folder Gallery */}
      {galleryState ? (
        <GalleryView
          dirPath={galleryState.dirPath}
          files={galleryState.files}
          lang={lang}
          theme={theme}
          onOpenFile={(path) => {
            void openFilesFromPaths([path]);
          }}
          onOpenGeneratedSvg={(name, content) => {
            openTab(null, content, name);
            setGalleryState(null);
          }}
          onClose={() => setGalleryState(null)}
          onStatus={flashStatus}
        />
      ) : (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left: Layer Tree & Global Color Palette */}
          <aside className="flex min-h-0 w-60 shrink-0 flex-col border-r border-border bg-surface/30">
            <div className="flex shrink-0 items-center border-b border-border px-1.5 py-1">
              <button
                type="button"
                onClick={() => {
                  setLeftTab("layers");
                  setHighlightedPaths([]);
                }}
                className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md py-1 text-xs font-semibold transition-colors ${
                  leftTab === "layers"
                    ? "bg-default text-foreground"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                {t(lang, "layers")}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab("colors")}
                className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md py-1 text-xs font-semibold transition-colors ${
                  leftTab === "colors"
                    ? "bg-default text-foreground"
                    : "text-muted hover:text-foreground"
                }`}
              >
                <Palette className="h-3.5 w-3.5" />
                {t(lang, "colors")}
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {leftTab === "colors" ? (
                <ColorPalettePanel
                  svgContent={activeTab.content}
                  lang={lang}
                  onHighlightPaths={setHighlightedPaths}
                  onSelectPaths={(paths) => setSelectedPaths(activeTab.id, paths)}
                  onReplaceColor={(fromColor, toColor) => {
                    const res = replaceSvgColor(activeTab.content, fromColor, toColor);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      flashStatus(
                        `${t(lang, "replacedColorMsg")}: ${fromColor} → ${toColor} (${res.replacements})`,
                      );
                    }
                  }}
                />
              ) : (
                <LayerTree
                  key={activeTab.id}
                  root={parsed.root}
                  lang={lang}
                  selectedPath={activeTab.selectedPath}
                  selectedPaths={activeTab.selectedPaths}
                  onSelect={(path) => setSelectedPath(activeTab.id, path)}
                  onSelectPaths={(paths) => setSelectedPaths(activeTab.id, paths)}
                  onToggleVisibility={(path) => {
                    const updated = toggleSvgNodeVisibility(activeTab.content, path);
                    if (updated) updateContent(activeTab.id, updated);
                  }}
                  onDelete={(path) => {
                    const updated = deleteSvgNode(activeTab.content, path);
                    if (updated) {
                      updateContent(activeTab.id, updated);
                      setSelectedPath(activeTab.id, null);
                    }
                  }}
                  onMergeChildGroup={(path) => {
                    const updated = mergeSvgGroupWithChild(activeTab.content, path);
                    if (updated) {
                      updateContent(activeTab.id, updated);
                      setSelectedPath(activeTab.id, path);
                    }
                  }}
                  onMergeParentGroup={(path) => {
                    const updated = mergeSvgGroupWithParent(activeTab.content, path);
                    if (updated) {
                      updateContent(activeTab.id, updated);
                      setSelectedPath(activeTab.id, path.slice(0, -1));
                    }
                  }}
                  onCreateChildElement={(path, tag: CreatableSvgTag) => {
                    const res = createSvgChildElement(activeTab.content, path, tag);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.childPath);
                    }
                  }}
                  onFillBackground={() => {
                    const res = createSvgBackgroundRect(activeTab.content);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.childPath);
                    }
                  }}
                  onRenameId={(path, nextId) => {
                    const trimmed = nextId.trim();
                    if (trimmed && isSvgIdDuplicate(activeTab.content, path, trimmed)) {
                      flashStatus(`${t(lang, "duplicateIdWarning")}: #${trimmed}`);
                    }
                    const updated = updateSvgNodeAttribute(activeTab.content, path, "id", trimmed);
                    if (updated) updateContent(activeTab.id, updated);
                  }}
                  onSplitPath={(path, count) => {
                    const targetNode = findNodeInTree(parsed.root, path);
                    const d = targetNode?.tag === "path" ? targetNode.attributes.d : undefined;
                    if (!d) return;

                    const tabId = activeTab.id;
                    const snapshot = activeTab.content;
                    void (async () => {
                      try {
                        const parts = await invoke<string[] | null>("split_svg_path_data", {
                          d,
                          count,
                        });
                        if (!parts || parts.length < 2) return;
                        const currentTab = useEditorStore
                          .getState()
                          .tabs.find((item) => item.id === tabId);
                        if (!currentTab || currentTab.content !== snapshot) return;
                        const updated = replaceSvgPathNodeWithParts(snapshot, path, parts);
                        if (updated) {
                          updateContent(tabId, updated);
                          setSelectedPath(tabId, path);
                        }
                      } catch (err) {
                        flashStatus(`Split path failed: ${err}`);
                      }
                    })();
                  }}
                  onMoveUp={(path) => {
                    const res = moveSvgNodeUp(activeTab.content, path);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.newPath);
                    }
                  }}
                  onMoveDown={(path) => {
                    const res = moveSvgNodeDown(activeTab.content, path);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.newPath);
                    }
                  }}
                  onMoveToEdge={(path, edge) => {
                    const res = moveSvgNodeToEdge(activeTab.content, path, edge);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.newPath);
                    }
                  }}
                  onMoveRelative={(sourcePath, targetPath, position) => {
                    const res = moveSvgNodeRelative(
                      activeTab.content,
                      sourcePath,
                      targetPath,
                      position,
                    );
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.newPath);
                    }
                  }}
                  onGroupPaths={(paths) => {
                    const res = groupSvgNodes(activeTab.content, paths);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPath(activeTab.id, res.groupPath);
                    }
                  }}
                  onUngroupPath={(path) => {
                    const res = ungroupSvgNode(activeTab.content, path);
                    if (res) {
                      updateContent(activeTab.id, res.content);
                      setSelectedPaths(activeTab.id, res.childPaths);
                    }
                  }}
                  onBatchDelete={(paths) => {
                    const updated = batchDeleteSvgNodes(activeTab.content, paths);
                    if (updated) {
                      updateContent(activeTab.id, updated);
                      setSelectedPath(activeTab.id, null);
                    }
                  }}
                  onBatchSetVisibility={(paths, visible) => {
                    const updated = batchSetSvgNodesVisibility(activeTab.content, paths, visible);
                    if (updated) updateContent(activeTab.id, updated);
                  }}
                  onBatchRecolor={(paths, color) => {
                    const updated = batchRecolorSvgNodes(activeTab.content, paths, "fill", color);
                    if (updated) updateContent(activeTab.id, updated);
                  }}
                  onSetTimelineRole={(path, role) => {
                    const updated = updateSvgNodeAttribute(
                      activeTab.content,
                      path,
                      "data-timeline",
                      role,
                    );
                    if (updated) updateContent(activeTab.id, updated);
                  }}
                />
              )}
            </div>
          </aside>

          {/* Center: Canvas + Optional Code Split */}
          <section className="flex min-h-0 min-w-0 flex-1">
            <div className="relative min-h-0 min-w-0 flex-1">
              <SvgCanvas
                ref={canvasRef}
                svgContent={activeTab.content}
                theme={theme}
                lang={lang}
                zoom={zoom}
                pan={pan}
                wireframe={wireframe}
                canvasBg={canvasBg}
                selectedPath={activeTab.selectedPath}
                highlightedPaths={
                  highlightedPaths.length > 0
                    ? highlightedPaths
                    : activeTab.selectedPaths.length > 1
                      ? activeTab.selectedPaths
                      : undefined
                }
                timelineState={timelineState}
                onChromaticRoundsChange={(nextRounds) => {
                  setChromaticRounds((prev) => {
                    if (prev.size === nextRounds.size) {
                      let same = true;
                      for (const [k, v] of nextRounds) {
                        if (prev.get(k) !== v) {
                          same = false;
                          break;
                        }
                      }
                      if (same) return prev;
                    }
                    return nextRounds;
                  });
                }}
                onDraftKeysChange={(nextDrafts) => {
                  setDraftKeys((prev) => {
                    if (prev.size === nextDrafts.size) {
                      let same = true;
                      for (const k of nextDrafts) {
                        if (!prev.has(k)) {
                          same = false;
                          break;
                        }
                      }
                      if (same) return prev;
                    }
                    return nextDrafts;
                  });
                }}
                onZoomChange={setZoom}
                onPanChange={setPan}
                onSelectPath={(path) => setSelectedPath(activeTab.id, path)}
                onMoveElement={(path, transform) => {
                  const updated = updateSvgNodeAttribute(
                    activeTab.content,
                    path,
                    "transform",
                    transform,
                  );
                  if (updated) updateContent(activeTab.id, updated);
                }}
              />
            </div>

            {showCode && (
              <div className="flex min-h-0 w-[42%] flex-col border-l border-border bg-background">
                <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-xs font-semibold tracking-wider text-muted uppercase">
                  <span>{t(lang, "svgSource")}</span>
                  <div className="flex items-center gap-2">
                    {!parsed.valid && (
                      <span className="max-w-40 truncate font-normal text-danger normal-case">
                        {parsed.error}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => {
                        const pretty = prettifySvgXml(activeTab.content);
                        if (pretty) updateContent(activeTab.id, pretty);
                      }}
                      className="h-6 px-2 text-[11px] normal-case"
                    >
                      <AlignLeft className="h-3 w-3" />
                      {t(lang, "prettifyXml")}
                    </Button>
                  </div>
                </div>
                <div className="flex min-h-0 flex-1 overflow-hidden">
                  <div
                    ref={codeGutterRef}
                    aria-hidden="true"
                    className="w-10 shrink-0 overflow-hidden border-r border-border/60 bg-surface/40 py-3 pr-2 text-right font-mono text-xs leading-[21px] text-muted/60 select-none"
                  >
                    {activeTab.content.split("\n").map((_, i) => (
                      <div key={i}>{i + 1}</div>
                    ))}
                  </div>
                  <textarea
                    ref={codeTextareaRef}
                    value={activeTab.content}
                    onChange={(e) => updateContent(activeTab.id, e.target.value)}
                    onScroll={(e) => {
                      if (codeGutterRef.current) {
                        codeGutterRef.current.scrollTop = e.currentTarget.scrollTop;
                      }
                    }}
                    spellCheck={false}
                    className="w-full flex-1 resize-none bg-transparent p-3 font-mono text-[13px] leading-[21px] text-foreground focus:outline-none"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Right: Inspector */}
          <aside className="flex min-h-0 w-64 shrink-0 flex-col border-l border-border bg-surface/30">
            <div className="border-b border-border px-3 py-2 text-xs font-semibold tracking-wider text-muted uppercase">
              {t(lang, "inspector")}
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <InspectorPanel
                root={parsed.root}
                svgContent={activeTab.content}
                lang={lang}
                selectedNode={selectedNode}
                onUpdateAttr={(path, attr, value) => {
                  const updated = updateSvgNodeAttribute(activeTab.content, path, attr, value);
                  if (updated) updateContent(activeTab.id, updated);
                }}
                onUpdateTextContent={(path, value) => {
                  const updated = updateSvgNodeTextContent(activeTab.content, path, value);
                  if (updated) updateContent(activeTab.id, updated);
                }}
                onDuplicateNode={(path) => {
                  const res = duplicateSvgNode(activeTab.content, path);
                  if (res) {
                    updateContent(activeTab.id, res.content);
                    setSelectedPath(activeTab.id, res.newPath);
                  }
                }}
                onFlipNode={(path, axis) => {
                  const center = canvasRef.current?.getElementCenter(path) ?? undefined;
                  const updated = flipSvgNode(activeTab.content, path, axis, center);
                  if (updated) updateContent(activeTab.id, updated);
                }}
                onUpdateGradientStop={(gradientPath, stopIndex, attr, value) => {
                  const updated = updateGradientStop(
                    activeTab.content,
                    gradientPath,
                    stopIndex,
                    attr,
                    value,
                  );
                  if (updated) updateContent(activeTab.id, updated);
                }}
              />
            </div>
          </aside>
        </main>
      )}

      {showTimeline && !galleryState && (
        <TimelineBar
          lang={lang}
          totalNodes={playablePaths.length}
          steps={timelineSteps}
          currentStep={timelineStep}
          isPlaying={timelinePlaying}
          isRecording={timelineRecording}
          stepMs={effectiveStepMs}
          isCustomStepMs={customStepMs !== null}
          strokeAnim={timelineStrokeAnim}
          sketchRetry={timelineSketchRetry}
          lengthWeighted={timelineLengthWeighted}
          colorMode={timelineColorMode}
          orderMode={timelineOrderMode}
          onTogglePlay={() => {
            if (timelinePlaying) {
              setTimelinePlaying(false);
            } else {
              if (timelineStep >= timelineSteps.length) {
                setTimelineStep(0);
              }
              setTimelinePlaying(true);
            }
          }}
          onReplay={() => {
            setTimelineStep(0);
            setTimelinePlaying(true);
          }}
          onStepChange={(step) => {
            setTimelinePlaying(false);
            setTimelineStep(step);
          }}
          onStepMsChange={(ms) => setCustomStepMs(ms)}
          onResetAutoStepMs={() => setCustomStepMs(null)}
          onStrokeAnimChange={setTimelineStrokeAnim}
          onSketchRetryChange={(val) => {
            setTimelinePlaying(false);
            setTimelineSketchRetry(val);
          }}
          onLengthWeightedChange={setTimelineLengthWeighted}
          onColorModeChange={(mode) => {
            setTimelinePlaying(false);
            setTimelineColorMode(mode);
          }}
          onOrderModeChange={(mode) => {
            setTimelinePlaying(false);
            setTimelineOrderMode(mode);
          }}
          onApplyOrderToDom={() => {
            const updated = applyOrderToSvgDom(activeTab.content, playablePaths);
            if (updated) {
              updateContent(activeTab.id, updated);
              setTimelineOrderMode("dom");
              flashStatus(t(lang, "cleanedMsg"));
            }
          }}
          onExportAnimatedSvg={() => void handleExportAnimatedSvg()}
          onRecordWebm={handleRecordWebm}
          onClose={() => {
            setTimelinePlaying(false);
            setShowTimeline(false);
          }}
        />
      )}

      {/* Status Bar */}
      <footer className="flex shrink-0 items-center justify-between border-t border-border bg-surface/40 px-3 py-1 font-mono text-xs text-muted">
        <div className="truncate">
          {statusMessage ?? activeTab.filePath ?? t(lang, "unsavedDoc")}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span>
            {parsed.width || "auto"} × {parsed.height || "auto"}
          </span>
          <span>{(contentBytes / 1024).toFixed(2)} KB</span>
        </div>
      </footer>

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-50 m-2 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-center">
            <Upload className="h-10 w-10 text-accent" />
            <div className="text-[15px] font-semibold">{t(lang, "dropTitle")}</div>
            <div className="text-[13px] text-muted">{t(lang, "dropSubtitle")}</div>
          </div>
        </div>
      )}

      <ExportModal
        isOpen={exportOpen}
        onOpenChange={setExportOpen}
        svgContent={activeTab.content}
        defaultFileName={activeTab.name}
        lang={lang}
        onExported={flashStatus}
      />
    </div>
  );
}

export default App;
