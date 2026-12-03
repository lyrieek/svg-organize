export interface Point {
  x: number;
  y: number;
}

type PathSegment =
  | { cmd: "L"; start: Point; end: Point }
  | { cmd: "C"; start: Point; c1: Point; c2: Point; end: Point }
  | { cmd: "Q"; start: Point; c: Point; end: Point }
  | {
      cmd: "A";
      start: Point;
      rx: number;
      ry: number;
      xAxisRotation: number;
      largeArcFlag: number;
      sweepFlag: number;
      end: Point;
    };

interface Subpath {
  start: Point;
  segments: PathSegment[];
  closed: boolean;
}

function fmt(n: number): string {
  if (Object.is(n, -0)) return "0";
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Tokenize an SVG path `d` string into command letters and numbers,
 * properly handling arc flags (`0`/`1` without separators) and signs/exponents.
 */
function tokenizePathData(d: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const len = d.length;

  const isDigit = (ch: string) => ch >= "0" && ch <= "9";
  const isCmd = (ch: string) => /[a-zA-Z]/.test(ch) && ch !== "e" && ch !== "E";

  let currentCmd = "";
  let argIndex = 0;

  while (i < len) {
    const ch = d[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") {
      i++;
      continue;
    }

    if (isCmd(ch)) {
      tokens.push(ch);
      currentCmd = ch;
      argIndex = 0;
      i++;
      continue;
    }

    // Arc commands (A/a) have 7 args; args 3 (large-arc) and 4 (sweep) are single-bit flags
    const upper = currentCmd.toUpperCase();
    if (upper === "A" && (argIndex % 7 === 3 || argIndex % 7 === 4)) {
      if (ch === "0" || ch === "1") {
        tokens.push(ch);
        argIndex++;
        i++;
        continue;
      }
    }

    // Parse a number: [+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?
    const start = i;
    if (d[i] === "+" || d[i] === "-") i++;
    while (i < len && isDigit(d[i])) i++;
    if (i < len && d[i] === ".") {
      i++;
      while (i < len && isDigit(d[i])) i++;
    }
    if (i < len && (d[i] === "e" || d[i] === "E")) {
      const expPos = i;
      i++;
      if (i < len && (d[i] === "+" || d[i] === "-")) i++;
      if (i < len && isDigit(d[i])) {
        while (i < len && isDigit(d[i])) i++;
      } else {
        i = expPos;
      }
    }

    if (i > start) {
      tokens.push(d.slice(start, i));
      argIndex++;
    } else {
      i++;
    }
  }

  return tokens;
}

/** Parse SVG path `d` into normalized absolute subpaths. */
function parseSubpaths(d: string): Subpath[] {
  const tokens = tokenizePathData(d);
  const subpaths: Subpath[] = [];

  let idx = 0;
  let cur: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let currentSubpath: Subpath | null = null;
  let lastCmd = "";
  let lastCubicCtrl: Point | null = null;
  let lastQuadCtrl: Point | null = null;

  const nextNum = (): number => {
    const val = Number(tokens[idx++]);
    return Number.isFinite(val) ? val : 0;
  };
  const hasNum = (): boolean => idx < tokens.length && !/^[a-zA-Z]$/.test(tokens[idx]);

  const ensureSubpath = () => {
    if (!currentSubpath) {
      currentSubpath = { start: { ...cur }, segments: [], closed: false };
      subpaths.push(currentSubpath);
    }
  };

  while (idx < tokens.length) {
    const token = tokens[idx];
    if (!/^[a-zA-Z]$/.test(token)) {
      idx++;
      continue;
    }
    const cmd = token;
    idx++;

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === "Z") {
      if (currentSubpath) {
        currentSubpath.closed = true;
        cur = { ...start };
      }
      lastCubicCtrl = null;
      lastQuadCtrl = null;
      lastCmd = upper;
      continue;
    }

    let firstPair = true;
    while (hasNum()) {
      if (upper === "M") {
        const x = nextNum() + (isRel ? cur.x : 0);
        const y = nextNum() + (isRel ? cur.y : 0);
        if (firstPair) {
          cur = { x, y };
          start = { x, y };
          currentSubpath = { start: { x, y }, segments: [], closed: false };
          subpaths.push(currentSubpath);
          firstPair = false;
        } else {
          ensureSubpath();
          const end = { x, y };
          currentSubpath!.segments.push({ cmd: "L", start: { ...cur }, end });
          cur = end;
        }
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (upper === "L") {
        ensureSubpath();
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({ cmd: "L", start: { ...cur }, end });
        cur = end;
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (upper === "H") {
        ensureSubpath();
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: cur.y,
        };
        currentSubpath!.segments.push({ cmd: "L", start: { ...cur }, end });
        cur = end;
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (upper === "V") {
        ensureSubpath();
        const end = {
          x: cur.x,
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({ cmd: "L", start: { ...cur }, end });
        cur = end;
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else if (upper === "C") {
        ensureSubpath();
        const c1 = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        const c2 = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({ cmd: "C", start: { ...cur }, c1, c2, end });
        lastCubicCtrl = c2;
        lastQuadCtrl = null;
        cur = end;
      } else if (upper === "S") {
        ensureSubpath();
        const c1: Point =
          lastCmd === "C" || lastCmd === "S"
            ? {
                x: 2 * cur.x - (lastCubicCtrl?.x ?? cur.x),
                y: 2 * cur.y - (lastCubicCtrl?.y ?? cur.y),
              }
            : { ...cur };
        const c2 = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({ cmd: "C", start: { ...cur }, c1, c2, end });
        lastCubicCtrl = c2;
        lastQuadCtrl = null;
        cur = end;
      } else if (upper === "Q") {
        ensureSubpath();
        const c = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({ cmd: "Q", start: { ...cur }, c, end });
        lastQuadCtrl = c;
        lastCubicCtrl = null;
        cur = end;
      } else if (upper === "T") {
        ensureSubpath();
        const c: Point =
          lastCmd === "Q" || lastCmd === "T"
            ? {
                x: 2 * cur.x - (lastQuadCtrl?.x ?? cur.x),
                y: 2 * cur.y - (lastQuadCtrl?.y ?? cur.y),
              }
            : { ...cur };
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({ cmd: "Q", start: { ...cur }, c, end });
        lastQuadCtrl = c;
        lastCubicCtrl = null;
        cur = end;
      } else if (upper === "A") {
        ensureSubpath();
        const rx = nextNum();
        const ry = nextNum();
        const xAxisRotation = nextNum();
        const largeArcFlag = nextNum() ? 1 : 0;
        const sweepFlag = nextNum() ? 1 : 0;
        const end = {
          x: nextNum() + (isRel ? cur.x : 0),
          y: nextNum() + (isRel ? cur.y : 0),
        };
        currentSubpath!.segments.push({
          cmd: "A",
          start: { ...cur },
          rx,
          ry,
          xAxisRotation,
          largeArcFlag,
          sweepFlag,
          end,
        });
        cur = end;
        lastCubicCtrl = null;
        lastQuadCtrl = null;
      } else {
        break;
      }
      lastCmd = upper;
    }
  }

  return subpaths.filter((sp) => sp.segments.length > 0);
}

function serializeSubpath(sp: Subpath): string {
  const parts: string[] = [`M${fmt(sp.start.x)} ${fmt(sp.start.y)}`];
  for (const seg of sp.segments) {
    if (seg.cmd === "L") {
      parts.push(`L${fmt(seg.end.x)} ${fmt(seg.end.y)}`);
    } else if (seg.cmd === "C") {
      parts.push(
        `C${fmt(seg.c1.x)} ${fmt(seg.c1.y)} ${fmt(seg.c2.x)} ${fmt(seg.c2.y)} ${fmt(seg.end.x)} ${fmt(seg.end.y)}`,
      );
    } else if (seg.cmd === "Q") {
      parts.push(`Q${fmt(seg.c.x)} ${fmt(seg.c.y)} ${fmt(seg.end.x)} ${fmt(seg.end.y)}`);
    } else if (seg.cmd === "A") {
      parts.push(
        `A${fmt(seg.rx)} ${fmt(seg.ry)} ${fmt(seg.xAxisRotation)} ${seg.largeArcFlag} ${seg.sweepFlag} ${fmt(seg.end.x)} ${fmt(seg.end.y)}`,
      );
    }
  }
  if (sp.closed) {
    parts.push("Z");
  }
  return parts.join("");
}

function serializeSubpaths(subpaths: Subpath[]): string {
  return subpaths.map(serializeSubpath).join("");
}

/** Subdivide a single segment into two halves when a subpath has only 1 segment. */
function splitSingleSegment(seg: PathSegment): [PathSegment, PathSegment] | null {
  if (seg.cmd === "L") {
    const mid = { x: (seg.start.x + seg.end.x) / 2, y: (seg.start.y + seg.end.y) / 2 };
    return [
      { cmd: "L", start: seg.start, end: mid },
      { cmd: "L", start: mid, end: seg.end },
    ];
  }
  if (seg.cmd === "Q") {
    const m0 = { x: (seg.start.x + seg.c.x) / 2, y: (seg.start.y + seg.c.y) / 2 };
    const m1 = { x: (seg.c.x + seg.end.x) / 2, y: (seg.c.y + seg.end.y) / 2 };
    const mid = { x: (m0.x + m1.x) / 2, y: (m0.y + m1.y) / 2 };
    return [
      { cmd: "Q", start: seg.start, c: m0, end: mid },
      { cmd: "Q", start: mid, c: m1, end: seg.end },
    ];
  }
  if (seg.cmd === "C") {
    const p01 = { x: (seg.start.x + seg.c1.x) / 2, y: (seg.start.y + seg.c1.y) / 2 };
    const p12 = { x: (seg.c1.x + seg.c2.x) / 2, y: (seg.c1.y + seg.c2.y) / 2 };
    const p23 = { x: (seg.c2.x + seg.end.x) / 2, y: (seg.c2.y + seg.end.y) / 2 };
    const p012 = { x: (p01.x + p12.x) / 2, y: (p01.y + p12.y) / 2 };
    const p123 = { x: (p12.x + p23.x) / 2, y: (p12.y + p23.y) / 2 };
    const mid = { x: (p012.x + p123.x) / 2, y: (p012.y + p123.y) / 2 };
    return [
      { cmd: "C", start: seg.start, c1: p01, c2: p012, end: mid },
      { cmd: "C", start: mid, c1: p123, c2: p23, end: seg.end },
    ];
  }
  return null;
}

function pointsClose(a: Point, b: Point, eps = 1e-3): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= eps;
}

function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segmentsProperlyIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);
  return (
    ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6))
  );
}

function isValidInternalDiagonal(poly: Point[], i: number, j: number): boolean {
  const a = poly[i];
  const b = poly[j];
  if (pointsClose(a, b)) return false;

  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (!pointInPolygon(mid, poly)) return false;

  const n = poly.length;
  for (let k = 0; k < n; k++) {
    const kNext = (k + 1) % n;
    if (k === i || kNext === i || k === j || kNext === j) continue;
    if (segmentsProperlyIntersect(a, b, poly[k], poly[kNext])) {
      return false;
    }
  }
  return true;
}

/**
 * Split a closed subpath into two closed subpaths along a shared chord (collinear edge),
 * targeting `ratio` (e.g. 0.5 for 2-way, 0.333 for first cut of 3-way).
 */
function splitClosedSubpathInTwo(sp: Subpath, ratio: number): [Subpath, Subpath] | null {
  const segs = [...sp.segments];
  const lastEnd = segs[segs.length - 1]?.end ?? sp.start;
  if (!pointsClose(lastEnd, sp.start)) {
    segs.push({ cmd: "L", start: { ...lastEnd }, end: { ...sp.start } });
  }

  const n = segs.length;
  if (n < 2) return null;

  if (n === 2) {
    // Only 2 segments: subdivide the longer one so we have >= 3 vertices
    const d0 = Math.hypot(segs[0].end.x - segs[0].start.x, segs[0].end.y - segs[0].start.y);
    const d1 = Math.hypot(segs[1].end.x - segs[1].start.x, segs[1].end.y - segs[1].start.y);
    const targetIdx = d0 >= d1 ? 0 : 1;
    const halved = splitSingleSegment(segs[targetIdx]);
    if (halved) {
      segs.splice(targetIdx, 1, halved[0], halved[1]);
    }
  }

  const m = segs.length;
  if (m < 3) return null;

  const vertices = segs.map((s) => s.start);
  const targetSpan = Math.max(1, Math.min(m - 1, Math.round(m * ratio)));

  let bestPair: [number, number] | null = null;
  let bestScore = Infinity;

  // Search for a valid internal diagonal with balanced span and compact chord length
  const maxDim = vertices.reduce(
    (acc, v) => Math.max(acc, Math.abs(v.x - vertices[0].x) + Math.abs(v.y - vertices[0].y)),
    1,
  );

  for (let i = 0; i < m; i++) {
    for (let span = 2; span <= m - 2; span++) {
      const j = (i + span) % m;
      if (j <= i) continue;
      if (!isValidInternalDiagonal(vertices, i, j)) continue;

      const actualSpan = j - i;
      const balancePenalty =
        Math.min(Math.abs(actualSpan - targetSpan), Math.abs(m - actualSpan - targetSpan)) / m;
      const dist = Math.hypot(vertices[j].x - vertices[i].x, vertices[j].y - vertices[i].y);
      const score = balancePenalty * 2 + dist / maxDim;

      if (score < bestScore) {
        bestScore = score;
        bestPair = [i, j];
      }
    }
  }

  // Fallback if polygon is self-intersecting or degenerate: split by targetSpan
  const [cutA, cutB] = bestPair ?? [0, Math.min(m - 1, Math.max(1, targetSpan))];

  const part1Segs = segs.slice(cutA, cutB);
  const part2Segs = [...segs.slice(cutB), ...segs.slice(0, cutA)];

  return [
    { start: { ...segs[cutA].start }, segments: part1Segs, closed: true },
    { start: { ...segs[cutB].start }, segments: part2Segs, closed: true },
  ];
}

function splitOpenSubpathInTwo(sp: Subpath, ratio: number): [Subpath, Subpath] | null {
  const segs = [...sp.segments];
  if (segs.length === 0) return null;
  if (segs.length === 1) {
    const halved = splitSingleSegment(segs[0]);
    if (!halved) return null;
    return [
      { start: { ...halved[0].start }, segments: [halved[0]], closed: false },
      { start: { ...halved[1].start }, segments: [halved[1]], closed: false },
    ];
  }

  const cut = Math.max(1, Math.min(segs.length - 1, Math.round(segs.length * ratio)));
  const firstSegs = segs.slice(0, cut);
  const secondSegs = segs.slice(cut);
  return [
    { start: { ...firstSegs[0].start }, segments: firstSegs, closed: false },
    { start: { ...secondSegs[0].start }, segments: secondSegs, closed: false },
  ];
}

function splitSingleSubpath(sp: Subpath, count: 2 | 3): Subpath[] | null {
  const splitTwo = sp.closed ? splitClosedSubpathInTwo : splitOpenSubpathInTwo;

  if (count === 2) {
    const pair = splitTwo(sp, 0.5);
    return pair ? [pair[0], pair[1]] : null;
  }

  // 3-way split: cut ~1/3 first, then split the larger ~2/3 piece in half
  const firstCut = splitTwo(sp, 1 / 3);
  if (!firstCut) return null;

  const [a, b] = firstCut;
  const largerFirst = a.segments.length > b.segments.length;
  const target = largerFirst ? a : b;
  const other = largerFirst ? b : a;

  const secondCut = splitTwo(target, 0.5);
  if (!secondCut) return [a, b];

  return largerFirst ? [secondCut[0], secondCut[1], other] : [other, secondCut[0], secondCut[1]];
}

/**
 * Split an SVG path `d` attribute into `count` (2 or 3) valid `d` strings.
 * - If the path has multiple subpaths (>= count), distributes subpaths across groups.
 * - Otherwise splits the largest subpath(s) geometrically (shared chord for closed shapes).
 */
export function splitPathData(d: string, count: 2 | 3): string[] | null {
  const subpaths = parseSubpaths(d);
  if (subpaths.length === 0) return null;

  if (subpaths.length >= count) {
    // Partition subpaths into `count` contiguous groups balanced by serialized length
    const weights = subpaths.map((sp) => serializeSubpath(sp).length);
    const total = weights.reduce((a, b) => a + b, 0);
    const groups: Subpath[][] = [];
    let cursor = 0;

    for (let g = 0; g < count; g++) {
      const remainingGroups = count - g;
      if (remainingGroups === 1) {
        groups.push(subpaths.slice(cursor));
        break;
      }
      const targetWeight = weights.slice(cursor).reduce((a, b) => a + b, 0) / remainingGroups;
      let acc = 0;
      const startIdx = cursor;
      while (cursor < subpaths.length - (remainingGroups - 1)) {
        acc += weights[cursor];
        cursor++;
        if (acc >= targetWeight) break;
      }
      if (cursor === startIdx) cursor++;
      groups.push(subpaths.slice(startIdx, cursor));
    }

    if (total > 0 && groups.length === count) {
      return groups.map(serializeSubpaths);
    }
  }

  if (subpaths.length === 1) {
    const parts = splitSingleSubpath(subpaths[0], count);
    return parts ? parts.map((p) => serializeSubpath(p)) : null;
  }

  // 2 subpaths and count === 3: split the larger subpath into 2
  const len0 = subpaths[0].segments.length;
  const len1 = subpaths[1].segments.length;
  const splitIdx = len0 >= len1 ? 0 : 1;
  const splitTwo = splitSingleSubpath(subpaths[splitIdx], 2);
  if (!splitTwo) return null;

  const result =
    splitIdx === 0
      ? [splitTwo[0], splitTwo[1], subpaths[1]]
      : [subpaths[0], splitTwo[0], splitTwo[1]];
  return result.map((p) => serializeSubpath(p));
}
