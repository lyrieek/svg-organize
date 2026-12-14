import { SvgNodeInfo } from "./svgDom";

export type TimelineColorMode = "sync" | "group" | "post";

export interface TimelineStep {
  path: number[];
  phase: "draw_draft" | "erase_draft" | "draw" | "color";
  draftIndex?: 1 | 2;
  colorRound?: number;
  colorRounds?: number;
}

export const MAX_TIMELINE_NODES = 5000;

const CONTAINER_TAGS = new Set(["svg", "g", "a", "switch", "symbol"]);

export function getDefaultTimelineStepMs(nodeCount: number): number {
  if (nodeCount < 10) return 300;
  if (nodeCount < 50) return 200;
  if (nodeCount < 200) return 100;
  return 50;
}

export function pathKey(path: number[]): string {
  return path.join(".");
}

/**
 * Collects visible drawable leaf nodes grouped by top-level container (<g>, etc.).
 * Top-level drawable nodes directly under <svg> are combined into a single default group.
 */
export function collectPlayableGroups(root: SvgNodeInfo | null): number[][][] {
  if (!root || !root.visible) return [];

  const groups: number[][][] = [];
  const defaultGroup: number[][] = [];
  let defaultGroupInsertIndex = -1;

  function collectLeaves(node: SvgNodeInfo, target: number[][]) {
    if (!node.visible) return;
    if (node.children.length === 0) {
      if (!CONTAINER_TAGS.has(node.tag)) {
        target.push(node.path);
      }
      return;
    }
    for (const child of node.children) {
      collectLeaves(child, target);
    }
  }

  for (const child of root.children) {
    if (!child.visible) continue;
    if (CONTAINER_TAGS.has(child.tag)) {
      const groupLeaves: number[][] = [];
      collectLeaves(child, groupLeaves);
      if (groupLeaves.length > 0) {
        groups.push(groupLeaves);
      }
    } else {
      if (defaultGroupInsertIndex === -1) {
        defaultGroupInsertIndex = groups.length;
      }
      collectLeaves(child, defaultGroup);
    }
  }

  if (defaultGroup.length > 0) {
    groups.splice(defaultGroupInsertIndex, 0, defaultGroup);
  }

  return groups;
}

export function buildTimelineSteps(
  groups: number[][][],
  colorMode: TimelineColorMode,
  chromaticKeys: Set<string>,
  colorRoundsMap?: Map<string, number>,
  draftKeys?: Set<string>,
): TimelineStep[] {
  const steps: TimelineStep[] = [];

  const pushDrawSteps = (path: number[]) => {
    if (draftKeys && draftKeys.has(pathKey(path))) {
      steps.push({ path, phase: "draw_draft", draftIndex: 1 });
      steps.push({ path, phase: "draw_draft", draftIndex: 2 });
      steps.push({ path, phase: "erase_draft" });
    }
    steps.push({ path, phase: "draw" });
  };

  const pushColorSteps = (path: number[]) => {
    const key = pathKey(path);
    if (!chromaticKeys.has(key)) return;
    const rounds = Math.max(1, colorRoundsMap?.get(key) ?? 1);
    for (let r = 1; r <= rounds; r++) {
      steps.push({ path, phase: "color", colorRound: r, colorRounds: rounds });
    }
  };

  if (colorMode === "sync") {
    for (const group of groups) {
      for (const path of group) {
        pushDrawSteps(path);
      }
    }
    return steps;
  }

  if (colorMode === "group") {
    for (const group of groups) {
      for (const path of group) {
        pushDrawSteps(path);
      }
      for (const path of group) {
        pushColorSteps(path);
      }
    }
    return steps;
  }

  // "post": draw all in grayscale first, then color chromatic elements one by one
  for (const group of groups) {
    for (const path of group) {
      pushDrawSteps(path);
    }
  }
  for (const group of groups) {
    for (const path of group) {
      pushColorSteps(path);
    }
  }
  return steps;
}

function estimateNodeMetric(node: SvgNodeInfo): number {
  const attrs = node.attributes;
  const num = (key: string): number => {
    const v = Number.parseFloat(attrs[key] ?? "");
    return Number.isFinite(v) ? v : 0;
  };

  switch (node.tag) {
    case "path": {
      const d = attrs.d ?? "";
      let commands = 0;
      for (let i = 0; i < d.length; i++) {
        const c = d.charCodeAt(i);
        if (
          (c >= 65 && c <= 90) || // A-Z
          (c >= 97 && c <= 122) // a-z
        ) {
          if (c !== 101 && c !== 69) commands++; // exclude scientific notation 'e'/'E'
        }
      }
      return d.length * 1.5 + commands * 8;
    }
    case "line": {
      const dx = num("x2") - num("x1");
      const dy = num("y2") - num("y1");
      return Math.hypot(dx, dy);
    }
    case "rect": {
      return 2 * (Math.abs(num("width")) + Math.abs(num("height")));
    }
    case "circle": {
      return 2 * Math.PI * Math.abs(num("r"));
    }
    case "ellipse": {
      const rx = Math.abs(num("rx"));
      const ry = Math.abs(num("ry"));
      return 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2);
    }
    case "polyline":
    case "polygon": {
      const points = attrs.points ?? "";
      return points.length * 1.5;
    }
    case "text":
    case "tspan": {
      return (node.textContent?.trim().length ?? 0) * 20;
    }
    default:
      return 100;
  }
}

/**
 * Computes per-leaf duration weights in [0.5, 2.0] using log-transformed P10..P50..P90 quantiles
 * so short/simple elements take up to 50% less time and long/complex ones take up to 2x time.
 */
export function computeNodeComplexityWeights(root: SvgNodeInfo | null): Map<string, number> {
  const weights = new Map<string, number>();
  if (!root || !root.visible) return weights;

  const entries: Array<{ key: string; logScore: number }> = [];

  function walk(node: SvgNodeInfo) {
    if (!node.visible) return;
    if (node.children.length === 0) {
      if (!CONTAINER_TAGS.has(node.tag)) {
        const metric = estimateNodeMetric(node);
        entries.push({
          key: pathKey(node.path),
          logScore: Math.log1p(Math.max(0, metric)),
        });
      }
      return;
    }
    for (const child of node.children) {
      walk(child);
    }
  }

  walk(root);
  if (entries.length <= 1) {
    for (const entry of entries) weights.set(entry.key, 1);
    return weights;
  }

  const sorted = entries.map((e) => e.logScore).sort((a, b) => a - b);
  const quantile = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))];
  const p10 = quantile(0.1);
  const p50 = quantile(0.5);
  const p90 = quantile(0.9);

  if (p90 <= p10) {
    for (const entry of entries) weights.set(entry.key, 1);
    return weights;
  }

  for (const entry of entries) {
    let w = 1;
    if (entry.logScore <= p50) {
      w = p50 > p10 ? 0.5 + 0.5 * Math.max(0, (entry.logScore - p10) / (p50 - p10)) : 1;
    } else {
      w = p90 > p50 ? 1 + Math.min(1, (entry.logScore - p50) / (p90 - p50)) : 1;
    }
    weights.set(entry.key, w);
  }

  return weights;
}

export function getTimelineStepDurationMs(
  step: TimelineStep,
  baseStepMs: number,
  lengthWeighted: boolean,
  weights: Map<string, number>,
): number {
  const weight = lengthWeighted ? (weights.get(pathKey(step.path)) ?? 1) : 1;
  const phaseMultiplier =
    step.phase === "color"
      ? (step.colorRounds ?? 1) > 1
        ? 1.1
        : 1.2
      : step.phase === "draw_draft"
        ? 0.6
        : step.phase === "erase_draft"
          ? 0.55
          : 1;
  if (weight === 1 && phaseMultiplier === 1) {
    return baseStepMs;
  }
  return Math.max(30, Math.round(baseStepMs * weight * phaseMultiplier));
}

/**
 * Converts a computed CSS color string to 16-level grayscale (white to black: 0, 17, ..., 255).
 * Returns whether the original color is chromatic or a gradient/pattern.
 */
export function to16LevelGray(colorStr: string): {
  gray: string;
  isChromaticOrGradient: boolean;
} {
  const trimmed = colorStr.trim();
  if (!trimmed || trimmed === "none" || trimmed === "transparent") {
    return { gray: trimmed || "none", isChromaticOrGradient: false };
  }

  if (trimmed.startsWith("url(")) {
    return { gray: "#888888", isChromaticOrGradient: true };
  }

  const match = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (!match) {
    return { gray: "#888888", isChromaticOrGradient: true };
  }

  const r = Number.parseFloat(match[1]);
  const g = Number.parseFloat(match[2]);
  const b = Number.parseFloat(match[3]);
  const a = match[4] !== undefined ? Number.parseFloat(match[4]) : 1;

  if (a === 0) {
    return { gray: trimmed, isChromaticOrGradient: false };
  }

  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const level = Math.round((lum / 255) * 15);
  const q = Math.min(255, Math.max(0, level * 17));
  const isChromatic = Math.max(r, g, b) - Math.min(r, g, b) > 8;

  const gray = a < 1 ? `rgba(${q}, ${q}, ${q}, ${a})` : `rgb(${q}, ${q}, ${q})`;
  return { gray, isChromaticOrGradient: isChromatic };
}
