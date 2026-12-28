import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Eye,
  EyeOff,
  FolderPlus,
  Group,
  PaintBucket,
  Pencil,
  Plus,
  Scissors,
  Search,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import {
  CSSProperties,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { Lang, t } from "../i18n";
import { CreatableSvgTag, SvgNodeInfo } from "../utils/svgDom";

interface LayerTreeProps {
  root: SvgNodeInfo | null;
  lang: Lang;
  selectedPath: number[] | null;
  selectedPaths: number[][];
  onSelect: (path: number[]) => void;
  onSelectPaths: (paths: number[][]) => void;
  onToggleVisibility: (path: number[]) => void;
  onDelete: (path: number[]) => void;
  onMergeChildGroup: (path: number[]) => void;
  onMergeParentGroup: (path: number[]) => void;
  onCreateChildElement: (path: number[], tag: CreatableSvgTag) => void;
  onFillBackground: () => void;
  onRenameId: (path: number[], nextId: string) => void;
  onSplitPath: (path: number[], count: 2 | 3) => void;
  onMoveUp: (path: number[]) => void;
  onMoveDown: (path: number[]) => void;
  onMoveToEdge: (path: number[], edge: "front" | "back") => void;
  onMoveRelative: (
    sourcePath: number[],
    targetPath: number[],
    position: "before" | "after" | "inside",
  ) => void;
  onGroupPaths: (paths: number[][]) => void;
  onUngroupPath: (path: number[]) => void;
  onBatchDelete: (paths: number[][]) => void;
  onBatchSetVisibility: (paths: number[][], visible: boolean) => void;
  onBatchRecolor: (paths: number[][], color: string) => void;
  onSetTimelineRole: (path: number[], role: "" | "static" | "no-draft") => void;
}

type LayerFilter = "all" | "path" | "text" | "g" | "hidden";
type DropPosition = "before" | "after" | "inside";

interface FlatLayerRow {
  key: string;
  node: SvgNodeInfo;
  depth: number;
  canCollapse: boolean;
  isCollapsed: boolean;
  canMergeChild: boolean;
  canMergeParent: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  row: FlatLayerRow;
}

const GROUP_AUTO_COLLAPSE_THRESHOLD = 10;
const VIRTUAL_LIST_THRESHOLD = 500;
const ROW_HEIGHT = 28;
const OVERSCAN = 10;
const EMPTY_PAINT_VALUES = new Set(["", "none", "transparent", "inherit", "initial", "unset"]);

function pathToKey(path: number[]): string {
  return path.join("-");
}

function pathEquals(a: number[] | null, b: number[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function findNodeByPath(root: SvgNodeInfo | null, path: number[]): SvgNodeInfo | null {
  if (!root) return null;
  if (path.length === 0) return root;
  let current: SvgNodeInfo = root;
  for (const idx of path) {
    const child = current.children.find((c) => c.path[c.path.length - 1] === idx);
    if (!child) return null;
    current = child;
  }
  return current;
}

function normalizePaintValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (EMPTY_PAINT_VALUES.has(trimmed.toLowerCase())) return null;
  if (/^url\(/i.test(trimmed)) return "linear-gradient(135deg, #9ca3af, #e5e7eb)";
  return trimmed;
}

function extractStyleProp(
  styleStr: string | undefined,
  prop: "fill" | "stroke",
): string | undefined {
  if (!styleStr) return undefined;
  const parts = styleStr.split(";");
  for (const part of parts) {
    const colonIdx = part.indexOf(":");
    if (colonIdx === -1) continue;
    const key = part.slice(0, colonIdx).trim().toLowerCase();
    if (key === prop) {
      return part.slice(colonIdx + 1).trim();
    }
  }
  return undefined;
}

function getPaintColors(attributes: Record<string, string>): {
  fill: string | null;
  stroke: string | null;
} {
  const rawFill = attributes.fill ?? extractStyleProp(attributes.style, "fill");
  const rawStroke = attributes.stroke ?? extractStyleProp(attributes.style, "stroke");
  return {
    fill: normalizePaintValue(rawFill),
    stroke: normalizePaintValue(rawStroke),
  };
}

function buildInitialCollapsedGroups(root: SvgNodeInfo): Set<string> {
  let groupCount = 0;
  const allCollapsibleGroups: { key: string; depth: number }[] = [];

  function walk(node: SvgNodeInfo, depth: number) {
    if (node.tag === "g") {
      groupCount++;
      if (node.children.length > 0) {
        allCollapsibleGroups.push({ key: pathToKey(node.path), depth });
      }
    }
    for (const child of node.children) {
      walk(child, depth + 1);
    }
  }

  walk(root, 0);

  if (groupCount < GROUP_AUTO_COLLAPSE_THRESHOLD) {
    return new Set();
  }

  // If root only wraps 1-2 top-level <g> layers (common in Illustrator/Inkscape exports),
  // keep depth-1 groups expanded so the user doesn't see just a single collapsed row.
  const directGroupCount = root.children.filter((c) => c.tag === "g").length;
  const minCollapseDepth = directGroupCount <= 2 ? 2 : 1;

  const collapsed = new Set<string>();
  for (const g of allCollapsibleGroups) {
    if (g.depth >= minCollapseDepth) {
      collapsed.add(g.key);
    }
  }
  return collapsed;
}

const COLLAPSIBLE_TAGS = new Set([
  "g",
  "text",
  "clippath",
  "lineargradient",
  "radialgradient",
  "filter",
]);

function flattenVisibleTree(root: SvgNodeInfo, collapsedPaths: Set<string>): FlatLayerRow[] {
  const rows: FlatLayerRow[] = [];

  function walk(node: SvgNodeInfo, depth: number, parentNode: SvgNodeInfo | null) {
    const key = pathToKey(node.path);
    const canCollapse = COLLAPSIBLE_TAGS.has(node.tag) && node.children.length > 0;
    const isCollapsed = canCollapse && collapsedPaths.has(key);
    const canMergeChild =
      node.tag === "g" && node.children.length === 1 && node.children[0].tag === "g";
    const canMergeParent =
      node.tag === "g" &&
      parentNode !== null &&
      parentNode.tag === "g" &&
      parentNode.children.length === 1;
    const parentIdx = parentNode ? parentNode.children.indexOf(node) : -1;
    const canMoveUp = parentNode !== null && parentIdx > 0;
    const canMoveDown =
      parentNode !== null && parentIdx >= 0 && parentIdx < parentNode.children.length - 1;

    rows.push({
      key,
      node,
      depth,
      canCollapse,
      isCollapsed,
      canMergeChild,
      canMergeParent,
      canMoveUp,
      canMoveDown,
    });

    if (!isCollapsed) {
      for (const child of node.children) {
        walk(child, depth + 1, node);
      }
    }
  }

  walk(root, 0, null);
  return rows;
}

function PaintSwatch({ fill, stroke }: { fill: string | null; stroke: string | null }) {
  const style: CSSProperties = {};
  let className = "w-3 h-3 rounded-[2px] shrink-0";

  if (fill && stroke) {
    if (fill.startsWith("linear-gradient")) {
      style.backgroundImage = `linear-gradient(-45deg, transparent calc(50% - 1px), ${stroke} calc(50% - 1px), ${stroke} calc(50% + 1px), transparent calc(50% + 1px)), ${fill}`;
    } else {
      style.backgroundColor = fill;
      style.backgroundImage = `linear-gradient(-45deg, transparent calc(50% - 1px), ${stroke} calc(50% - 1px), ${stroke} calc(50% + 1px), transparent calc(50% + 1px))`;
    }
    className += " ring-1 ring-inset ring-foreground/20";
  } else if (fill) {
    if (fill.startsWith("linear-gradient")) {
      style.backgroundImage = fill;
    } else {
      style.backgroundColor = fill;
    }
    className += " ring-1 ring-inset ring-foreground/20";
  } else if (stroke) {
    style.backgroundImage = `linear-gradient(-45deg, transparent calc(50% - 1px), ${stroke} calc(50% - 1px), ${stroke} calc(50% + 1px), transparent calc(50% + 1px))`;
  }

  const titleParts: string[] = [];
  if (fill)
    titleParts.push(`fill: ${fill.startsWith("linear-gradient") ? "gradient/pattern" : fill}`);
  if (stroke)
    titleParts.push(
      `stroke: ${stroke.startsWith("linear-gradient") ? "gradient/pattern" : stroke}`,
    );

  return (
    <span className={className} style={style} title={titleParts.join(" · ")} aria-hidden="true" />
  );
}

const LayerRow = memo(function LayerRow({
  row,
  lang,
  isSelected,
  isRenaming,
  renameValue,
  dropPosition,
  onRowClick,
  onToggleCollapse,
  onToggleVisibility,
  onDelete,
  onContextMenu,
  onRenameValueChange,
  onCommitRename,
  onCancelRename,
  onDragStartRow,
  onDragOverRow,
  onDragLeaveRow,
  onDropRow,
  onDragEndRow,
}: {
  row: FlatLayerRow;
  lang: Lang;
  isSelected: boolean;
  isRenaming: boolean;
  renameValue: string;
  dropPosition: DropPosition | null;
  onRowClick: (path: number[], e: React.MouseEvent) => void;
  onToggleCollapse: (path: number[]) => void;
  onToggleVisibility: (path: number[]) => void;
  onDelete: (path: number[]) => void;
  onContextMenu: (x: number, y: number, row: FlatLayerRow) => void;
  onRenameValueChange: (val: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onDragStartRow: (path: number[]) => void;
  onDragOverRow: (row: FlatLayerRow, e: React.DragEvent) => void;
  onDragLeaveRow: (key: string) => void;
  onDropRow: (row: FlatLayerRow, e: React.DragEvent) => void;
  onDragEndRow: () => void;
}) {
  const { node, depth, canCollapse, isCollapsed } = row;
  const isRoot = node.path.length === 0;
  const isEmptyGroup = node.tag === "g" && node.children.length === 0;
  const { fill, stroke } = getPaintColors(node.attributes);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isRenaming) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isRenaming]);

  const dropClass =
    dropPosition === "before"
      ? "border-t-2 border-t-accent"
      : dropPosition === "after"
        ? "border-b-2 border-b-accent"
        : dropPosition === "inside"
          ? "ring-1 ring-inset ring-accent bg-accent/15"
          : "";

  return (
    <div
      draggable={!isRoot && !isRenaming}
      onDragStart={(e) => {
        if (isRoot || isRenaming) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", row.key);
        onDragStartRow(node.path);
      }}
      onDragOver={(e) => onDragOverRow(row, e)}
      onDragLeave={() => onDragLeaveRow(row.key)}
      onDrop={(e) => onDropRow(row, e)}
      onDragEnd={onDragEndRow}
      onClick={(e) => onRowClick(node.path, e)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e.clientX, e.clientY, row);
      }}
      onDoubleClick={
        canCollapse && !isRenaming
          ? (e) => {
              e.stopPropagation();
              onToggleCollapse(node.path);
            }
          : undefined
      }
      style={{ paddingLeft: `${depth * 14 + 8}px`, height: `${ROW_HEIGHT}px` }}
      className={`group flex cursor-pointer items-center justify-between rounded-md pr-2 text-[13px] transition-colors select-none ${
        isSelected
          ? "bg-accent/20 font-medium text-accent"
          : "text-foreground/85 hover:bg-default/50"
      } ${!node.visible ? "opacity-50" : ""} ${dropClass}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
        <span className="shrink-0 rounded bg-default/60 px-1.5 py-0.5 font-mono text-[11px] text-muted">
          {node.tag}
        </span>
        {isRenaming ? (
          <input
            ref={inputRef}
            type="text"
            value={renameValue}
            placeholder="id"
            onChange={(e) => onRenameValueChange(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onBlur={onCommitRename}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                onCommitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onCancelRename();
              }
            }}
            className="h-5 min-w-0 flex-1 rounded border border-accent bg-background px-1.5 font-mono text-xs text-foreground focus:outline-none"
          />
        ) : (
          <>
            <span className="truncate font-mono text-xs">
              {node.domId ? `#${node.domId}` : isRoot ? "(root)" : ""}
            </span>
            {isEmptyGroup && (
              <span className="shrink-0 text-[11px] text-muted/80">
                {t(lang, "emptyGroupLabel")}
              </span>
            )}
            {(fill || stroke) && <PaintSwatch fill={fill} stroke={stroke} />}
            {node.attributes["data-timeline"] === "static" && (
              <span className="shrink-0 rounded bg-warning/20 px-1 font-mono text-[10px] text-warning">
                static
              </span>
            )}
            {node.attributes["data-timeline"] === "no-draft" && (
              <span className="shrink-0 rounded bg-default/70 px-1 font-mono text-[10px] text-muted">
                no-draft
              </span>
            )}
          </>
        )}
      </div>

      {!isRoot && !isRenaming && (
        <div className="flex shrink-0 items-center gap-0.5">
          {canCollapse && (
            <button
              type="button"
              title={isCollapsed ? t(lang, "expandGroup") : t(lang, "collapseGroup")}
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse(node.path);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className={`rounded p-0.5 text-muted transition-opacity hover:bg-default hover:text-foreground ${
                isCollapsed ? "opacity-90" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            {!isEmptyGroup && (
              <button
                type="button"
                title={node.visible ? t(lang, "hideElement") : t(lang, "showElement")}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVisibility(node.path);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className="rounded p-0.5 text-muted hover:bg-default hover:text-foreground"
              >
                {node.visible ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              title={t(lang, "deleteElement")}
              onClick={(e) => {
                e.stopPropagation();
                onDelete(node.path);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className="rounded p-0.5 text-muted hover:bg-danger/20 hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

const CONTAINER_FLAT_TAGS: CreatableSvgTag[] = [
  "path",
  "rect",
  "text",
  "ellipse",
  "clipPath",
  "line",
];

const CONTAINER_OTHER_TAGS: CreatableSvgTag[] = [
  "circle",
  "linearGradient",
  "filter",
  "polygon",
  "polyline",
];

const CLIP_PATH_CHILD_TAGS: CreatableSvgTag[] = [
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polygon",
  "polyline",
];

function LayerContextMenu({
  menu,
  lang,
  selectedPaths,
  onClose,
  onToggleCollapse,
  onToggleVisibility,
  onDelete,
  onMergeChildGroup,
  onMergeParentGroup,
  onCreateChildElement,
  onFillBackground,
  onStartRename,
  onSplitPath,
  onMoveUp,
  onMoveDown,
  onMoveToEdge,
  onGroupPaths,
  onUngroupPath,
  onSetTimelineRole,
}: {
  menu: ContextMenuState;
  lang: Lang;
  selectedPaths: number[][];
  onClose: () => void;
  onToggleCollapse: (path: number[]) => void;
  onToggleVisibility: (path: number[]) => void;
  onDelete: (path: number[]) => void;
  onMergeChildGroup: (path: number[]) => void;
  onMergeParentGroup: (path: number[]) => void;
  onCreateChildElement: (path: number[], tag: CreatableSvgTag) => void;
  onFillBackground: () => void;
  onStartRename: (node: SvgNodeInfo) => void;
  onSplitPath: (path: number[], count: 2 | 3) => void;
  onMoveUp: (path: number[]) => void;
  onMoveDown: (path: number[]) => void;
  onMoveToEdge: (path: number[], edge: "front" | "back") => void;
  onGroupPaths: (paths: number[][]) => void;
  onUngroupPath: (path: number[]) => void;
  onSetTimelineRole: (path: number[], role: "" | "static" | "no-draft") => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y, openLeft: false });
  const [otherOpen, setOtherOpen] = useState(false);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    const left = Math.min(menu.x, maxLeft);
    const openLeft = left + rect.width + 216 > window.innerWidth;
    setPos({
      left,
      top: Math.min(menu.y, maxTop),
      openLeft,
    });
  }, [menu.x, menu.y]);

  useEffect(() => {
    setOtherOpen(false);
  }, [menu]);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    const handleBlur = () => onClose();

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("resize", handleBlur);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("resize", handleBlur);
    };
  }, [onClose]);

  const { row } = menu;
  const { node, canCollapse, isCollapsed, canMergeChild, canMergeParent, canMoveUp, canMoveDown } =
    row;
  const isRoot = node.path.length === 0;
  const isGroup = node.tag === "g";
  const canGroup = !isRoot;
  const groupTargetPaths =
    selectedPaths.length > 1 && selectedPaths.some((p) => pathEquals(p, node.path))
      ? selectedPaths
      : [node.path];
  const isEmptyGroup = node.tag === "g" && node.children.length === 0;
  const isContainer = node.tag === "svg" || node.tag === "g";
  const isText = node.tag === "text";
  const isClipPath = node.tag === "clippath";
  const pathDataLen = node.tag === "path" ? (node.attributes.d?.length ?? 0) : 0;
  const canSplit2 = pathDataLen > 150;
  const canSplit3 = pathDataLen > 300;
  const itemClass =
    "w-full flex items-center gap-2 px-2.5 py-1.5 text-[13px] rounded-md text-left transition-colors text-foreground/90 hover:bg-default/70 cursor-pointer";

  const renderAddItem = (tag: CreatableSvgTag, label?: string, isFolder = false) => (
    <button
      key={tag}
      type="button"
      role="menuitem"
      className={itemClass}
      onClick={() => {
        onCreateChildElement(node.path, tag);
        onClose();
      }}
    >
      {isFolder ? (
        <FolderPlus className="h-3.5 w-3.5 text-muted" />
      ) : (
        <Plus className="h-3.5 w-3.5 text-muted" />
      )}
      <span>{label ?? `${t(lang, "addPrefix")}${tag}`}</span>
    </button>
  );

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      className="fixed z-50 min-w-44 rounded-lg border border-border bg-surface p-1 shadow-lg backdrop-blur-md"
    >
      {canCollapse && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onToggleCollapse(node.path);
            onClose();
          }}
        >
          {isCollapsed ? (
            <ChevronRight className="h-3.5 w-3.5 text-muted" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          )}
          <span>{isCollapsed ? t(lang, "expandGroup") : t(lang, "collapseGroup")}</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          onStartRename(node);
          onClose();
        }}
      >
        <Pencil className="h-3.5 w-3.5 text-muted" />
        <span>{node.domId ? t(lang, "renameId") : t(lang, "setId")}</span>
      </button>

      {!isRoot && !isEmptyGroup && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onToggleVisibility(node.path);
            onClose();
          }}
        >
          {node.visible ? (
            <EyeOff className="h-3.5 w-3.5 text-muted" />
          ) : (
            <Eye className="h-3.5 w-3.5 text-muted" />
          )}
          <span>{node.visible ? t(lang, "hideElement") : t(lang, "showElement")}</span>
        </button>
      )}

      {canMoveUp && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onMoveUp(node.path);
            onClose();
          }}
        >
          <ArrowUp className="h-3.5 w-3.5 text-muted" />
          <span>{t(lang, "moveUp")}</span>
        </button>
      )}

      {canMoveDown && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onMoveDown(node.path);
            onClose();
          }}
        >
          <ArrowDown className="h-3.5 w-3.5 text-muted" />
          <span>{t(lang, "moveDown")}</span>
        </button>
      )}

      {!isRoot && (canMoveUp || canMoveDown) && (
        <>
          {canMoveDown && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                onMoveToEdge(node.path, "front");
                onClose();
              }}
            >
              <ChevronsDown className="h-3.5 w-3.5 text-muted" />
              <span>{t(lang, "bringToFront")}</span>
            </button>
          )}
          {canMoveUp && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                onMoveToEdge(node.path, "back");
                onClose();
              }}
            >
              <ChevronsUp className="h-3.5 w-3.5 text-muted" />
              <span>{t(lang, "sendToBack")}</span>
            </button>
          )}
        </>
      )}

      {canGroup && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onGroupPaths(groupTargetPaths);
            onClose();
          }}
        >
          <Group className="h-3.5 w-3.5 text-muted" />
          <span>{t(lang, "groupSelected")}</span>
        </button>
      )}

      {isGroup && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onUngroupPath(node.path);
            onClose();
          }}
        >
          <Ungroup className="h-3.5 w-3.5 text-muted" />
          <span>{t(lang, "ungroup")}</span>
        </button>
      )}

      {(isContainer || isText || isClipPath || canMergeChild || canMergeParent) && (
        <>
          <div className="my-1 border-t border-border" />
          {isContainer && (
            <>
              {isRoot && (
                <button
                  type="button"
                  role="menuitem"
                  className={itemClass}
                  onClick={() => {
                    onFillBackground();
                    onClose();
                  }}
                >
                  <PaintBucket className="h-3.5 w-3.5 text-muted" />
                  <span>{t(lang, "fillBackground")}</span>
                </button>
              )}
              {renderAddItem("g", t(lang, "addGroup"), true)}
              {CONTAINER_FLAT_TAGS.map((tag) => renderAddItem(tag))}
              <div
                className="relative"
                onMouseEnter={() => setOtherOpen(true)}
                onMouseLeave={() => setOtherOpen(false)}
              >
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={otherOpen}
                  className={`${itemClass} justify-between`}
                  onClick={() => setOtherOpen((prev) => !prev)}
                >
                  <span className="flex items-center gap-2">
                    <Plus className="h-3.5 w-3.5 text-muted" />
                    <span>{t(lang, "addOtherElements")}</span>
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted" />
                </button>
                {otherOpen && (
                  <div
                    role="menu"
                    className={`absolute top-0 ${
                      pos.openLeft ? "right-full mr-1" : "left-full ml-1"
                    } min-w-52 rounded-lg border border-border bg-surface p-1 shadow-lg backdrop-blur-md`}
                  >
                    {CONTAINER_OTHER_TAGS.map((tag) => renderAddItem(tag))}
                  </div>
                )}
              </div>
            </>
          )}
          {isText && renderAddItem("tspan")}
          {isClipPath && CLIP_PATH_CHILD_TAGS.map((tag) => renderAddItem(tag))}
          {canMergeChild && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                onMergeChildGroup(node.path);
                onClose();
              }}
            >
              <ArrowUpToLine className="h-3.5 w-3.5 text-muted" />
              <span>{t(lang, "mergeChildGroup")}</span>
            </button>
          )}
          {canMergeParent && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                onMergeParentGroup(node.path);
                onClose();
              }}
            >
              <ArrowDownToLine className="h-3.5 w-3.5 text-muted" />
              <span>{t(lang, "mergeParentGroup")}</span>
            </button>
          )}
        </>
      )}

      {(canSplit2 || canSplit3) && (
        <>
          <div className="my-1 border-t border-border" />
          {canSplit2 && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                onSplitPath(node.path, 2);
                onClose();
              }}
            >
              <Scissors className="h-3.5 w-3.5 text-muted" />
              <span>{t(lang, "splitPath2")}</span>
            </button>
          )}
          {canSplit3 && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                onSplitPath(node.path, 3);
                onClose();
              }}
            >
              <Scissors className="h-3.5 w-3.5 text-muted" />
              <span>{t(lang, "splitPath3")}</span>
            </button>
          )}
        </>
      )}

      {!isRoot && (
        <>
          <div className="my-1 border-t border-border" />
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              onSetTimelineRole(
                node.path,
                node.attributes["data-timeline"] === "static" ? "" : "static",
              );
              onClose();
            }}
          >
            <span>
              {node.attributes["data-timeline"] === "static"
                ? t(lang, "timelineClearRole")
                : t(lang, "timelineMarkStatic")}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              onSetTimelineRole(
                node.path,
                node.attributes["data-timeline"] === "no-draft" ? "" : "no-draft",
              );
              onClose();
            }}
          >
            <span>
              {node.attributes["data-timeline"] === "no-draft"
                ? t(lang, "timelineClearRole")
                : t(lang, "timelineMarkNoDraft")}
            </span>
          </button>
          <div className="my-1 border-t border-border" />
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] text-danger transition-colors hover:bg-danger/15"
            onClick={() => {
              onDelete(node.path);
              onClose();
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t(lang, "deleteElement")}</span>
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}

export function LayerTree({
  root,
  lang,
  selectedPath,
  selectedPaths,
  onSelect,
  onSelectPaths,
  onToggleVisibility,
  onDelete,
  onMergeChildGroup,
  onMergeParentGroup,
  onCreateChildElement,
  onFillBackground,
  onRenameId,
  onSplitPath,
  onMoveUp,
  onMoveDown,
  onMoveToEdge,
  onMoveRelative,
  onGroupPaths,
  onUngroupPath,
  onBatchDelete,
  onBatchSetVisibility,
  onBatchRecolor,
  onSetTimelineRole,
}: LayerTreeProps) {
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() =>
    root ? buildInitialCollapsedGroups(root) : new Set(),
  );
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingTarget, setRenamingTarget] = useState<{ path: number[]; key: string } | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<LayerFilter>("all");
  const [dragSourcePath, setDragSourcePath] = useState<number[] | null>(null);
  const [dropTarget, setDropTarget] = useState<{ key: string; position: DropPosition } | null>(
    null,
  );
  const initializedRef = useRef(Boolean(root));

  const selectedKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const p of selectedPaths) s.add(pathToKey(p));
    if (selectedPath) s.add(pathToKey(selectedPath));
    return s;
  }, [selectedPaths, selectedPath]);

  const startRename = useCallback((node: SvgNodeInfo) => {
    setContextMenu(null);
    setRenamingTarget({ path: node.path, key: pathToKey(node.path) });
    setRenameValue(node.domId ?? "");
  }, []);

  const commitRename = useCallback(() => {
    if (!renamingTarget) return;
    onRenameId(renamingTarget.path, renameValue);
    setRenamingTarget(null);
  }, [renamingTarget, renameValue, onRenameId]);

  const cancelRename = useCallback(() => {
    setRenamingTarget(null);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (renamingTarget !== null) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          if (selectedPath && selectedPath.length > 0) {
            onUngroupPath(selectedPath);
          }
        } else {
          const targets =
            selectedPaths.length > 0
              ? selectedPaths.filter((p) => p.length > 0)
              : selectedPath && selectedPath.length > 0
                ? [selectedPath]
                : [];
          if (targets.length > 0) {
            onGroupPaths(targets);
          }
        }
        return;
      }

      if (mod || e.altKey) return;
      if (!selectedPath) return;

      if (e.key === "F2") {
        const selectedNode = findNodeByPath(root, selectedPath);
        if (!selectedNode) return;
        e.preventDefault();
        startRename(selectedNode);
      } else if (e.key === "Delete") {
        const nonRoot = selectedPaths.filter((p) => p.length > 0);
        if (nonRoot.length > 1) {
          e.preventDefault();
          setContextMenu(null);
          onBatchDelete(nonRoot);
        } else if (selectedPath.length > 0) {
          e.preventDefault();
          setContextMenu(null);
          onDelete(selectedPath);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    root,
    selectedPath,
    selectedPaths,
    renamingTarget,
    startRename,
    onDelete,
    onBatchDelete,
    onGroupPaths,
    onUngroupPath,
  ]);

  useEffect(() => {
    if (root && !initializedRef.current) {
      initializedRef.current = true;
      setCollapsedPaths(buildInitialCollapsedGroups(root));
    }
  }, [root]);

  // Auto-expand ancestor <g> groups when a node is selected (e.g. from canvas click)
  useEffect(() => {
    if (!selectedPath || selectedPath.length <= 1) return;
    setCollapsedPaths((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set(prev);
      for (let len = 1; len < selectedPath.length; len++) {
        const ancestorKey = pathToKey(selectedPath.slice(0, len));
        if (next.delete(ancestorKey)) {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedPath]);

  const handleToggleCollapse = useCallback((path: number[]) => {
    const key = pathToKey(path);
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const isFiltering = searchQuery.trim().length > 0 || filterMode !== "all";

  const flatRows = useMemo(() => {
    if (!root) return [];
    const base = flattenVisibleTree(root, isFiltering ? new Set() : collapsedPaths);
    if (!isFiltering) return base;
    const q = searchQuery.trim().toLowerCase();
    return base.filter((row) => {
      if (filterMode === "hidden" && row.node.visible) return false;
      if (
        (filterMode === "path" || filterMode === "text" || filterMode === "g") &&
        row.node.tag !== filterMode
      ) {
        return false;
      }
      if (q) {
        const idMatch = (row.node.domId ?? "").toLowerCase().includes(q);
        const tagMatch = row.node.tag.toLowerCase().includes(q);
        const fillMatch = (row.node.attributes.fill ?? "").toLowerCase().includes(q);
        const strokeMatch = (row.node.attributes.stroke ?? "").toLowerCase().includes(q);
        if (!idMatch && !tagMatch && !fillMatch && !strokeMatch) return false;
      }
      return true;
    });
  }, [root, collapsedPaths, isFiltering, searchQuery, filterMode]);

  const handleRowClick = useCallback(
    (path: number[], e: React.MouseEvent) => {
      if (e.shiftKey && selectedPath) {
        const startIdx = flatRows.findIndex((r) => pathEquals(r.node.path, selectedPath));
        const endIdx = flatRows.findIndex((r) => pathEquals(r.node.path, path));
        if (startIdx >= 0 && endIdx >= 0) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const rangePaths = flatRows
            .slice(lo, hi + 1)
            .map((r) => r.node.path)
            .filter((p) => p.length > 0);
          onSelectPaths(rangePaths.length > 0 ? rangePaths : [path]);
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) {
        if (path.length === 0) {
          onSelect(path);
          return;
        }
        const exists = selectedPaths.some((p) => pathEquals(p, path));
        const next = exists
          ? selectedPaths.filter((p) => !pathEquals(p, path))
          : [...selectedPaths.filter((p) => p.length > 0), path];
        onSelectPaths(next);
        return;
      }
      onSelect(path);
    },
    [flatRows, selectedPath, selectedPaths, onSelect, onSelectPaths],
  );

  const handleDragStartRow = useCallback((path: number[]) => {
    setDragSourcePath(path);
  }, []);

  const handleDragOverRow = useCallback(
    (row: FlatLayerRow, e: React.DragEvent) => {
      if (!dragSourcePath) return;
      if (pathEquals(dragSourcePath, row.node.path)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = e.currentTarget.getBoundingClientRect();
      const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
      const isContainer = row.node.tag === "g" || row.node.tag === "svg";
      let position: DropPosition;
      if (row.node.path.length === 0) {
        position = "inside";
      } else if (isContainer && relY > 0.25 && relY < 0.75) {
        position = "inside";
      } else if (relY < 0.5) {
        position = "before";
      } else {
        position = "after";
      }
      setDropTarget((prev) =>
        prev?.key === row.key && prev.position === position ? prev : { key: row.key, position },
      );
    },
    [dragSourcePath],
  );

  const handleDragLeaveRow = useCallback((key: string) => {
    setDropTarget((prev) => (prev?.key === key ? null : prev));
  }, []);

  const handleDropRow = useCallback(
    (row: FlatLayerRow, e: React.DragEvent) => {
      e.preventDefault();
      if (dragSourcePath && dropTarget && dropTarget.key === row.key) {
        onMoveRelative(dragSourcePath, row.node.path, dropTarget.position);
      }
      setDragSourcePath(null);
      setDropTarget(null);
    },
    [dragSourcePath, dropTarget, onMoveRelative],
  );

  const handleDragEndRow = useCallback(() => {
    setDragSourcePath(null);
    setDropTarget(null);
  }, []);

  const useVirtual = flatRows.length > VIRTUAL_LIST_THRESHOLD;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  useEffect(() => {
    if (!useVirtual) return;
    const el = scrollRef.current;
    if (!el) return;

    setViewportHeight(el.clientHeight);
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [useVirtual]);

  const handleContextMenu = useCallback(
    (x: number, y: number, row: FlatLayerRow) => {
      if (!selectedKeySet.has(row.key)) {
        onSelect(row.node.path);
      }
      setContextMenu({ x, y, row });
    },
    [selectedKeySet, onSelect],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  if (!root) {
    return <div className="p-3 text-[13px] text-muted">{t(lang, "invalidSvgLayers")}</div>;
  }

  const nonRootSelected = selectedPaths.filter((p) => p.length > 0);
  const hasMultiSelection = nonRootSelected.length > 1;

  const filterChips: Array<{ key: LayerFilter; label: string }> = [
    { key: "all", label: t(lang, "filterAll") },
    { key: "path", label: "path" },
    { key: "g", label: "g" },
    { key: "text", label: "text" },
    { key: "hidden", label: t(lang, "filterHidden") },
  ];

  const contextMenuNode = contextMenu && (
    <LayerContextMenu
      menu={contextMenu}
      lang={lang}
      selectedPaths={nonRootSelected}
      onClose={closeContextMenu}
      onToggleCollapse={handleToggleCollapse}
      onToggleVisibility={onToggleVisibility}
      onDelete={onDelete}
      onMergeChildGroup={onMergeChildGroup}
      onMergeParentGroup={onMergeParentGroup}
      onCreateChildElement={onCreateChildElement}
      onFillBackground={onFillBackground}
      onStartRename={startRename}
      onSplitPath={onSplitPath}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      onMoveToEdge={onMoveToEdge}
      onGroupPaths={onGroupPaths}
      onUngroupPath={onUngroupPath}
      onSetTimelineRole={onSetTimelineRole}
    />
  );

  const renderRow = (row: FlatLayerRow) => (
    <LayerRow
      key={row.key}
      row={row}
      lang={lang}
      isSelected={selectedKeySet.has(row.key)}
      isRenaming={renamingTarget?.key === row.key}
      renameValue={renameValue}
      dropPosition={dropTarget?.key === row.key ? dropTarget.position : null}
      onRowClick={handleRowClick}
      onToggleCollapse={handleToggleCollapse}
      onToggleVisibility={onToggleVisibility}
      onDelete={onDelete}
      onContextMenu={handleContextMenu}
      onRenameValueChange={setRenameValue}
      onCommitRename={commitRename}
      onCancelRename={cancelRename}
      onDragStartRow={handleDragStartRow}
      onDragOverRow={handleDragOverRow}
      onDragLeaveRow={handleDragLeaveRow}
      onDropRow={handleDropRow}
      onDragEndRow={handleDragEndRow}
    />
  );

  const totalHeight = flatRows.length * ROW_HEIGHT;
  const effectiveHeight = viewportHeight || 600;
  const startIdx = useVirtual ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN) : 0;
  const endIdx = useVirtual
    ? Math.min(flatRows.length, Math.ceil((scrollTop + effectiveHeight) / ROW_HEIGHT) + OVERSCAN)
    : flatRows.length;
  const visibleSlice = useVirtual ? flatRows.slice(startIdx, endIdx) : flatRows;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Search & Filter Bar */}
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border px-2 py-1.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, "searchLayers")}
            className="h-7 w-full rounded-md border border-border bg-background/70 pr-6 pl-7 text-xs text-foreground placeholder:text-muted/70 focus:border-accent focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-1.5 rounded p-0.5 text-muted hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {filterChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setFilterMode(chip.key)}
              className={`cursor-pointer rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                filterMode === chip.key
                  ? "bg-accent text-accent-foreground"
                  : "bg-default/50 text-muted hover:text-foreground"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-select Batch Action Bar */}
      {hasMultiSelection && (
        <div className="flex shrink-0 items-center justify-between gap-1 border-b border-border bg-accent/10 px-2 py-1 text-xs">
          <span className="font-medium text-accent">
            {t(lang, "selectedCount")} {nonRootSelected.length}
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title={t(lang, "groupSelected")}
              onClick={() => onGroupPaths(nonRootSelected)}
              className="rounded p-1 text-foreground/80 hover:bg-default hover:text-foreground"
            >
              <Group className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t(lang, "batchHide")}
              onClick={() => onBatchSetVisibility(nonRootSelected, false)}
              className="rounded p-1 text-foreground/80 hover:bg-default hover:text-foreground"
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t(lang, "batchShow")}
              onClick={() => onBatchSetVisibility(nonRootSelected, true)}
              className="rounded p-1 text-foreground/80 hover:bg-default hover:text-foreground"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
            <label
              title={t(lang, "batchFill")}
              className="flex cursor-pointer items-center rounded p-1 text-foreground/80 hover:bg-default hover:text-foreground"
            >
              <PaintBucket className="h-3.5 w-3.5" />
              <input
                type="color"
                className="sr-only"
                onChange={(e) => onBatchRecolor(nonRootSelected, e.target.value)}
              />
            </label>
            <button
              type="button"
              title={t(lang, "batchDelete")}
              onClick={() => onBatchDelete(nonRootSelected)}
              className="rounded p-1 text-danger hover:bg-danger/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Tree List */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          if (useVirtual) setScrollTop(e.currentTarget.scrollTop);
          closeContextMenu();
        }}
        className="min-h-0 flex-1 overflow-y-auto p-1.5"
      >
        {flatRows.length === 0 ? (
          <div className="p-3 text-center text-xs text-muted">{t(lang, "noMatchingLayers")}</div>
        ) : useVirtual ? (
          <div style={{ height: `${totalHeight}px`, position: "relative" }}>
            <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
              {visibleSlice.map(renderRow)}
            </div>
          </div>
        ) : (
          <div className="flex flex-col">{visibleSlice.map(renderRow)}</div>
        )}
      </div>

      {contextMenuNode}
    </div>
  );
}
