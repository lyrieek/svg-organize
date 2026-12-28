import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Lang, t } from "../i18n";
import { appendBrushRoundToMask, buildBrushRoundPlan } from "../utils/brushMask";
import { detectHighDarknessSvg } from "../utils/svgDarkness";
import {
  NodeBoxInfo,
  pathKey,
  TimelineColorMode,
  TimelineStep,
  to16LevelGray,
} from "../utils/timeline";

export type CanvasBgMode = "auto" | "light" | "dark" | "gray";

export interface TimelineCanvasState {
  active: boolean;
  playablePaths: number[][];
  steps: TimelineStep[];
  currentStep: number;
  colorMode: TimelineColorMode;
  strokeAnim: boolean;
  isPlaying: boolean;
  stepMs: number;
}

export interface SvgCanvasHandle {
  getContentBBox: () => { x: number; y: number; width: number; height: number } | null;
  getElementCenter: (path: number[]) => { cx: number; cy: number } | null;
  getNodeBBoxes: (paths: number[][]) => Map<string, NodeBoxInfo>;
  fitToViewport: () => void;
  serializeLiveSvg: () => { markup: string; width: number; height: number } | null;
}

interface SvgCanvasProps {
  svgContent: string;
  theme: "dark" | "light";
  lang: Lang;
  zoom: number;
  pan: { x: number; y: number };
  wireframe?: boolean;
  canvasBg?: CanvasBgMode;
  selectedPath: number[] | null;
  highlightedPaths?: number[][];
  timelineState?: TimelineCanvasState;
  onChromaticRoundsChange?: (rounds: Map<string, number>) => void;
  onDraftKeysChange?: (keys: Set<string>) => void;
  onZoomChange: (zoom: number) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onSelectPath: (path: number[] | null) => void;
  onMoveElement: (path: number[], transform: string) => void;
}

function getElementPathFromSvg(svgRoot: SVGSVGElement, target: Element): number[] | null {
  if (target === svgRoot) return [];
  const path: number[] = [];
  let current: Element | null = target;
  while (current && current !== svgRoot) {
    const parent: Element | null = current.parentElement;
    if (!parent) return null;
    const index = Array.prototype.indexOf.call(parent.children, current);
    if (index < 0) return null;
    path.unshift(index);
    current = parent;
  }
  return current === svgRoot ? path : null;
}

function findElementByPath(svgRoot: Element, path: number[]): Element | null {
  let current: Element = svgRoot;
  for (const idx of path) {
    const next = current.children[idx];
    if (!next) return null;
    current = next;
  }
  return current;
}

function parseLeadingTranslate(transform: string): {
  x: number;
  y: number;
  rest: string;
} {
  const match = transform.match(
    /^\s*translate\(\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:[\s,]+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))?\s*\)\s*(.*)$/,
  );
  if (!match) {
    return { x: 0, y: 0, rest: transform.trim() };
  }
  const x = Number.parseFloat(match[1]);
  const y = match[2] !== undefined ? Number.parseFloat(match[2]) : 0;
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    rest: match[3].trim(),
  };
}

function buildTranslateTransform(x: number, y: number, rest: string): string {
  const rx = Math.round(x * 100) / 100;
  const ry = Math.round(y * 100) / 100;
  if (rx === 0 && ry === 0) {
    return rest;
  }
  const translatePart = `translate(${rx}, ${ry})`;
  return rest ? `${translatePart} ${rest}` : translatePart;
}

function hashSeedUnit(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function computeDraftTransform(
  bbox: DOMRect | null,
  totalLength: number,
  key: string,
  draftIndex: 1 | 2,
): string {
  const diag = bbox ? Math.hypot(bbox.width, bbox.height) : Math.max(20, totalLength * 0.35);
  const mag = Math.min(28, Math.max(3, diag * 0.045));
  const baseAngle = hashSeedUnit(`${key}#angle`) * Math.PI * 2;
  const spread = Math.PI * (0.7 + 0.6 * hashSeedUnit(`${key}#spread`));
  const angle = draftIndex === 1 ? baseAngle : baseAngle + spread;
  const dx = Math.round(Math.cos(angle) * mag * 100) / 100;
  const dy = Math.round(Math.sin(angle) * mag * 100) / 100;
  const deg = Math.round((hashSeedUnit(`${key}#rot${draftIndex}`) - 0.5) * 6 * 100) / 100;

  if (bbox && bbox.width > 0 && bbox.height > 0 && Math.abs(deg) > 0.2) {
    const cx = Math.round((bbox.x + bbox.width * 0.5) * 100) / 100;
    const cy = Math.round((bbox.y + bbox.height * 0.5) * 100) / 100;
    return `translate(${dx}, ${dy}) rotate(${deg}, ${cx}, ${cy})`;
  }
  return `translate(${dx}, ${dy})`;
}

const UNSAFE_URL_RE = /^[\s\u0000-\u001f]*(javascript|vbscript):/i;
const URL_ATTRS = new Set(["href", "xlink:href", "src", "action", "formaction"]);

/**
 * Parse and sanitize SVG markup in an inert XML document before mounting into Shadow DOM.
 * Replaces <script> with an inert <metadata> placeholder to preserve child indices for layer paths.
 */
function createSanitizedSvgElement(svgContent: string): Element | null {
  if (!svgContent.trim()) return null;
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgContent, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") return null;

  const elements = Array.from(doc.querySelectorAll("*"));
  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    if (tag === "script") {
      const placeholder = doc.createElementNS("http://www.w3.org/2000/svg", "metadata");
      placeholder.setAttribute("data-sanitized-script", "");
      el.replaceWith(placeholder);
      continue;
    }

    if (tag === "style" && el.textContent && el.textContent.includes(":root")) {
      // Shadow DOM does not match :root; rewrite :root to :host so SVG CSS variables still resolve.
      el.textContent = el.textContent.replace(/:root(?![\w-])/g, ":host");
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (URL_ATTRS.has(name) && UNSAFE_URL_RE.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }

  return document.importNode(root, true);
}

function getFallbackBoxSize(svgContent: string): { width?: number; height?: number } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgContent, "image/svg+xml");
  const svg = doc.documentElement;
  if (!svg || svg.tagName.toLowerCase() !== "svg") return {};

  const hasW = Boolean(svg.getAttribute("width")?.trim());
  const hasH = Boolean(svg.getAttribute("height")?.trim());
  if (hasW && hasH) return {};

  const vb = svg
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (vb && vb.length === 4 && vb.every((n) => Number.isFinite(n)) && vb[2] > 0 && vb[3] > 0) {
    return {
      width: hasW ? undefined : vb[2],
      height: hasH ? undefined : vb[3],
    };
  }

  return {
    width: hasW ? undefined : 300,
    height: hasH ? undefined : 300,
  };
}

export const SvgCanvas = forwardRef<SvgCanvasHandle, SvgCanvasProps>(function SvgCanvas(
  {
    svgContent,
    theme,
    lang,
    zoom,
    pan,
    wireframe = false,
    canvasBg = "auto",
    selectedPath,
    highlightedPaths,
    timelineState,
    onChromaticRoundsChange,
    onDraftKeysChange,
    onZoomChange,
    onPanChange,
    onSelectPath,
    onMoveElement,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const shadowStyleRef = useRef<HTMLStyleElement | null>(null);
  const shadowContentRef = useRef<HTMLDivElement | null>(null);
  const fallbackSize = useMemo(() => getFallbackBoxSize(svgContent), [svgContent]);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const [isPanning, setIsPanning] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const [isDarkSvg, setIsDarkSvg] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [altPressed, setAltPressed] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const moveStartRef = useRef<{
    path: number[];
    clientX: number;
    clientY: number;
    baseX: number;
    baseY: number;
    restTransform: string;
    invA: number;
    invB: number;
    invC: number;
    invD: number;
    initialTransform: string;
    lastTransform: string | null;
  } | null>(null);
  const [selectionBox, setSelectionBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [highlightBoxes, setHighlightBoxes] = useState<
    Array<{ left: number; top: number; width: number; height: number }>
  >([]);

  const getSvgElement = (): SVGSVGElement | null => {
    return shadowContentRef.current?.querySelector("svg") ?? null;
  };

  useImperativeHandle(ref, () => ({
    getContentBBox: () => {
      const svgEl = getSvgElement();
      if (!svgEl) return null;
      try {
        const b = svgEl.getBBox();
        if (b.width > 0 && b.height > 0) {
          return { x: b.x, y: b.y, width: b.width, height: b.height };
        }
      } catch {
        // ignore
      }
      return null;
    },
    getElementCenter: (path: number[]) => {
      const svgEl = getSvgElement();
      if (!svgEl) return null;
      const target = findElementByPath(svgEl, path);
      if (!(target instanceof SVGGraphicsElement)) return null;
      try {
        const b = target.getBBox();
        return { cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
      } catch {
        return null;
      }
    },
    getNodeBBoxes: (paths: number[][]) => {
      const map = new Map<string, NodeBoxInfo>();
      const svgEl = getSvgElement();
      if (!svgEl) return map;
      for (const p of paths) {
        const el = findElementByPath(svgEl, p);
        if (el instanceof SVGGraphicsElement) {
          try {
            const b = el.getBBox();
            map.set(pathKey(p), { x: b.x, y: b.y, width: b.width, height: b.height });
          } catch {
            // ignore
          }
        }
      }
      return map;
    },
    fitToViewport: () => {
      const container = containerRef.current;
      const host = svgHostRef.current;
      if (!container || !host) return;
      const cRect = container.getBoundingClientRect();
      const naturalW = host.offsetWidth || fallbackSize.width || 300;
      const naturalH = host.offsetHeight || fallbackSize.height || 300;
      if (naturalW <= 0 || naturalH <= 0) return;
      const pad = 48;
      const scale = Math.min((cRect.width - pad) / naturalW, (cRect.height - pad) / naturalH);
      onZoomChange(Math.min(16, Math.max(0.1, Number(scale.toFixed(3)))));
      onPanChange({ x: 0, y: 0 });
    },
    serializeLiveSvg: () => {
      const svgEl = getSvgElement();
      if (!svgEl) return null;
      const rect = svgEl.getBoundingClientRect();
      const vb = svgEl.viewBox?.baseVal;
      const width = Math.round(
        vb && vb.width > 0 ? vb.width : rect.width / Math.max(0.1, zoomRef.current) || 512,
      );
      const height = Math.round(
        vb && vb.height > 0 ? vb.height : rect.height / Math.max(0.1, zoomRef.current) || 512,
      );
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      if (!clone.getAttribute("xmlns")) {
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      }
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(height));
      return {
        markup: new XMLSerializer().serializeToString(clone),
        width: Math.max(1, width),
        height: Math.max(1, height),
      };
    },
  }));

  useLayoutEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });

    let styleEl = shadowStyleRef.current;
    if (!styleEl) {
      styleEl = document.createElement("style");
      shadow.appendChild(styleEl);
      shadowStyleRef.current = styleEl;
    }
    const fillBox = fallbackSize.width || fallbackSize.height;
    const wireframeCss = wireframe
      ? "svg *{fill:none !important;stroke:#38bdf8 !important;stroke-width:1px !important;vector-effect:non-scaling-stroke !important;}"
      : "";
    styleEl.textContent = `:host{display:block;}svg{display:block;max-width:none;${
      fillBox ? "width:100%;height:100%;" : ""
    }}${wireframeCss}`;
  }, [fallbackSize, wireframe]);

  useLayoutEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });

    let contentEl = shadowContentRef.current;
    if (!contentEl) {
      contentEl = document.createElement("div");
      contentEl.style.width = "100%";
      contentEl.style.height = "100%";
      shadow.appendChild(contentEl);
      shadowContentRef.current = contentEl;
    }

    const sanitizedSvg = createSanitizedSvgElement(svgContent);
    if (sanitizedSvg) {
      contentEl.replaceChildren(sanitizedSvg);
    } else {
      contentEl.replaceChildren();
    }
  }, [svgContent]);

  useEffect(() => {
    if (theme !== "dark") {
      setIsDarkSvg(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void detectHighDarknessSvg(svgContent).then((dark) => {
        if (!cancelled) {
          setIsDarkSvg(dark);
        }
      });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [svgContent, theme]);

  const syncSelectionBox = (path: number[] | null) => {
    const container = containerRef.current;
    if (!container || !path) {
      setSelectionBox(null);
      return;
    }
    const svgEl = getSvgElement();
    if (!svgEl) {
      setSelectionBox(null);
      return;
    }
    const target = findElementByPath(svgEl, path);
    if (!target) {
      setSelectionBox(null);
      return;
    }
    const rect = target.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelectionBox(null);
      return;
    }
    setSelectionBox({
      left: rect.left - containerRect.left,
      top: rect.top - containerRect.top,
      width: rect.width,
      height: rect.height,
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        setSpacePressed(true);
      }
      if (e.key === "Alt" || e.altKey) {
        setAltPressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setSpacePressed(false);
      }
      if (e.key === "Alt" || !e.altKey) {
        setAltPressed(false);
      }
    };
    const onBlur = () => {
      setSpacePressed(false);
      setAltPressed(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  interface SavedTimelineStyle {
    display: string;
    fill: string;
    stroke: string;
    strokeWidth: string;
    vectorEffect: string;
    strokeDasharray: string;
    fillOpacity: string;
  }

  interface CachedTimelineNode {
    key: string;
    el: SVGElement;
    csFill: string;
    csStroke: string;
    csFilter: string;
    fillInfo: { gray: string; isChromaticOrGradient: boolean };
    strokeInfo: { gray: string; isChromaticOrGradient: boolean };
    bbox: DOMRect | null;
    totalLength: number;
  }

  const modifiedTimelineElsRef = useRef<Map<SVGElement, SavedTimelineStyle>>(new Map());
  const activeAnimsRef = useRef<Animation[]>([]);
  const tempTimelineNodesRef = useRef<Element[]>([]);
  const timelineCacheRef = useRef<Map<string, CachedTimelineNode>>(new Map());
  const brushDefsElRef = useRef<SVGDefsElement | null>(null);
  const brushClonesRef = useRef<
    Map<string, { clone: SVGElement; maskEl: SVGMaskElement; renderedRounds: number }>
  >(new Map());
  const draftClonesRef = useRef<
    Map<string, { group: SVGGElement; draft1?: SVGElement; draft2?: SVGElement }>
  >(new Map());
  const brushMaskCounterRef = useRef(0);
  const prevTimelineRenderRef = useRef<{
    active: boolean;
    svgContent: string;
    colorMode: TimelineColorMode | null;
    currentStep: number;
  }>({ active: false, svgContent: "", colorMode: null, currentStep: -1 });

  const finishActiveAnims = () => {
    for (const anim of activeAnimsRef.current) {
      try {
        anim.finish();
      } catch {
        anim.cancel();
      }
    }
    activeAnimsRef.current = [];
  };

  const restoreTimelineEls = () => {
    for (const anim of activeAnimsRef.current) {
      anim.cancel();
    }
    activeAnimsRef.current = [];
    for (const node of tempTimelineNodesRef.current) {
      node.remove();
    }
    tempTimelineNodesRef.current = [];
    brushDefsElRef.current = null;
    brushClonesRef.current.clear();
    draftClonesRef.current.clear();
    brushMaskCounterRef.current = 0;

    for (const [el, item] of modifiedTimelineElsRef.current.entries()) {
      el.style.display = item.display;
      el.style.fill = item.fill;
      el.style.stroke = item.stroke;
      el.style.strokeWidth = item.strokeWidth;
      el.style.vectorEffect = item.vectorEffect;
      el.style.strokeDasharray = item.strokeDasharray;
      el.style.fillOpacity = item.fillOpacity;
    }
    modifiedTimelineElsRef.current.clear();
    prevTimelineRenderRef.current = {
      active: false,
      svgContent: "",
      colorMode: null,
      currentStep: -1,
    };
  };

  // Cache computed styles/geometry and detect chromatic rounds once per SVG / timeline activation
  useEffect(() => {
    if (!timelineState?.active) {
      timelineCacheRef.current.clear();
      restoreTimelineEls();
      return;
    }
    restoreTimelineEls();
    const svgEl = getSvgElement();
    if (!svgEl) return;

    let svgArea = 0;
    const vb = svgEl.viewBox?.baseVal;
    if (vb && vb.width > 0 && vb.height > 0) {
      svgArea = vb.width * vb.height;
    } else {
      try {
        const rootBox = svgEl.getBBox();
        svgArea = rootBox.width * rootBox.height;
      } catch {
        svgArea = 0;
      }
    }
    if (svgArea <= 0) svgArea = 10000;

    const nextCache = new Map<string, CachedTimelineNode>();
    const nextRounds = new Map<string, number>();
    const draftCandidates: Array<{ key: string; score: number }> = [];

    for (const path of timelineState.playablePaths) {
      const el = findElementByPath(svgEl, path);
      if (!(el instanceof SVGElement)) continue;
      const key = pathKey(path);
      const cs = getComputedStyle(el);
      const fillInfo = to16LevelGray(cs.fill);
      const strokeInfo = to16LevelGray(cs.stroke);

      let bbox: DOMRect | null = null;
      if (el instanceof SVGGraphicsElement) {
        try {
          bbox = el.getBBox();
        } catch {
          bbox = null;
        }
      }

      let totalLength = 0;
      if (el instanceof SVGGeometryElement) {
        try {
          totalLength = el.getTotalLength();
        } catch {
          totalLength = 0;
        }
      }

      nextCache.set(key, {
        key,
        el,
        csFill: cs.fill,
        csStroke: cs.stroke,
        csFilter: cs.filter,
        fillInfo,
        strokeInfo,
        bbox,
        totalLength,
      });

      if (fillInfo.isChromaticOrGradient || strokeInfo.isChromaticOrGradient) {
        let rounds = 1;
        if (fillInfo.isChromaticOrGradient && bbox && bbox.width > 0 && bbox.height > 0) {
          const areaRatio = (bbox.width * bbox.height) / svgArea;
          if (areaRatio >= 0.002) {
            rounds = 3;
          }
        }
        nextRounds.set(key, rounds);
      }

      if (totalLength >= 24) {
        const area = bbox ? bbox.width * bbox.height : 0;
        const score = Math.max(area, totalLength * 4);
        if (score >= Math.max(svgArea * 0.002, 160)) {
          draftCandidates.push({ key, score });
        }
      }
    }

    draftCandidates.sort((a, b) => b.score - a.score);
    const nextDraftKeys = new Set(draftCandidates.slice(0, 20).map((c) => c.key));

    timelineCacheRef.current = nextCache;
    onChromaticRoundsChange?.(nextRounds);
    onDraftKeysChange?.(nextDraftKeys);
  }, [svgContent, timelineState?.active, timelineState?.playablePaths]);

  useEffect(() => {
    if (!timelineState?.active) {
      if (prevTimelineRenderRef.current.active) {
        restoreTimelineEls();
      }
      return;
    }
    const svgEl = getSvgElement();
    if (!svgEl) return;

    const { playablePaths, steps, currentStep, colorMode, strokeAnim, isPlaying, stepMs } =
      timelineState;
    const limit = Math.min(Math.max(0, currentStep), steps.length);
    const prev = prevTimelineRenderRef.current;

    const canIncrementalForward =
      prev.active &&
      prev.svgContent === svgContent &&
      prev.colorMode === colorMode &&
      prev.currentStep >= 0 &&
      limit >= prev.currentStep;

    if (!canIncrementalForward) {
      restoreTimelineEls();
    } else {
      finishActiveAnims();
    }

    const drawn = new Set<string>();
    const draftsDrawnMap = new Map<string, number>();
    const draftsErasedSet = new Set<string>();
    const completedRounds = new Map<string, number>();
    const totalRoundsMap = new Map<string, number>();

    for (let i = 0; i < limit; i++) {
      const step = steps[i];
      const key = pathKey(step.path);
      if (step.phase === "draw") {
        drawn.add(key);
      } else if (step.phase === "draw_draft") {
        const idx = step.draftIndex ?? 1;
        const prevIdx = draftsDrawnMap.get(key) ?? 0;
        if (idx > prevIdx) draftsDrawnMap.set(key, idx);
      } else if (step.phase === "erase_draft") {
        draftsErasedSet.add(key);
      } else {
        const r = step.colorRound ?? 1;
        const prevR = completedRounds.get(key) ?? 0;
        if (r > prevR) completedRounds.set(key, r);
        if (step.colorRounds) totalRoundsMap.set(key, step.colorRounds);
      }
    }
    for (const step of steps) {
      if (step.phase === "color" && step.colorRounds) {
        const key = pathKey(step.path);
        if (!totalRoundsMap.has(key)) totalRoundsMap.set(key, step.colorRounds);
      }
    }

    const saveEl = (el: SVGElement): SavedTimelineStyle => {
      const existing = modifiedTimelineElsRef.current.get(el);
      if (existing) return existing;
      const entry: SavedTimelineStyle = {
        display: el.style.display,
        fill: el.style.fill,
        stroke: el.style.stroke,
        strokeWidth: el.style.strokeWidth,
        vectorEffect: el.style.vectorEffect,
        strokeDasharray: el.style.strokeDasharray,
        fillOpacity: el.style.fillOpacity,
      };
      modifiedTimelineElsRef.current.set(el, entry);
      return entry;
    };

    const ensureBrushDefs = () => {
      if (brushDefsElRef.current) return brushDefsElRef.current;
      const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
      defs.setAttribute("data-timeline-brush-defs", "true");
      svgEl.appendChild(defs);
      tempTimelineNodesRef.current.push(defs);
      brushDefsElRef.current = defs;
      return defs;
    };

    const activeStep = isPlaying && limit > 0 ? steps[limit - 1] : null;
    const activeKey = activeStep ? pathKey(activeStep.path) : null;

    // Determine which keys need DOM updates on this render
    const keysToUpdate: string[] = [];
    if (!canIncrementalForward) {
      for (const path of playablePaths) {
        keysToUpdate.push(pathKey(path));
      }
    } else {
      const dirty = new Set<string>();
      for (let i = prev.currentStep; i < limit; i++) {
        dirty.add(pathKey(steps[i].path));
      }
      for (const k of dirty) {
        keysToUpdate.push(k);
      }
    }

    const removeBrushClone = (key: string) => {
      const entry = brushClonesRef.current.get(key);
      if (!entry) return;
      entry.clone.remove();
      entry.maskEl.remove();
      brushClonesRef.current.delete(key);
    };

    const removeDraftClone = (key: string) => {
      const entry = draftClonesRef.current.get(key);
      if (!entry) return;
      entry.group.remove();
      draftClonesRef.current.delete(key);
    };

    for (const key of keysToUpdate) {
      const cached = timelineCacheRef.current.get(key);
      if (!cached) continue;
      const { el, fillInfo, strokeInfo, csFill, csStroke, csFilter, bbox, totalLength } = cached;

      if (!drawn.has(key)) {
        const saved = saveEl(el);
        el.style.display = "none";
        removeBrushClone(key);

        const draftsDrawn = draftsDrawnMap.get(key) ?? 0;
        const isErasingThis = isPlaying && activeStep?.phase === "erase_draft" && activeKey === key;
        const draftsErased = draftsErasedSet.has(key);

        if (draftsDrawn > 0 && (!draftsErased || isErasingThis) && totalLength > 0) {
          let draftEntry = draftClonesRef.current.get(key);
          if (!draftEntry) {
            const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
            group.style.pointerEvents = "none";
            el.parentElement?.insertBefore(group, el);
            tempTimelineNodesRef.current.push(group);
            draftEntry = { group };
            draftClonesRef.current.set(key, draftEntry);
          }

          const buildDraftEl = (idx: 1 | 2): SVGElement => {
            const wrapper = document.createElementNS("http://www.w3.org/2000/svg", "g");
            wrapper.setAttribute("transform", computeDraftTransform(bbox, totalLength, key, idx));
            const clone = el.cloneNode(true) as SVGElement;
            clone.removeAttribute("id");
            clone.style.display = saved.display;
            clone.style.opacity = "0.5";
            clone.style.pointerEvents = "none";
            const hasStroke = csStroke && csStroke !== "none";
            if (!hasStroke) {
              const outlineColor =
                csFill && csFill !== "none" && !csFill.startsWith("url(") ? csFill : "#888888";
              clone.style.stroke = outlineColor;
              clone.style.strokeWidth = "1.5";
              clone.style.vectorEffect = "non-scaling-stroke";
              clone.style.fill = "none";
            }
            clone.style.strokeDasharray = `${totalLength}`;
            wrapper.appendChild(clone);
            draftEntry!.group.appendChild(wrapper);
            return clone;
          };

          if (draftsDrawn >= 1 && !draftEntry.draft1) {
            draftEntry.draft1 = buildDraftEl(1);
            if (
              isPlaying &&
              activeStep?.phase === "draw_draft" &&
              activeKey === key &&
              activeStep.draftIndex === 1
            ) {
              const duration = Math.max(35, stepMs * 0.9);
              const anim = draftEntry.draft1.animate(
                [{ strokeDashoffset: totalLength }, { strokeDashoffset: 0 }],
                { duration, easing: "ease-out" },
              );
              activeAnimsRef.current.push(anim);
            }
          }

          if (draftsDrawn >= 2 && !draftEntry.draft2) {
            draftEntry.draft2 = buildDraftEl(2);
            if (
              isPlaying &&
              activeStep?.phase === "draw_draft" &&
              activeKey === key &&
              activeStep.draftIndex === 2
            ) {
              const duration = Math.max(35, stepMs * 0.9);
              const anim = draftEntry.draft2.animate(
                [{ strokeDashoffset: totalLength }, { strokeDashoffset: 0 }],
                { duration, easing: "ease-out" },
              );
              activeAnimsRef.current.push(anim);
            }
          }

          if (isErasingThis) {
            const duration = Math.max(35, stepMs * 0.9);
            const targets = [draftEntry.draft1, draftEntry.draft2].filter((d): d is SVGElement =>
              Boolean(d),
            );
            targets.forEach((d, idx) => {
              const anim = d.animate(
                [
                  { strokeDashoffset: 0, opacity: 0.5 },
                  { strokeDashoffset: totalLength, opacity: 0 },
                ],
                { duration, easing: "ease-in", fill: "forwards" },
              );
              if (idx === 0) {
                anim.onfinish = () => {
                  removeDraftClone(key);
                };
              }
              activeAnimsRef.current.push(anim);
            });
          }
        } else {
          removeDraftClone(key);
        }

        continue;
      }

      removeDraftClone(key);

      // Ensure drawn element is visible
      const saved = modifiedTimelineElsRef.current.get(el);
      if (saved && el.style.display === "none") {
        el.style.display = saved.display;
      }

      if (colorMode === "sync") continue;
      if (!fillInfo.isChromaticOrGradient && !strokeInfo.isChromaticOrGradient) continue;

      const doneRounds = completedRounds.get(key) ?? 0;
      const totalRounds = totalRoundsMap.get(key) ?? 1;
      const isAnimatingThisColor = activeStep?.phase === "color" && activeKey === key;
      const staticRounds = isAnimatingThisColor ? Math.max(0, doneRounds - 1) : doneRounds;

      if (doneRounds === 0) {
        saveEl(el);
        if (fillInfo.isChromaticOrGradient) el.style.fill = fillInfo.gray;
        if (strokeInfo.isChromaticOrGradient) el.style.stroke = strokeInfo.gray;
        removeBrushClone(key);
      } else if (
        totalRounds > 1 &&
        (staticRounds < totalRounds || isAnimatingThisColor) &&
        bbox &&
        bbox.width > 0 &&
        bbox.height > 0
      ) {
        saveEl(el);
        if (fillInfo.isChromaticOrGradient) el.style.fill = fillInfo.gray;
        if (strokeInfo.isChromaticOrGradient) el.style.stroke = strokeInfo.gray;

        let cloneEntry = brushClonesRef.current.get(key);
        if (!cloneEntry) {
          const clone = el.cloneNode(true) as SVGElement;
          clone.removeAttribute("id");
          clone.style.pointerEvents = "none";
          // Restore original color on the clone in case el was already tinted gray
          const savedStyle = saveEl(el);
          clone.style.fill = savedStyle.fill;
          clone.style.stroke = savedStyle.stroke;

          const defs = ensureBrushDefs();
          const maskId = `tl-brush-mask-${++brushMaskCounterRef.current}`;
          const maskEl = document.createElementNS("http://www.w3.org/2000/svg", "mask");
          maskEl.setAttribute("id", maskId);
          maskEl.setAttribute("maskUnits", "userSpaceOnUse");
          const pad = Math.max(bbox.width, bbox.height) * 0.5 + 10;
          maskEl.setAttribute("x", String(bbox.x - pad));
          maskEl.setAttribute("y", String(bbox.y - pad));
          maskEl.setAttribute("width", String(bbox.width + pad * 2));
          maskEl.setAttribute("height", String(bbox.height + pad * 2));

          defs.appendChild(maskEl);
          clone.setAttribute("mask", `url(#${maskId})`);
          el.parentElement?.insertBefore(clone, el.nextSibling);
          tempTimelineNodesRef.current.push(clone);

          cloneEntry = { clone, maskEl, renderedRounds: 0 };
          brushClonesRef.current.set(key, cloneEntry);
        }

        for (let r = cloneEntry.renderedRounds + 1; r <= staticRounds; r++) {
          const plan = buildBrushRoundPlan(bbox, key, r, totalRounds);
          appendBrushRoundToMask(cloneEntry.maskEl, plan, false, 0, activeAnimsRef.current);
          cloneEntry.renderedRounds = r;
        }

        if (isAnimatingThisColor) {
          const animRound = activeStep?.colorRound ?? doneRounds;
          if (animRound > cloneEntry.renderedRounds) {
            const duration = Math.max(60, stepMs * 0.92);
            const plan = buildBrushRoundPlan(bbox, key, animRound, totalRounds);
            appendBrushRoundToMask(cloneEntry.maskEl, plan, true, duration, activeAnimsRef.current);
            cloneEntry.renderedRounds = animRound;
          }
        }
      } else {
        // Fully colored (or single-round coloring)
        removeBrushClone(key);
        const savedStyle = modifiedTimelineElsRef.current.get(el);
        if (savedStyle) {
          el.style.fill = savedStyle.fill;
          el.style.stroke = savedStyle.stroke;
        }

        if (isAnimatingThisColor && totalRounds === 1) {
          const duration = Math.max(40, stepMs * 0.9);
          const hasGradient =
            (fillInfo.isChromaticOrGradient && csFill.startsWith("url(")) ||
            (strokeInfo.isChromaticOrGradient && csStroke.startsWith("url("));

          if (hasGradient) {
            activeAnimsRef.current.push(
              el.animate(
                csFilter === "none"
                  ? [{ filter: "grayscale(1)" }, { filter: "grayscale(0)" }]
                  : [{ opacity: 0.4 }, { opacity: 1 }],
                { duration, easing: "ease-out" },
              ),
            );
          } else {
            const from: Keyframe = {};
            const to: Keyframe = {};
            if (fillInfo.isChromaticOrGradient) {
              from.fill = fillInfo.gray;
              to.fill = csFill;
            }
            if (strokeInfo.isChromaticOrGradient) {
              from.stroke = strokeInfo.gray;
              to.stroke = csStroke;
            }
            if (Object.keys(from).length > 0) {
              activeAnimsRef.current.push(el.animate([from, to], { duration, easing: "ease-out" }));
            }
          }
        }
      }
    }

    if (isPlaying && activeStep && strokeAnim && activeStep.phase === "draw" && activeKey) {
      const cached = timelineCacheRef.current.get(activeKey);
      if (cached) {
        const { el: activeEl, csStroke, csFill, totalLength: len } = cached;
        const duration = Math.max(40, stepMs * 0.9);
        if (len > 0) {
          const saved = saveEl(activeEl);
          const hasStroke = csStroke && csStroke !== "none";
          if (hasStroke) {
            activeEl.style.strokeDasharray = `${len}`;
            const anim = activeEl.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
              duration,
              easing: "ease-out",
            });
            anim.onfinish = () => {
              activeEl.style.strokeDasharray = saved.strokeDasharray;
            };
            activeAnimsRef.current.push(anim);
          } else {
            const outlineColor =
              csFill && csFill !== "none" && !csFill.startsWith("url(") ? csFill : "#888888";
            activeEl.style.stroke = outlineColor;
            activeEl.style.strokeWidth = "1.5";
            activeEl.style.vectorEffect = "non-scaling-stroke";
            activeEl.style.strokeDasharray = `${len}`;
            const anim = activeEl.animate(
              [
                { strokeDashoffset: len, fillOpacity: 0 },
                { strokeDashoffset: 0, fillOpacity: 0.25, offset: 0.75 },
                { strokeDashoffset: 0, fillOpacity: 1, offset: 1 },
              ],
              { duration, easing: "ease-out" },
            );
            anim.onfinish = () => {
              activeEl.style.stroke = saved.stroke;
              activeEl.style.strokeWidth = saved.strokeWidth;
              activeEl.style.vectorEffect = saved.vectorEffect;
              activeEl.style.strokeDasharray = saved.strokeDasharray;
              activeEl.style.fillOpacity = saved.fillOpacity;
            };
            activeAnimsRef.current.push(anim);
          }
        } else {
          activeAnimsRef.current.push(
            activeEl.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration,
              easing: "ease-out",
            }),
          );
        }
      }
    }

    prevTimelineRenderRef.current = {
      active: true,
      svgContent,
      colorMode,
      currentStep: limit,
    };
  }, [svgContent, timelineState]);

  useEffect(() => {
    syncSelectionBox(selectedPath);
  }, [svgContent, selectedPath, zoom, pan, timelineState]);

  useEffect(() => {
    const container = containerRef.current;
    const svgEl = getSvgElement();
    if (!container || !svgEl || !highlightedPaths || highlightedPaths.length === 0) {
      setHighlightBoxes([]);
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const boxes: Array<{ left: number; top: number; width: number; height: number }> = [];
    for (const path of highlightedPaths.slice(0, 120)) {
      const target = findElementByPath(svgEl, path);
      if (!target) continue;
      const rect = target.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      boxes.push({
        left: rect.left - containerRect.left,
        top: rect.top - containerRect.top,
        width: rect.width,
        height: rect.height,
      });
    }
    setHighlightBoxes(boxes);
  }, [svgContent, highlightedPaths, zoom, pan]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const oldZoom = zoomRef.current;
      const nextZoom = Math.min(16, Math.max(0.1, oldZoom * factor));
      if (nextZoom === oldZoom) return;

      // Cursor-anchored zoom: keep the canvas point under the pointer stationary
      const rect = container.getBoundingClientRect();
      const pointerX = e.clientX - rect.left - rect.width / 2;
      const pointerY = e.clientY - rect.top - rect.height / 2;
      const ratio = nextZoom / oldZoom;
      const curPan = panRef.current;
      onPanChange({
        x: pointerX - (pointerX - curPan.x) * ratio,
        y: pointerY - (pointerY - curPan.y) * ratio,
      });
      onZoomChange(nextZoom);
    };

    const handleWindowCtrlWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };

    container.addEventListener("wheel", handleNativeWheel, { passive: false });
    window.addEventListener("wheel", handleWindowCtrlWheel, { passive: false });
    return () => {
      container.removeEventListener("wheel", handleNativeWheel);
      window.removeEventListener("wheel", handleWindowCtrlWheel);
    };
  }, [onZoomChange, onPanChange]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && spacePressed)) {
      e.preventDefault();
      setIsPanning(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }

    if (e.button === 0 && e.altKey && selectedPath && selectedPath.length > 0) {
      e.preventDefault();
      const svgEl = getSvgElement();
      if (!svgEl) return;
      const target = findElementByPath(svgEl, selectedPath);
      if (!target) return;
      const refEl =
        target.parentElement instanceof SVGGraphicsElement ? target.parentElement : svgEl;
      const ctm = refEl.getScreenCTM();
      if (!ctm) return;
      const inv = ctm.inverse();
      const initialTransform = target.getAttribute("transform") ?? "";
      const { x: baseX, y: baseY, rest } = parseLeadingTranslate(initialTransform);
      moveStartRef.current = {
        path: selectedPath,
        clientX: e.clientX,
        clientY: e.clientY,
        baseX,
        baseY,
        restTransform: rest,
        invA: inv.a,
        invB: inv.b,
        invC: inv.c,
        invD: inv.d,
        initialTransform,
        lastTransform: null,
      };
      setIsMoving(true);
      return;
    }

    if (e.button === 0) {
      const svgEl = getSvgElement();
      const rawTarget = e.nativeEvent.composedPath?.()[0] ?? e.target;
      if (svgEl && rawTarget instanceof Element && svgEl.contains(rawTarget)) {
        const path = getElementPathFromSvg(svgEl, rawTarget);
        onSelectPath(path);
      } else {
        onSelectPath(null);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isMoving && moveStartRef.current) {
      const start = moveStartRef.current;
      const svgEl = getSvgElement();
      const target = svgEl ? findElementByPath(svgEl, start.path) : null;
      if (!target) return;
      const dxScreen = e.clientX - start.clientX;
      const dyScreen = e.clientY - start.clientY;
      const dx = start.invA * dxScreen + start.invC * dyScreen;
      const dy = start.invB * dxScreen + start.invD * dyScreen;
      const nextTransform = buildTranslateTransform(
        start.baseX + dx,
        start.baseY + dy,
        start.restTransform,
      );
      start.lastTransform = nextTransform;
      if (nextTransform === "") {
        target.removeAttribute("transform");
      } else {
        target.setAttribute("transform", nextTransform);
      }
      syncSelectionBox(start.path);
      return;
    }

    if (!isPanning) return;
    onPanChange({
      x: panStartRef.current.panX + (e.clientX - panStartRef.current.x),
      y: panStartRef.current.panY + (e.clientY - panStartRef.current.y),
    });
  };

  const handleMouseUp = () => {
    if (isMoving && moveStartRef.current) {
      const { path, lastTransform, initialTransform } = moveStartRef.current;
      moveStartRef.current = null;
      setIsMoving(false);
      if (lastTransform !== null && lastTransform !== initialTransform) {
        onMoveElement(path, lastTransform);
      }
    }
    setIsPanning(false);
  };

  const cursorClass =
    spacePressed || isPanning
      ? "cursor-grab active:cursor-grabbing"
      : (altPressed || isMoving) && selectedPath && selectedPath.length > 0
        ? "cursor-move"
        : "cursor-default";

  const containerBgClass =
    canvasBg === "light"
      ? "bg-white"
      : canvasBg === "dark"
        ? "bg-zinc-950"
        : canvasBg === "gray"
          ? "bg-zinc-500"
          : theme === "dark"
            ? "checkerboard-dark"
            : "checkerboard-light";

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden select-none ${containerBgClass} ${cursorClass}`}
    >
      <div
        ref={svgHostRef}
        style={{
          width: fallbackSize.width ? `${fallbackSize.width}px` : undefined,
          height: fallbackSize.height ? `${fallbackSize.height}px` : undefined,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "center center",
        }}
        className={`shadow-2xl ring-1 transition-colors duration-300 ${
          canvasBg === "auto" && theme === "dark" && isDarkSvg
            ? "checkerboard-adaptive-light ring-white/25"
            : "bg-transparent ring-white/10"
        }`}
      />

      {highlightBoxes.map((box, idx) => (
        <div
          key={idx}
          style={{
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
          }}
          className="pointer-events-none absolute border border-amber-400 bg-amber-400/15"
        />
      ))}

      {selectionBox && (
        <>
          <div
            style={{
              left: selectionBox.left,
              top: selectionBox.top,
              width: selectionBox.width,
              height: selectionBox.height,
            }}
            className="pointer-events-none absolute border border-blue-500 bg-blue-500/10"
          />
          {[
            {
              key: "top-left",
              axis: "v",
              style: { left: selectionBox.left, top: 0, height: Math.max(0, selectionBox.top) },
            },
            {
              key: "top-right",
              axis: "v",
              style: {
                left: selectionBox.left + Math.max(0, selectionBox.width - 1),
                top: 0,
                height: Math.max(0, selectionBox.top),
              },
            },
            {
              key: "bottom-left",
              axis: "v",
              style: {
                left: selectionBox.left,
                top: Math.max(0, selectionBox.top + selectionBox.height),
                bottom: 0,
              },
            },
            {
              key: "bottom-right",
              axis: "v",
              style: {
                left: selectionBox.left + Math.max(0, selectionBox.width - 1),
                top: Math.max(0, selectionBox.top + selectionBox.height),
                bottom: 0,
              },
            },
            {
              key: "left-top",
              axis: "h",
              style: { left: 0, top: selectionBox.top, width: Math.max(0, selectionBox.left) },
            },
            {
              key: "left-bottom",
              axis: "h",
              style: {
                left: 0,
                top: selectionBox.top + Math.max(0, selectionBox.height - 1),
                width: Math.max(0, selectionBox.left),
              },
            },
            {
              key: "right-top",
              axis: "h",
              style: {
                left: Math.max(0, selectionBox.left + selectionBox.width),
                top: selectionBox.top,
                right: 0,
              },
            },
            {
              key: "right-bottom",
              axis: "h",
              style: {
                left: Math.max(0, selectionBox.left + selectionBox.width),
                top: selectionBox.top + Math.max(0, selectionBox.height - 1),
                right: 0,
              },
            },
          ].map(({ key, axis, style }) => (
            <div
              key={key}
              style={style}
              className={`pointer-events-none absolute border-dashed border-blue-400/50 ${
                axis === "v" ? "border-l" : "border-t"
              }`}
            />
          ))}
        </>
      )}

      <div className="pointer-events-none absolute right-3 bottom-3 rounded-md border border-border bg-background/80 px-2.5 py-1 font-mono text-xs text-muted backdrop-blur">
        {Math.round(zoom * 100)}% · {t(lang, "canvasHint")}
      </div>
    </div>
  );
});
