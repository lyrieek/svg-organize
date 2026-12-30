const SVG_NS = "http://www.w3.org/2000/svg";
const SKIP_TAGS = new Set(["defs", "style", "title", "desc", "metadata"]);
const EMPTY_PAINT_VALUES = new Set(["", "none", "transparent", "inherit", "initial", "unset"]);

function parseDoc(svgContent: string): { doc: Document; svg: SVGSVGElement } | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgContent, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") return null;
  return { doc, svg: root as unknown as SVGSVGElement };
}

function serializeDoc(doc: Document): string {
  return new XMLSerializer().serializeToString(doc);
}

function findEl(root: Element, path: number[]): Element | null {
  let current: Element = root;
  for (const idx of path) {
    const next = current.children[idx];
    if (!next) return null;
    current = next;
  }
  return current;
}

function getElPath(root: Element, target: Element): number[] | null {
  if (target === root) return [];
  const path: number[] = [];
  let current: Element | null = target;
  while (current && current !== root) {
    const parent: Element | null = current.parentElement;
    if (!parent) return null;
    const idx = Array.prototype.indexOf.call(parent.children, current);
    if (idx < 0) return null;
    path.unshift(idx);
    current = parent;
  }
  return current === root ? path : null;
}

function isAncestorPath(ancestor: number[], candidate: number[]): boolean {
  if (ancestor.length >= candidate.length) return false;
  return ancestor.every((v, i) => candidate[i] === v);
}

function pathEquals(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function comparePaths(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

/** Deduplicate and remove paths whose ancestor is also in the selection. */
function filterTopLevelPaths(paths: number[][]): number[][] {
  const unique: number[][] = [];
  for (const p of paths) {
    if (p.length === 0) continue;
    if (!unique.some((u) => pathEquals(u, p))) {
      unique.push(p);
    }
  }
  return unique.filter((p) => !unique.some((other) => isAncestorPath(other, p))).sort(comparePaths);
}

// ============================================================================
// 1. Layer Reordering, Drag & Drop, Group / Ungroup, Batch Actions
// ============================================================================

export function moveSvgNodeDown(
  svgContent: string,
  path: number[],
): { content: string; newPath: number[] } | null {
  if (path.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const el = findEl(parsed.svg, path);
  if (!el || !el.parentElement) return null;

  const parentEl = el.parentElement;
  const domIndex = path[path.length - 1];
  let nextEl: Element | null = null;
  for (let i = domIndex + 1; i < parentEl.children.length; i++) {
    const candidate = parentEl.children[i];
    if (candidate && !SKIP_TAGS.has(candidate.tagName.toLowerCase())) {
      nextEl = candidate;
      break;
    }
  }
  if (!nextEl) return null;

  parentEl.insertBefore(nextEl, el);
  const newPath = getElPath(parsed.svg, el);
  if (!newPath) return null;
  return { content: serializeDoc(parsed.doc), newPath };
}

export function moveSvgNodeToEdge(
  svgContent: string,
  path: number[],
  edge: "front" | "back",
): { content: string; newPath: number[] } | null {
  if (path.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const el = findEl(parsed.svg, path);
  if (!el || !el.parentElement) return null;

  const parentEl = el.parentElement;
  if (edge === "front") {
    parentEl.appendChild(el);
  } else {
    let firstVisible: Element | null = null;
    for (let i = 0; i < parentEl.children.length; i++) {
      const candidate = parentEl.children[i];
      if (!SKIP_TAGS.has(candidate.tagName.toLowerCase())) {
        firstVisible = candidate;
        break;
      }
    }
    if (firstVisible && firstVisible !== el) {
      parentEl.insertBefore(el, firstVisible);
    }
  }
  const newPath = getElPath(parsed.svg, el);
  if (!newPath) return null;
  return { content: serializeDoc(parsed.doc), newPath };
}

export function moveSvgNodeRelative(
  svgContent: string,
  sourcePath: number[],
  targetPath: number[],
  position: "before" | "after" | "inside",
): { content: string; newPath: number[] } | null {
  if (sourcePath.length === 0) return null;
  if (pathEquals(sourcePath, targetPath) || isAncestorPath(sourcePath, targetPath)) {
    return null;
  }
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const sourceEl = findEl(parsed.svg, sourcePath);
  const targetEl = findEl(parsed.svg, targetPath);
  if (!sourceEl || !targetEl) return null;

  if (position === "inside") {
    const tag = targetEl.tagName.toLowerCase();
    if (tag !== "g" && tag !== "svg") return null;
    targetEl.appendChild(sourceEl);
  } else {
    if (targetPath.length === 0 || !targetEl.parentElement) return null;
    if (position === "before") {
      targetEl.parentElement.insertBefore(sourceEl, targetEl);
    } else {
      targetEl.parentElement.insertBefore(sourceEl, targetEl.nextSibling);
    }
  }

  const newPath = getElPath(parsed.svg, sourceEl);
  if (!newPath) return null;
  return { content: serializeDoc(parsed.doc), newPath };
}

export function groupSvgNodes(
  svgContent: string,
  paths: number[][],
): { content: string; groupPath: number[] } | null {
  const topPaths = filterTopLevelPaths(paths);
  if (topPaths.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  const elements = topPaths
    .map((p) => findEl(parsed.svg, p))
    .filter((el): el is Element => el !== null && el.parentElement !== null);
  if (elements.length === 0) return null;

  const firstEl = elements[0];
  const insertParent = firstEl.parentElement!;

  let idx = 1;
  while (parsed.doc.getElementById(`group-${idx}`)) idx++;
  const groupEl = parsed.doc.createElementNS(SVG_NS, "g");
  groupEl.setAttribute("id", `group-${idx}`);

  insertParent.insertBefore(groupEl, firstEl);
  for (const el of elements) {
    groupEl.appendChild(el);
  }

  const groupPath = getElPath(parsed.svg, groupEl);
  if (!groupPath) return null;
  return { content: serializeDoc(parsed.doc), groupPath };
}

export function ungroupSvgNode(
  svgContent: string,
  path: number[],
): { content: string; childPaths: number[][] } | null {
  if (path.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const groupEl = findEl(parsed.svg, path);
  if (!groupEl || !groupEl.parentElement || groupEl.tagName.toLowerCase() !== "g") {
    return null;
  }

  const parentEl = groupEl.parentElement;
  const groupTransform = groupEl.getAttribute("transform")?.trim() ?? "";
  const groupOpacity = groupEl.getAttribute("opacity")?.trim() ?? "";

  const movedChildren: Element[] = [];
  for (const node of Array.from(groupEl.childNodes)) {
    if (node.nodeType === 1) {
      const childEl = node as Element;
      if (groupTransform) {
        const existing = childEl.getAttribute("transform")?.trim() ?? "";
        childEl.setAttribute(
          "transform",
          existing ? `${groupTransform} ${existing}` : groupTransform,
        );
      }
      if (groupOpacity) {
        const gOp = Number(groupOpacity);
        const cOpStr = childEl.getAttribute("opacity");
        if (Number.isFinite(gOp)) {
          if (cOpStr !== null && Number.isFinite(Number(cOpStr))) {
            childEl.setAttribute("opacity", Number((gOp * Number(cOpStr)).toFixed(4)).toString());
          } else {
            childEl.setAttribute("opacity", groupOpacity);
          }
        }
      }
      movedChildren.push(childEl);
    }
    parentEl.insertBefore(node, groupEl);
  }
  parentEl.removeChild(groupEl);

  const childPaths = movedChildren
    .map((el) => getElPath(parsed.svg, el))
    .filter((p): p is number[] => p !== null);

  return { content: serializeDoc(parsed.doc), childPaths };
}

export function batchDeleteSvgNodes(svgContent: string, paths: number[][]): string | null {
  const topPaths = filterTopLevelPaths(paths);
  if (topPaths.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  const elements = topPaths
    .map((p) => findEl(parsed.svg, p))
    .filter((el): el is Element => el !== null && el.parentElement !== null);
  if (elements.length === 0) return null;

  for (const el of elements) {
    el.parentElement?.removeChild(el);
  }
  return serializeDoc(parsed.doc);
}

export function batchSetSvgNodesVisibility(
  svgContent: string,
  paths: number[][],
  visible: boolean,
): string | null {
  const topPaths = filterTopLevelPaths(paths);
  if (topPaths.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  let changed = false;
  for (const p of topPaths) {
    const el = findEl(parsed.svg, p);
    if (!el) continue;
    if (visible) {
      if (el.getAttribute("display") === "none") {
        el.removeAttribute("display");
        changed = true;
      }
      if (el.getAttribute("visibility") === "hidden") {
        el.removeAttribute("visibility");
        changed = true;
      }
    } else {
      el.setAttribute("display", "none");
      changed = true;
    }
  }
  return changed ? serializeDoc(parsed.doc) : null;
}

export function batchRecolorSvgNodes(
  svgContent: string,
  paths: number[][],
  attr: "fill" | "stroke",
  color: string,
): string | null {
  const topPaths = filterTopLevelPaths(paths);
  if (topPaths.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  for (const p of topPaths) {
    const el = findEl(parsed.svg, p);
    if (!el) continue;
    if (color === "") {
      el.removeAttribute(attr);
    } else {
      el.setAttribute(attr, color);
    }
  }
  return serializeDoc(parsed.doc);
}

// ============================================================================
// 2. Global Color Palette Extraction & Batch Replace
// ============================================================================

export interface SvgColorEntry {
  /** Normalized key (lowercase trimmed, 3-digit hex expanded to 6-digit hex) */
  key: string;
  /** Display color value */
  color: string;
  count: number;
  paths: number[][];
  usesFill: boolean;
  usesStroke: boolean;
  usesStop: boolean;
}

function normalizeColorKey(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (EMPTY_PAINT_VALUES.has(lower) || lower.startsWith("url(")) return null;
  // Expand #rgb -> #rrggbb for grouping
  if (/^#[0-9a-f]{3}$/.test(lower)) {
    return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
  }
  return lower;
}

function parseStyleDeclarations(styleStr: string): Array<[string, string]> {
  const result: Array<[string, string]> = [];
  for (const part of styleStr.split(";")) {
    const idx = part.indexOf(":");
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (prop) result.push([prop, val]);
  }
  return result;
}

export function extractSvgColors(svgContent: string): SvgColorEntry[] {
  const parsed = parseDoc(svgContent);
  if (!parsed) return [];

  const map = new Map<string, SvgColorEntry>();

  const record = (
    raw: string | null | undefined,
    path: number[] | null,
    kind: "fill" | "stroke" | "stop",
  ) => {
    if (!raw) return;
    const key = normalizeColorKey(raw);
    if (!key) return;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        color: key,
        count: 0,
        paths: [],
        usesFill: false,
        usesStroke: false,
        usesStop: false,
      };
      map.set(key, entry);
    }
    entry.count++;
    if (kind === "fill") entry.usesFill = true;
    if (kind === "stroke") entry.usesStroke = true;
    if (kind === "stop") entry.usesStop = true;
    if (path && path.length > 0 && !entry.paths.some((p) => pathEquals(p, path))) {
      entry.paths.push(path);
    }
  };

  function walk(el: Element, path: number[], insideDefs: boolean) {
    const tag = el.tagName.toLowerCase();
    const nextInsideDefs = insideDefs || tag === "defs";
    const visiblePath = nextInsideDefs || SKIP_TAGS.has(tag) ? null : path;

    record(el.getAttribute("fill"), visiblePath, "fill");
    record(el.getAttribute("stroke"), visiblePath, "stroke");
    record(el.getAttribute("stop-color"), visiblePath, "stop");

    const styleAttr = el.getAttribute("style");
    if (styleAttr) {
      for (const [prop, val] of parseStyleDeclarations(styleAttr)) {
        const lowerProp = prop.toLowerCase();
        if (lowerProp === "fill") record(val, visiblePath, "fill");
        else if (lowerProp === "stroke") record(val, visiblePath, "stroke");
        else if (lowerProp === "stop-color") record(val, visiblePath, "stop");
      }
    }

    for (let i = 0; i < el.children.length; i++) {
      walk(el.children[i], [...path, i], nextInsideDefs);
    }
  }

  walk(parsed.svg, [], false);
  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

export function replaceSvgColor(
  svgContent: string,
  fromColorKey: string,
  toColor: string,
): { content: string; replacements: number } | null {
  const targetKey = normalizeColorKey(fromColorKey);
  const nextVal = toColor.trim();
  if (!targetKey || !nextVal) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  let replacements = 0;
  const allEls = [parsed.svg, ...Array.from(parsed.svg.querySelectorAll("*"))];

  for (const el of allEls) {
    for (const attr of ["fill", "stroke", "stop-color"] as const) {
      const val = el.getAttribute(attr);
      if (val && normalizeColorKey(val) === targetKey) {
        el.setAttribute(attr, nextVal);
        replacements++;
      }
    }

    const styleAttr = el.getAttribute("style");
    if (styleAttr) {
      const decls = parseStyleDeclarations(styleAttr);
      let styleChanged = false;
      const updatedDecls = decls.map(([prop, val]): [string, string] => {
        const lowerProp = prop.toLowerCase();
        if (
          (lowerProp === "fill" || lowerProp === "stroke" || lowerProp === "stop-color") &&
          normalizeColorKey(val) === targetKey
        ) {
          styleChanged = true;
          replacements++;
          return [prop, nextVal];
        }
        return [prop, val];
      });
      if (styleChanged) {
        el.setAttribute("style", updatedDecls.map(([p, v]) => `${p}: ${v}`).join("; "));
      }
    }
  }

  if (replacements === 0) return null;
  return { content: serializeDoc(parsed.doc), replacements };
}

// ============================================================================
// 3. One-Click Cleanup & Normalize Toolbox
// ============================================================================

export function fitSvgViewBox(
  svgContent: string,
  bbox: { x: number; y: number; width: number; height: number },
  options: { padding?: number; square?: boolean } = {},
): string | null {
  if (!(bbox.width > 0 && bbox.height > 0)) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  const pad = Math.max(0, options.padding ?? 0);
  let x = bbox.x - pad;
  let y = bbox.y - pad;
  let w = bbox.width + pad * 2;
  let h = bbox.height + pad * 2;

  if (options.square) {
    const side = Math.max(w, h);
    x -= (side - w) / 2;
    y -= (side - h) / 2;
    w = side;
    h = side;
  }

  const fmt = (n: number) => Number(n.toFixed(2)).toString();
  parsed.svg.setAttribute("viewBox", `${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)}`);
  if (parsed.svg.hasAttribute("width")) {
    parsed.svg.setAttribute("width", fmt(w));
  }
  if (parsed.svg.hasAttribute("height")) {
    parsed.svg.setAttribute("height", fmt(h));
  }

  return serializeDoc(parsed.doc);
}

export function removeEmptyGroups(svgContent: string): { content: string; removed: number } | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  let removed = 0;
  let changed = true;
  while (changed) {
    changed = false;
    const groups = Array.from(parsed.svg.querySelectorAll("g"));
    for (const g of groups) {
      if (g.children.length === 0 && (g.textContent?.trim() ?? "") === "") {
        g.parentElement?.removeChild(g);
        removed++;
        changed = true;
      }
    }
  }
  return removed > 0 ? { content: serializeDoc(parsed.doc), removed } : null;
}

export function removeHiddenElements(
  svgContent: string,
): { content: string; removed: number } | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  let removed = 0;
  const elements = Array.from(parsed.svg.querySelectorAll("*"));
  for (const el of elements) {
    if (!el.parentElement) continue;
    const tag = el.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) continue;
    const isHidden =
      el.getAttribute("display") === "none" ||
      el.getAttribute("visibility") === "hidden" ||
      el.getAttribute("opacity") === "0";
    if (isHidden) {
      el.parentElement.removeChild(el);
      removed++;
    }
  }
  return removed > 0 ? { content: serializeDoc(parsed.doc), removed } : null;
}

export function flattenSingleChildGroups(
  svgContent: string,
): { content: string; flattened: number } | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  let flattened = 0;
  let changed = true;
  while (changed) {
    changed = false;
    const groups = Array.from(parsed.svg.querySelectorAll("g"));
    for (const g of groups) {
      if (!g.parentElement) continue;
      if (g.children.length === 1 && g.children[0].tagName.toLowerCase() === "g") {
        const child = g.children[0];
        const parentTransform = g.getAttribute("transform")?.trim() ?? "";
        const childTransform = child.getAttribute("transform")?.trim() ?? "";
        for (const attr of Array.from(child.attributes)) {
          if (attr.name === "id") {
            if (!g.getAttribute("id")) g.setAttribute("id", attr.value);
          } else if (attr.name === "transform") {
            g.setAttribute(
              "transform",
              parentTransform && childTransform
                ? `${parentTransform} ${childTransform}`
                : parentTransform || childTransform,
            );
          } else if (attr.name === "opacity") {
            const pOp = Number(g.getAttribute("opacity") ?? "1");
            const cOp = Number(attr.value);
            if (Number.isFinite(pOp) && Number.isFinite(cOp)) {
              g.setAttribute("opacity", Number((pOp * cOp).toFixed(4)).toString());
            }
          } else {
            g.setAttribute(attr.name, attr.value);
          }
        }
        for (const node of Array.from(child.childNodes)) {
          g.insertBefore(node, child);
        }
        g.removeChild(child);
        flattened++;
        changed = true;
        break;
      }
    }
  }
  return flattened > 0 ? { content: serializeDoc(parsed.doc), flattened } : null;
}

export function deduplicateSvgIds(svgContent: string): { content: string; fixed: number } | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  const seen = new Set<string>();
  const allWithId = Array.from(parsed.doc.querySelectorAll("[id]"));
  let fixed = 0;

  for (const el of allWithId) {
    const id = el.getAttribute("id")?.trim();
    if (!id) continue;
    if (!seen.has(id)) {
      seen.add(id);
      continue;
    }
    let suffix = 2;
    while (seen.has(`${id}-${suffix}`)) suffix++;
    const nextId = `${id}-${suffix}`;
    el.setAttribute("id", nextId);
    seen.add(nextId);
    fixed++;
  }
  return fixed > 0 ? { content: serializeDoc(parsed.doc), fixed } : null;
}

function translatePathData(d: string, dx: number, dy: number): string | null {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return null;

  const fmt = (n: number) => Number(n.toFixed(3)).toString();
  const out: string[] = [];
  let i = 0;
  let cmd = "";
  let isFirstMove = true;

  const readNum = (): number | null => {
    if (i >= tokens.length) return null;
    const v = Number(tokens[i++]);
    return Number.isFinite(v) ? v : null;
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      out.push(cmd);
      if (cmd === "Z" || cmd === "z") continue;
    } else if (!cmd) {
      return null;
    }

    switch (cmd) {
      case "M":
      case "L":
      case "T": {
        const x = readNum();
        const y = readNum();
        if (x === null || y === null) return null;
        out.push(fmt(x + dx), fmt(y + dy));
        if (cmd === "M") {
          isFirstMove = false;
          cmd = "L";
        }
        break;
      }
      case "m": {
        const x = readNum();
        const y = readNum();
        if (x === null || y === null) return null;
        if (isFirstMove) {
          out.push(fmt(x + dx), fmt(y + dy));
          isFirstMove = false;
        } else {
          out.push(fmt(x), fmt(y));
        }
        cmd = "l";
        break;
      }
      case "l":
      case "t": {
        const x = readNum();
        const y = readNum();
        if (x === null || y === null) return null;
        out.push(fmt(x), fmt(y));
        break;
      }
      case "H": {
        const x = readNum();
        if (x === null) return null;
        out.push(fmt(x + dx));
        break;
      }
      case "h":
      case "v": {
        const v = readNum();
        if (v === null) return null;
        out.push(fmt(v));
        break;
      }
      case "V": {
        const y = readNum();
        if (y === null) return null;
        out.push(fmt(y + dy));
        break;
      }
      case "C": {
        for (let k = 0; k < 3; k++) {
          const x = readNum();
          const y = readNum();
          if (x === null || y === null) return null;
          out.push(fmt(x + dx), fmt(y + dy));
        }
        break;
      }
      case "c": {
        for (let k = 0; k < 6; k++) {
          const v = readNum();
          if (v === null) return null;
          out.push(fmt(v));
        }
        break;
      }
      case "S":
      case "Q": {
        for (let k = 0; k < 2; k++) {
          const x = readNum();
          const y = readNum();
          if (x === null || y === null) return null;
          out.push(fmt(x + dx), fmt(y + dy));
        }
        break;
      }
      case "s":
      case "q": {
        for (let k = 0; k < 4; k++) {
          const v = readNum();
          if (v === null) return null;
          out.push(fmt(v));
        }
        break;
      }
      case "A": {
        const rx = readNum();
        const ry = readNum();
        const rot = readNum();
        const la = readNum();
        const sw = readNum();
        const x = readNum();
        const y = readNum();
        if (
          rx === null ||
          ry === null ||
          rot === null ||
          la === null ||
          sw === null ||
          x === null ||
          y === null
        ) {
          return null;
        }
        out.push(fmt(rx), fmt(ry), fmt(rot), fmt(la), fmt(sw), fmt(x + dx), fmt(y + dy));
        break;
      }
      case "a": {
        for (let k = 0; k < 7; k++) {
          const v = readNum();
          if (v === null) return null;
          out.push(fmt(v));
        }
        break;
      }
      default:
        return null;
    }
  }

  return out.join(" ");
}

/** Bake pure `translate(tx, ty)` transforms into element coordinates/paths. */
export function bakeSimpleTransforms(
  svgContent: string,
): { content: string; baked: number } | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;

  const fmt = (n: number) => Number(n.toFixed(3)).toString();
  const translateOnlyRe =
    /^\s*translate\(\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:[\s,]+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))?\s*\)\s*$/;

  let baked = 0;
  const elements = Array.from(parsed.svg.querySelectorAll("[transform]"));

  for (const el of elements) {
    const raw = el.getAttribute("transform") ?? "";
    const match = raw.match(translateOnlyRe);
    if (!match) continue;
    const dx = Number(match[1]);
    const dy = match[2] !== undefined ? Number(match[2]) : 0;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;

    const tag = el.tagName.toLowerCase();
    const shiftAttr = (name: string, delta: number) => {
      const cur = Number(el.getAttribute(name) ?? "0");
      if (!Number.isFinite(cur)) return false;
      el.setAttribute(name, fmt(cur + delta));
      return true;
    };

    let ok = false;
    if (tag === "rect" || tag === "text" || tag === "image") {
      ok = shiftAttr("x", dx) && shiftAttr("y", dy);
    } else if (tag === "circle" || tag === "ellipse") {
      ok = shiftAttr("cx", dx) && shiftAttr("cy", dy);
    } else if (tag === "line") {
      ok = shiftAttr("x1", dx) && shiftAttr("y1", dy) && shiftAttr("x2", dx) && shiftAttr("y2", dy);
    } else if (tag === "polygon" || tag === "polyline") {
      const pts = el.getAttribute("points")?.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
      if (pts && pts.length >= 2 && pts.length % 2 === 0) {
        const nextPts: string[] = [];
        for (let i = 0; i < pts.length; i += 2) {
          nextPts.push(`${fmt(Number(pts[i]) + dx)},${fmt(Number(pts[i + 1]) + dy)}`);
        }
        el.setAttribute("points", nextPts.join(" "));
        ok = true;
      }
    } else if (tag === "path") {
      const d = el.getAttribute("d");
      if (d) {
        const nextD = translatePathData(d, dx, dy);
        if (nextD) {
          el.setAttribute("d", nextD);
          ok = true;
        }
      }
    }

    if (ok) {
      el.removeAttribute("transform");
      baked++;
    }
  }

  return baked > 0 ? { content: serializeDoc(parsed.doc), baked } : null;
}

// ============================================================================
// 4. Clipboard / Developer Converters & SVG Sprite Builder
// ============================================================================

function toCamelCaseAttr(name: string): string {
  if (name === "class") return "className";
  if (name === "for") return "htmlFor";
  if (name.startsWith("data-") || name.startsWith("aria-")) return name;
  if (name === "xlink:href") return "xlinkHref";
  if (name === "xml:space") return "xmlSpace";
  return name.replace(/[-:]([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function cssStyleToJsxObject(styleStr: string): string {
  const entries = parseStyleDeclarations(styleStr).map(([prop, val]) => {
    const camel = prop.toLowerCase().replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    const escaped = val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `${camel}: "${escaped}"`;
  });
  return `{{ ${entries.join(", ")} }}`;
}

export function convertSvgToJsx(svgContent: string, componentName = "SvgIcon"): string {
  let clean = svgContent
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  // Convert inline style="..." to style={{ ... }}
  clean = clean.replace(/\bstyle="([^"]*)"/g, (_, styleVal: string) => {
    return `style=${cssStyleToJsxObject(styleVal)}`;
  });

  // Convert kebab-case / namespaced attributes to JSX camelCase
  clean = clean.replace(
    /\s([a-zA-Z_:][\w:.-]*)=("[^"]*")/g,
    (full, attrName: string, val: string) => {
      if (attrName === "xmlns:xlink") return "";
      const jsxName = toCamelCaseAttr(attrName);
      if (jsxName === attrName) return full;
      return ` ${jsxName}=${val}`;
    },
  );

  const indented = clean
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");

  return `export function ${componentName}(props: React.SVGProps<SVGSVGElement>) {\n  return (\n${indented.replace(/<svg\b/, "<svg {...props}")}\n  );\n}\n`;
}

export function convertSvgToVue(svgContent: string): string {
  const clean = svgContent
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .trim();
  const indented = clean
    .split("\n")
    .map((line) => `  ${line}`)
    .join("\n");
  return `<template>\n${indented}\n</template>\n`;
}

export function convertSvgToDataUri(svgContent: string): string {
  const compact = svgContent
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s+/g, " ")
    .replace(/>\s+</g, "><")
    .trim();
  const encoded = encodeURIComponent(compact)
    .replace(/'/g, "%27")
    .replace(/"/g, "%22")
    .replace(/%20/g, " ")
    .replace(/%3D/g, "=")
    .replace(/%3A/g, ":")
    .replace(/%2F/g, "/");
  return `url("data:image/svg+xml,${encoded}")`;
}

export function buildSvgSprite(items: Array<{ name: string; content: string }>): string {
  const symbols: string[] = [];
  const usedIds = new Set<string>();

  for (const item of items) {
    const parsed = parseDoc(item.content);
    if (!parsed) continue;
    const { svg } = parsed;

    const rawStem = item.name
      .replace(/\.svgz?$/i, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    let id = rawStem || "icon";
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${rawStem || "icon"}-${suffix++}`;
    }
    usedIds.add(id);

    const viewBox =
      svg.getAttribute("viewBox") ??
      `0 0 ${svg.getAttribute("width") ?? "24"} ${svg.getAttribute("height") ?? "24"}`;
    const inner = Array.from(svg.childNodes)
      .map((n) => new XMLSerializer().serializeToString(n))
      .join("");
    symbols.push(`  <symbol id="${id}" viewBox="${viewBox}">${inner}</symbol>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" style="display: none">\n${symbols.join("\n")}\n</svg>\n`;
}

// ============================================================================
// 5. Element Duplicate, Nudge, Flip, XML Prettify & <defs> Helpers
// ============================================================================

export function duplicateSvgNode(
  svgContent: string,
  path: number[],
): { content: string; newPath: number[] } | null {
  if (path.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const el = findEl(parsed.svg, path);
  if (!el || !el.parentElement) return null;

  const clone = el.cloneNode(true) as Element;
  const origId = clone.getAttribute("id");
  if (origId) {
    let idx = 2;
    while (parsed.doc.getElementById(`${origId}-copy-${idx}`)) idx++;
    clone.setAttribute("id", `${origId}-copy-${idx}`);
  }

  // Offset duplicate slightly so user sees it immediately
  const existingTransform = clone.getAttribute("transform")?.trim() ?? "";
  clone.setAttribute(
    "transform",
    existingTransform ? `translate(10, 10) ${existingTransform}` : "translate(10, 10)",
  );

  el.parentElement.insertBefore(clone, el.nextSibling);
  const newPath = getElPath(parsed.svg, clone);
  if (!newPath) return null;
  return { content: serializeDoc(parsed.doc), newPath };
}

export function nudgeSvgNode(
  svgContent: string,
  path: number[],
  dx: number,
  dy: number,
): string | null {
  if (path.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const el = findEl(parsed.svg, path);
  if (!el) return null;

  const existing = el.getAttribute("transform") ?? "";
  const match = existing.match(
    /^\s*translate\(\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:[\s,]+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))?\s*\)\s*(.*)$/,
  );
  let x = dx;
  let y = dy;
  let rest = existing.trim();
  if (match) {
    x += Number.parseFloat(match[1]) || 0;
    y += match[2] !== undefined ? Number.parseFloat(match[2]) || 0 : 0;
    rest = match[3].trim();
  }
  const rx = Math.round(x * 100) / 100;
  const ry = Math.round(y * 100) / 100;
  const tPart = rx === 0 && ry === 0 ? "" : `translate(${rx}, ${ry})`;
  const next = tPart && rest ? `${tPart} ${rest}` : tPart || rest;
  if (next) el.setAttribute("transform", next);
  else el.removeAttribute("transform");

  return serializeDoc(parsed.doc);
}

export function flipSvgNode(
  svgContent: string,
  path: number[],
  axis: "h" | "v",
  center?: { cx: number; cy: number },
): string | null {
  if (path.length === 0) return null;
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const el = findEl(parsed.svg, path);
  if (!el) return null;

  const cx = Math.round((center?.cx ?? 0) * 100) / 100;
  const cy = Math.round((center?.cy ?? 0) * 100) / 100;
  const sx = axis === "h" ? -1 : 1;
  const sy = axis === "v" ? -1 : 1;
  const flipPart =
    cx !== 0 || cy !== 0
      ? `translate(${cx}, ${cy}) scale(${sx}, ${sy}) translate(${-cx}, ${-cy})`
      : `scale(${sx}, ${sy})`;
  const existing = el.getAttribute("transform")?.trim() ?? "";
  el.setAttribute("transform", existing ? `${flipPart} ${existing}` : flipPart);
  return serializeDoc(parsed.doc);
}

export function prettifySvgXml(svgContent: string): string | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const raw = serializeDoc(parsed.doc);
  const formatted: string[] = [];
  const tokens = raw.replace(/>\s*</g, ">\n<").split("\n");
  let indent = 0;
  for (const rawLine of tokens) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^<\/\w/.test(line)) {
      indent = Math.max(0, indent - 1);
    }
    formatted.push(`${"  ".repeat(indent)}${line}`);
    if (/^<[^/!?](?:[^>]*[^/])?>$/.test(line) && !/<\/[^>]+>$/.test(line)) {
      indent++;
    }
  }
  return formatted.join("\n") + "\n";
}

export interface DefsStopInfo {
  index: number;
  offset: string;
  color: string;
  opacity: string;
}

export interface DefsItemInfo {
  path: number[];
  tag: string;
  id: string;
  stops?: DefsStopInfo[];
}

export function extractDefsItems(svgContent: string): DefsItemInfo[] {
  const parsed = parseDoc(svgContent);
  if (!parsed) return [];
  const items: DefsItemInfo[] = [];

  for (let i = 0; i < parsed.svg.children.length; i++) {
    const child = parsed.svg.children[i];
    if (child.tagName.toLowerCase() !== "defs") continue;
    for (let j = 0; j < child.children.length; j++) {
      const defEl = child.children[j];
      const tag = defEl.tagName.toLowerCase();
      const id = defEl.getAttribute("id") ?? "";
      const info: DefsItemInfo = { path: [i, j], tag, id };
      if (tag === "lineargradient" || tag === "radialgradient") {
        const stops: DefsStopInfo[] = [];
        for (let k = 0; k < defEl.children.length; k++) {
          const st = defEl.children[k];
          if (st.tagName.toLowerCase() !== "stop") continue;
          stops.push({
            index: k,
            offset:
              st.getAttribute("offset") ??
              `${Math.round((k / Math.max(1, defEl.children.length - 1)) * 100)}%`,
            color: st.getAttribute("stop-color") ?? "#000000",
            opacity: st.getAttribute("stop-opacity") ?? "",
          });
        }
        info.stops = stops;
      }
      items.push(info);
    }
  }
  return items;
}

export function updateGradientStop(
  svgContent: string,
  gradientPath: number[],
  stopIndex: number,
  attr: "offset" | "stop-color" | "stop-opacity",
  value: string,
): string | null {
  const parsed = parseDoc(svgContent);
  if (!parsed) return null;
  const gradEl = findEl(parsed.svg, gradientPath);
  if (!gradEl) return null;
  const stopEl = gradEl.children[stopIndex];
  if (!stopEl) return null;
  if (value === "") stopEl.removeAttribute(attr);
  else stopEl.setAttribute(attr, value);
  return serializeDoc(parsed.doc);
}
