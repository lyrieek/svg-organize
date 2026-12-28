import { Button } from "@heroui/react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  CheckSquare,
  Download,
  FolderOpen,
  Layers,
  Search,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Lang, t } from "../i18n";
import { buildSvgSprite } from "../utils/svgOrganize";

interface GalleryItem {
  path: string;
  name: string;
  content: string | null;
  blobUrl: string | null;
}

interface GalleryViewProps {
  dirPath: string;
  files: string[];
  lang: Lang;
  theme: "dark" | "light";
  onOpenFile: (path: string) => void;
  onOpenGeneratedSvg: (name: string, content: string) => void;
  onClose: () => void;
  onStatus: (msg: string) => void;
}

type GalleryBg = "checker" | "light" | "dark";

export function GalleryView({
  dirPath,
  files,
  lang,
  theme,
  onOpenFile,
  onOpenGeneratedSvg,
  onClose,
  onStatus,
}: GalleryViewProps) {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [query, setQuery] = useState("");
  const [thumbSize, setThumbSize] = useState(112);
  const [bgMode, setBgMode] = useState<GalleryBg>("checker");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    const initial: GalleryItem[] = files.map((path) => ({
      path,
      name: path.split(/[/\\]/).pop() ?? path,
      content: null,
      blobUrl: null,
    }));
    setItems(initial);
    setSelected(new Set());

    void (async () => {
      const batchSize = 12;
      for (let i = 0; i < files.length; i += batchSize) {
        if (cancelled) return;
        const slice = files.slice(i, i + batchSize);
        const loaded = await Promise.all(
          slice.map(async (path) => {
            try {
              const content = await invoke<string>("read_svg_file", { path });
              const blob = new Blob([content], { type: "image/svg+xml;charset=utf-8" });
              const blobUrl = URL.createObjectURL(blob);
              createdUrls.push(blobUrl);
              return { path, content, blobUrl };
            } catch {
              return { path, content: null, blobUrl: null };
            }
          }),
        );
        if (cancelled) return;
        const byPath = new Map(loaded.map((l) => [l.path, l]));
        setItems((prev) =>
          prev.map((item) => {
            const hit = byPath.get(item.path);
            return hit ? { ...item, content: hit.content, blobUrl: hit.blobUrl } : item;
          }),
        );
      }
    })();

    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [files]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.name.toLowerCase().includes(q));
  }, [items, query]);

  const targetItems = useMemo(() => {
    if (selected.size === 0) return filteredItems;
    return filteredItems.filter((item) => selected.has(item.path));
  }, [filteredItems, selected]);

  const toggleSelect = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleBatchOptimize = async () => {
    if (busy || targetItems.length === 0) return;
    setBusy(true);
    let okCount = 0;
    let totalSaved = 0;
    try {
      for (const item of targetItems) {
        const content =
          item.content ?? (await invoke<string>("read_svg_file", { path: item.path }));
        const res = await invoke<{
          data: string;
          originalBytes: number;
          optimizedBytes: number;
        }>("optimize_svg", { svgContent: content });
        await invoke("write_svg_file", { path: item.path, content: res.data });
        totalSaved += Math.max(0, res.originalBytes - res.optimizedBytes);
        okCount++;
      }
      onStatus(
        `${t(lang, "galleryDone")}: ${okCount} files (${t(lang, "savedPct")} ${(totalSaved / 1024).toFixed(1)} KB)`,
      );
    } catch (err) {
      onStatus(`Batch optimize failed: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const handleBatchExportPng = async () => {
    if (busy || targetItems.length === 0) return;
    const outDir = await open({ directory: true });
    if (!outDir || Array.isArray(outDir)) return;

    setBusy(true);
    let okCount = 0;
    try {
      for (const item of targetItems) {
        const content =
          item.content ?? (await invoke<string>("read_svg_file", { path: item.path }));
        const stem = item.name.replace(/\.svgz?$/i, "");
        const sep = outDir.includes("\\") ? "\\" : "/";
        const outputPath = `${outDir}${sep}${stem}.png`;
        await invoke("export_svg", {
          svgContent: content,
          outputPath,
          format: "png",
          scale: 2,
          width: null,
          height: null,
          quality: 90,
          background: null,
        });
        okCount++;
      }
      onStatus(`${t(lang, "galleryDone")}: ${okCount} PNG -> ${outDir}`);
    } catch (err) {
      onStatus(`Batch export failed: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const handleBuildSprite = async () => {
    if (busy || targetItems.length === 0) return;
    setBusy(true);
    try {
      const loaded: Array<{ name: string; content: string }> = [];
      for (const item of targetItems) {
        const content =
          item.content ?? (await invoke<string>("read_svg_file", { path: item.path }));
        loaded.push({ name: item.name, content });
      }
      const sprite = buildSvgSprite(loaded);
      const targetPath = await save({
        defaultPath: "sprite.svg",
        filters: [{ name: "SVG Sprite", extensions: ["svg"] }],
      });
      if (targetPath) {
        await invoke("write_svg_file", { path: targetPath, content: sprite });
        onStatus(`${t(lang, "savedTo")} ${targetPath}`);
      } else {
        onOpenGeneratedSvg("sprite.svg", sprite);
      }
    } catch (err) {
      onStatus(`Sprite failed: ${err}`);
    } finally {
      setBusy(false);
    }
  };

  const cardBgClass =
    bgMode === "light"
      ? "bg-white"
      : bgMode === "dark"
        ? "bg-zinc-900"
        : theme === "dark"
          ? "checkerboard-dark"
          : "checkerboard-light";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Gallery Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/50 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="sm" variant="secondary" onPress={onClose} className="text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            {t(lang, "galleryClose")}
          </Button>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-72 truncate font-mono">{dirPath}</span>
            <span className="shrink-0">({filteredItems.length})</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(lang, "gallerySearch")}
              className="h-7 w-44 rounded-md border border-border bg-background pr-6 pl-7 text-xs text-foreground focus:border-accent focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-1.5 text-muted hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Thumbnail size */}
          <input
            type="range"
            min={64}
            max={180}
            value={thumbSize}
            onChange={(e) => setThumbSize(Number(e.target.value))}
            className="w-20 accent-accent"
          />

          {/* Background mode */}
          <div className="flex items-center rounded-md border border-border bg-default/40 p-0.5 text-[11px]">
            {(["checker", "light", "dark"] as GalleryBg[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setBgMode(m)}
                className={`cursor-pointer rounded px-2 py-0.5 capitalize ${
                  bgMode === m
                    ? "bg-accent text-accent-foreground"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="ghost"
            onPress={() =>
              selected.size === filteredItems.length
                ? setSelected(new Set())
                : setSelected(new Set(filteredItems.map((i) => i.path)))
            }
            className="text-xs"
          >
            {selected.size === filteredItems.length && filteredItems.length > 0
              ? t(lang, "galleryClearSelect")
              : t(lang, "gallerySelectAll")}
          </Button>

          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy || targetItems.length === 0}
            onPress={() => void handleBatchOptimize()}
            className="text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t(lang, "galleryBatchOptimize")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy || targetItems.length === 0}
            onPress={() => void handleBatchExportPng()}
            className="text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            {t(lang, "galleryBatchExport")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            isDisabled={busy || targetItems.length === 0}
            onPress={() => void handleBuildSprite()}
            className="text-xs"
          >
            <Layers className="h-3.5 w-3.5" />
            {t(lang, "galleryExportSprite")}
          </Button>
        </div>
      </div>

      {/* Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {filteredItems.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted">
            {t(lang, "galleryEmpty")}
          </div>
        ) : (
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize + 36}px, 1fr))`,
            }}
          >
            {filteredItems.map((item) => {
              const isChecked = selected.has(item.path);
              return (
                <div
                  key={item.path}
                  onClick={() => onOpenFile(item.path)}
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border transition-colors ${
                    isChecked
                      ? "border-accent ring-1 ring-accent"
                      : "border-border hover:border-accent/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelect(item.path);
                    }}
                    className={`absolute top-1.5 left-1.5 z-10 rounded bg-background/80 p-0.5 text-foreground backdrop-blur transition-opacity ${
                      isChecked ? "text-accent opacity-100" : "opacity-0 group-hover:opacity-100"
                    }`}
                  >
                    {isChecked ? (
                      <CheckSquare className="h-4 w-4" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                  <div
                    style={{ height: `${thumbSize}px` }}
                    className={`flex items-center justify-center p-3 ${cardBgClass}`}
                  >
                    {item.blobUrl ? (
                      <img
                        src={item.blobUrl}
                        alt={item.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-muted">...</span>
                    )}
                  </div>
                  <div className="truncate border-t border-border bg-surface/60 px-2 py-1.5 font-mono text-xs text-foreground">
                    {item.name}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
