import { Button, Popover, Separator } from "@heroui/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ChevronDown,
  Code2,
  Download,
  Film,
  FolderOpen,
  Languages,
  Moon,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";

import { ExportModal } from "./components/ExportModal";
import { InspectorPanel } from "./components/InspectorPanel";
import { LayerTree } from "./components/LayerTree";
import { SvgCanvas } from "./components/SvgCanvas";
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
  buildTimelineSteps,
  collectPlayableGroups,
  computeNodeComplexityWeights,
  getDefaultTimelineStepMs,
  getTimelineStepDurationMs,
  MAX_TIMELINE_NODES,
  TimelineColorMode,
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
    openTab,
    closeTab,
    setActiveTab,
    updateContent,
    markSaved,
    undo,
    redo,
    setSelectedPath,
    setZoom,
    setPan,
    resetView,
    toggleCode,
    toggleTheme,
    toggleLang,
    setStatusMessage,
  } = useEditorStore();

  const [exportOpen, setExportOpen] = useState(false);
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [timelineStep, setTimelineStep] = useState(0);
  const [customStepMs, setCustomStepMs] = useState<number | null>(null);
  const [timelineStrokeAnim, setTimelineStrokeAnim] = useState(true);
  const [timelineSketchRetry, setTimelineSketchRetry] = useState(true);
  const [timelineLengthWeighted, setTimelineLengthWeighted] = useState(true);
  const [timelineColorMode, setTimelineColorMode] = useState<TimelineColorMode>("group");
  const [chromaticRounds, setChromaticRounds] = useState<Map<string, number>>(() => new Map());
  const [draftKeys, setDraftKeys] = useState<Set<string>>(() => new Set());

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  const parsed = useMemo(() => parseSvgTree(activeTab.content), [activeTab.content]);

  const playableGroups = useMemo(() => collectPlayableGroups(parsed.root), [parsed.root]);

  const playablePaths = useMemo(() => playableGroups.flat(), [playableGroups]);

  const chromaticKeys = useMemo(() => new Set(chromaticRounds.keys()), [chromaticRounds]);

  const activeDraftKeys = useMemo(
    () => (timelineStrokeAnim && timelineSketchRetry ? draftKeys : new Set<string>()),
    [timelineStrokeAnim, timelineSketchRetry, draftKeys],
  );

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

  const openFilesFromPaths = useCallback(
    async (paths: string[]) => {
      const supported = paths.filter((p) => isSupportedSvgFileName(p));
      if (paths.length > 0 && supported.length === 0) {
        flashStatus(t(lang, "unsupportedDrop"));
        return;
      }
      for (const path of supported) {
        try {
          const content = await invoke<string>("read_svg_file", { path });
          openTab(path, content);
          flashStatus(`${t(lang, "openedFile")}: ${path.split(/[/\\]/).pop()}`);
        } catch (err) {
          flashStatus(`${t(lang, "openFailed")}: ${err}`);
        }
      }
    },
    [openTab, flashStatus, lang],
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

    return () => {
      void unlistenPromise.then((unlisten) => unlisten?.());
      if (unlistenDrag) unlistenDrag();
    };
  }, [openFilesFromPaths]);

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
    markSaved(activeTab.id);
    flashStatus(`${t(lang, "savedFile")} ${activeTab.name}`);
  }, [activeTab, handleSaveAs, markSaved, flashStatus, lang]);

  const handleOptimize = useCallback(async () => {
    const tabId = activeTab.id;
    const snapshot = activeTab.content;
    try {
      const res = await invoke<{
        data: string;
        originalBytes: number;
        optimizedBytes: number;
      }>("optimize_svg", { svgContent: snapshot });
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
  }, [activeTab.id, activeTab.content, updateContent, flashStatus, lang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
      } else if (
        key === "z" &&
        !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        if (e.shiftKey) redo(activeTab.id);
        else undo(activeTab.id);
      } else if (
        key === "y" &&
        !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        redo(activeTab.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab.id, handleOpenDialog, handleSave, handleSaveAs, redo, undo]);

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
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void handleOptimize()}
            className="text-[13px]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t(lang, "optimize")}
          </Button>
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
                  closeTab(tab.id);
                }}
                className="rounded p-0.5 opacity-60 hover:bg-default-foreground/10 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Main 3-Pane Workspace */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left: Layer Tree */}
        <aside className="flex min-h-0 w-56 shrink-0 flex-col border-r border-border bg-surface/30">
          <div className="border-b border-border px-3 py-2 text-xs font-semibold tracking-wider text-muted uppercase">
            {t(lang, "layers")}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <LayerTree
              key={activeTab.id}
              root={parsed.root}
              lang={lang}
              selectedPath={activeTab.selectedPath}
              onSelect={(path) => setSelectedPath(activeTab.id, path)}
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
                    const currentTab = useEditorStore.getState().tabs.find((item) => item.id === tabId);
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
            />
          </div>
        </aside>

        {/* Center: Canvas + Optional Code Split */}
        <section className="flex min-h-0 min-w-0 flex-1">
          <div className="relative min-h-0 min-w-0 flex-1">
            <SvgCanvas
              svgContent={activeTab.content}
              theme={theme}
              lang={lang}
              zoom={zoom}
              pan={pan}
              selectedPath={activeTab.selectedPath}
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
              <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs font-semibold tracking-wider text-muted uppercase">
                <span>{t(lang, "svgSource")}</span>
                {!parsed.valid && (
                  <span className="max-w-52 truncate font-normal text-danger normal-case">
                    {parsed.error}
                  </span>
                )}
              </div>
              <textarea
                value={activeTab.content}
                onChange={(e) => updateContent(activeTab.id, e.target.value)}
                spellCheck={false}
                className="w-full flex-1 resize-none bg-transparent p-3 font-mono text-[13px] leading-relaxed text-foreground focus:outline-none"
              />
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
            />
          </div>
        </aside>
      </main>

      {showTimeline && (
        <TimelineBar
          lang={lang}
          totalNodes={playablePaths.length}
          steps={timelineSteps}
          currentStep={timelineStep}
          isPlaying={timelinePlaying}
          stepMs={effectiveStepMs}
          isCustomStepMs={customStepMs !== null}
          strokeAnim={timelineStrokeAnim}
          sketchRetry={timelineSketchRetry}
          lengthWeighted={timelineLengthWeighted}
          colorMode={timelineColorMode}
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
