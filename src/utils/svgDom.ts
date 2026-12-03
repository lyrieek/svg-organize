import { optimize } from "svgo/browser";

import { splitPathData } from "./pathSplit";

export interface SvgNodeInfo {
  path: number[];
  tag: string;
  domId: string | null;
  visible: boolean;
  attributes: Record<string, string>;
  textContent?: string;
  children: SvgNodeInfo[];
}

export type CreatableSvgTag =
  | "g"
  | "path"
  | "rect"
  | "text"
  | "ellipse"
  | "clipPath"
  | "line"
  | "circle"
  | "linearGradient"
  | "filter"
  | "polygon"
  | "polyline"
  | "tspan";

export interface ParsedSvg {
  valid: boolean;
  error?: string;
  root: SvgNodeInfo | null;
  width: string;
  height: string;
  viewBox: string;
}

const SKIP_TAGS = new Set(["defs", "style", "title", "desc", "metadata"]);

function parseDocument(
  svgContent: string,
): { doc: Document; svg: SVGSVGElement } | { error: string } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgContent, "image/svg+xml");
  const parserError = doc.querySelector("parsererror");
  if (parserError) {
    return { error: parserError.textContent?.trim() || "Invalid SVG XML" };
  }
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") {
    return { error: "Root element must be <svg>" };
  }
  return { doc, svg: root as unknown as SVGSVGElement };
}

function getDirectTextContent(el: Element): string {
  let text = "";
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === 3) {
      text += child.textContent ?? "";
    }
  }
  return text;
}

function elementToNodeInfo(el: Element, path: number[]): SvgNodeInfo {
  const attributes: Record<string, string> = {};
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    attributes[attr.name] = attr.value;
  }

  const tag = el.tagName.toLowerCase();
  const children: SvgNodeInfo[] = [];
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    const childTag = child.tagName.toLowerCase();
    if (!SKIP_TAGS.has(childTag)) {
      children.push(elementToNodeInfo(child, [...path, i]));
    }
  }

  return {
    path,
    tag,
    domId: el.getAttribute("id"),
    visible: el.getAttribute("display") !== "none" && el.getAttribute("visibility") !== "hidden",
    attributes,
    ...(tag === "text" || tag === "tspan" ? { textContent: getDirectTextContent(el) } : {}),
    children,
  };
}

export function parseSvgTree(svgContent: string): ParsedSvg {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) {
    return {
      valid: false,
      error: parsed.error,
      root: null,
      width: "",
      height: "",
      viewBox: "",
    };
  }

  const { svg } = parsed;
  const root = elementToNodeInfo(svg, []);
  return {
    valid: true,
    root,
    width: svg.getAttribute("width") ?? "",
    height: svg.getAttribute("height") ?? "",
    viewBox: svg.getAttribute("viewBox") ?? "",
  };
}

function findElementByPath(root: Element, path: number[]): Element | null {
  let current: Element = root;
  for (const idx of path) {
    const next = current.children[idx];
    if (!next) return null;
    current = next;
  }
  return current;
}

export function getNodeByPath(svgContent: string, path: number[]): SvgNodeInfo | null {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el) return null;
  return elementToNodeInfo(el, path);
}

export function updateSvgNodeAttribute(
  svgContent: string,
  path: number[],
  attrName: string,
  attrValue: string,
): string | null {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el) return null;

  if (attrValue === "") {
    el.removeAttribute(attrName);
  } else {
    el.setAttribute(attrName, attrValue);
  }
  return new XMLSerializer().serializeToString(parsed.doc);
}

export function updateSvgNodeTextContent(
  svgContent: string,
  path: number[],
  textValue: string,
): string | null {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el) return null;

  // Update only direct text nodes so child <tspan> elements inside <text> are preserved.
  const textNodes: ChildNode[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === 3) {
      textNodes.push(child);
    }
  }

  if (textNodes.length > 0) {
    textNodes[0].textContent = textValue;
    for (let i = 1; i < textNodes.length; i++) {
      el.removeChild(textNodes[i]);
    }
  } else if (textValue !== "") {
    const textNode = parsed.doc.createTextNode(textValue);
    el.insertBefore(textNode, el.firstChild);
  }

  return new XMLSerializer().serializeToString(parsed.doc);
}

export function toggleSvgNodeVisibility(svgContent: string, path: number[]): string | null {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el) return null;

  if (el.getAttribute("display") === "none") {
    el.removeAttribute("display");
  } else {
    el.setAttribute("display", "none");
  }
  return new XMLSerializer().serializeToString(parsed.doc);
}

export function deleteSvgNode(svgContent: string, path: number[]): string | null {
  if (path.length === 0) return null;
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el || !el.parentElement) return null;
  el.parentElement.removeChild(el);
  return new XMLSerializer().serializeToString(parsed.doc);
}

export function moveSvgNodeUp(
  svgContent: string,
  path: number[],
): { content: string; newPath: number[] } | null {
  if (path.length === 0) return null;
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el || !el.parentElement) return null;

  const parentEl = el.parentElement;
  const domIndex = path[path.length - 1];
  let prevEl: Element | null = null;
  let prevDomIndex = -1;
  for (let i = domIndex - 1; i >= 0; i--) {
    const candidate = parentEl.children[i];
    if (candidate && !SKIP_TAGS.has(candidate.tagName.toLowerCase())) {
      prevEl = candidate;
      prevDomIndex = i;
      break;
    }
  }
  if (!prevEl || prevDomIndex < 0) return null;

  parentEl.insertBefore(el, prevEl);
  return {
    content: new XMLSerializer().serializeToString(parsed.doc),
    newPath: [...path.slice(0, -1), prevDomIndex],
  };
}

function getVisibleChildElements(el: Element): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    if (!SKIP_TAGS.has(child.tagName.toLowerCase())) {
      result.push(child);
    }
  }
  return result;
}

/** Merge `childEl` into `parentEl`, combining SVG attributes and unwrapping `childEl`'s children. */
function mergeNestedGroups(parentEl: Element, childEl: Element, preferChildId: boolean): void {
  const parentId = parentEl.getAttribute("id");
  const childId = childEl.getAttribute("id");

  for (let i = 0; i < childEl.attributes.length; i++) {
    const attr = childEl.attributes[i];
    const name = attr.name;
    const value = attr.value;

    if (name === "id") {
      if (preferChildId || !parentId) {
        parentEl.setAttribute("id", value);
      }
      continue;
    }

    if (name === "transform") {
      const parentTransform = parentEl.getAttribute("transform")?.trim() ?? "";
      const childTransform = value.trim();
      if (parentTransform && childTransform) {
        parentEl.setAttribute("transform", `${parentTransform} ${childTransform}`);
      } else if (childTransform) {
        parentEl.setAttribute("transform", childTransform);
      }
      continue;
    }

    if (name === "style") {
      const parentStyle = parentEl.getAttribute("style")?.trim() ?? "";
      const childStyle = value.trim();
      if (parentStyle && childStyle) {
        parentEl.setAttribute("style", `${parentStyle.replace(/;+\s*$/, "")}; ${childStyle}`);
      } else if (childStyle) {
        parentEl.setAttribute("style", childStyle);
      }
      continue;
    }

    if (name === "opacity") {
      const parentOpacity = parentEl.getAttribute("opacity");
      if (parentOpacity !== null) {
        const pNum = Number(parentOpacity);
        const cNum = Number(value);
        if (Number.isFinite(pNum) && Number.isFinite(cNum)) {
          parentEl.setAttribute("opacity", Number((pNum * cNum).toFixed(6)).toString());
          continue;
        }
      }
      parentEl.setAttribute("opacity", value);
      continue;
    }

    if (name === "class") {
      const parentClass = parentEl.getAttribute("class")?.trim() ?? "";
      const childClass = value.trim();
      if (parentClass && childClass) {
        const merged = Array.from(
          new Set([...parentClass.split(/\s+/), ...childClass.split(/\s+/)]),
        ).join(" ");
        parentEl.setAttribute("class", merged);
      } else if (childClass) {
        parentEl.setAttribute("class", childClass);
      }
      continue;
    }

    parentEl.setAttribute(name, value);
  }

  if (preferChildId && !childId && parentId) {
    parentEl.setAttribute("id", parentId);
  }

  for (const node of Array.from(childEl.childNodes)) {
    parentEl.insertBefore(node, childEl);
  }
  parentEl.removeChild(childEl);
}

export function mergeSvgGroupWithChild(svgContent: string, path: number[]): string | null {
  if (path.length === 0) return null;
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const parentEl = findElementByPath(parsed.svg, path);
  if (!parentEl || parentEl.tagName.toLowerCase() !== "g") return null;

  const visibleChildren = getVisibleChildElements(parentEl);
  if (visibleChildren.length !== 1 || visibleChildren[0].tagName.toLowerCase() !== "g") {
    return null;
  }

  mergeNestedGroups(parentEl, visibleChildren[0], false);
  return new XMLSerializer().serializeToString(parsed.doc);
}

export function mergeSvgGroupWithParent(svgContent: string, path: number[]): string | null {
  if (path.length < 2) return null;
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const childEl = findElementByPath(parsed.svg, path);
  const parentEl = childEl?.parentElement;
  if (
    !childEl ||
    !parentEl ||
    childEl.tagName.toLowerCase() !== "g" ||
    parentEl.tagName.toLowerCase() !== "g"
  ) {
    return null;
  }

  const visibleSiblings = getVisibleChildElements(parentEl);
  if (visibleSiblings.length !== 1 || visibleSiblings[0] !== childEl) {
    return null;
  }

  mergeNestedGroups(parentEl, childEl, true);
  return new XMLSerializer().serializeToString(parsed.doc);
}

const SVG_NS = "http://www.w3.org/2000/svg";

const CONTAINER_CREATABLE_TAGS = new Set<CreatableSvgTag>([
  "g",
  "path",
  "rect",
  "text",
  "ellipse",
  "clipPath",
  "line",
  "circle",
  "linearGradient",
  "filter",
  "polygon",
  "polyline",
]);

const CLIP_PATH_CREATABLE_TAGS = new Set<CreatableSvgTag>([
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polygon",
  "polyline",
]);

function nextUniqueId(doc: Document, prefix: string): string {
  let index = 1;
  while (doc.getElementById(`${prefix}-${index}`)) {
    index++;
  }
  return `${prefix}-${index}`;
}

function getCanvasCenterAndSize(svg: SVGSVGElement): {
  cx: number;
  cy: number;
  size: number;
} {
  const vbAttr = svg.getAttribute("viewBox");
  if (vbAttr) {
    const parts = vbAttr
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      const [minX, minY, vbW, vbH] = parts;
      return {
        cx: Math.round(minX + vbW / 2),
        cy: Math.round(minY + vbH / 2),
        size: Math.max(16, Math.round(Math.min(vbW, vbH) * 0.28)),
      };
    }
  }
  const w = Number.parseFloat(svg.getAttribute("width") ?? "");
  const h = Number.parseFloat(svg.getAttribute("height") ?? "");
  const validW = Number.isFinite(w) && w > 0 ? w : 200;
  const validH = Number.isFinite(h) && h > 0 ? h : 200;
  return {
    cx: Math.round(validW / 2),
    cy: Math.round(validH / 2),
    size: Math.max(16, Math.round(Math.min(validW, validH) * 0.28)),
  };
}

export function createSvgChildElement(
  svgContent: string,
  path: number[],
  tag: CreatableSvgTag,
): { content: string; childPath: number[] } | null {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const parentEl = findElementByPath(parsed.svg, path);
  if (!parentEl) return null;

  const parentTag = parentEl.tagName.toLowerCase();
  const isAllowed =
    ((parentTag === "svg" || parentTag === "g") && CONTAINER_CREATABLE_TAGS.has(tag)) ||
    (parentTag === "clippath" && CLIP_PATH_CREATABLE_TAGS.has(tag)) ||
    (parentTag === "text" && tag === "tspan");

  if (!isAllowed) return null;

  const { doc, svg } = parsed;
  const child = doc.createElementNS(SVG_NS, tag);
  const { cx, cy, size } = getCanvasCenterAndSize(svg);
  const half = Math.round(size / 2);

  switch (tag) {
    case "g":
      child.setAttribute("id", nextUniqueId(doc, "g"));
      break;
    case "path":
      child.setAttribute("d", `M ${cx - half} ${cy} L ${cx + half} ${cy}`);
      child.setAttribute("fill", "none");
      child.setAttribute("stroke", "#3b82f6");
      child.setAttribute("stroke-width", "2");
      break;
    case "rect":
      child.setAttribute("x", String(cx - half));
      child.setAttribute("y", String(cy - half));
      child.setAttribute("width", String(size));
      child.setAttribute("height", String(size));
      child.setAttribute("fill", "#3b82f6");
      break;
    case "circle":
      child.setAttribute("cx", String(cx));
      child.setAttribute("cy", String(cy));
      child.setAttribute("r", String(half));
      child.setAttribute("fill", "#3b82f6");
      break;
    case "ellipse":
      child.setAttribute("cx", String(cx));
      child.setAttribute("cy", String(cy));
      child.setAttribute("rx", String(half));
      child.setAttribute("ry", String(Math.max(8, Math.round(half * 0.65))));
      child.setAttribute("fill", "#3b82f6");
      break;
    case "line":
      child.setAttribute("x1", String(cx - half));
      child.setAttribute("y1", String(cy - half));
      child.setAttribute("x2", String(cx + half));
      child.setAttribute("y2", String(cy + half));
      child.setAttribute("stroke", "#3b82f6");
      child.setAttribute("stroke-width", "2");
      break;
    case "polygon":
      child.setAttribute(
        "points",
        `${cx},${cy - half} ${cx + half},${cy + half} ${cx - half},${cy + half}`,
      );
      child.setAttribute("fill", "#3b82f6");
      break;
    case "polyline":
      child.setAttribute(
        "points",
        `${cx - half},${cy + half} ${cx},${cy - half} ${cx + half},${cy + half}`,
      );
      child.setAttribute("fill", "none");
      child.setAttribute("stroke", "#3b82f6");
      child.setAttribute("stroke-width", "2");
      break;
    case "text":
      child.setAttribute("x", String(cx - half));
      child.setAttribute("y", String(cy));
      child.setAttribute("font-size", String(Math.max(12, Math.round(size * 0.3))));
      child.setAttribute("fill", "#3b82f6");
      child.textContent = "Text";
      break;
    case "tspan":
      child.setAttribute("dx", "4");
      child.setAttribute("dy", "0");
      child.textContent = "tspan";
      break;
    case "clipPath":
      child.setAttribute("id", nextUniqueId(doc, "clip"));
      child.setAttribute("clipPathUnits", "userSpaceOnUse");
      break;
    case "linearGradient": {
      child.setAttribute("id", nextUniqueId(doc, "grad"));
      child.setAttribute("x1", "0%");
      child.setAttribute("y1", "0%");
      child.setAttribute("x2", "100%");
      child.setAttribute("y2", "0%");
      const stop1 = doc.createElementNS(SVG_NS, "stop");
      stop1.setAttribute("offset", "0%");
      stop1.setAttribute("stop-color", "#3b82f6");
      const stop2 = doc.createElementNS(SVG_NS, "stop");
      stop2.setAttribute("offset", "100%");
      stop2.setAttribute("stop-color", "#8b5cf6");
      child.appendChild(stop1);
      child.appendChild(stop2);
      break;
    }
    case "filter":
      child.setAttribute("id", nextUniqueId(doc, "filter"));
      child.setAttribute("x", "-10%");
      child.setAttribute("y", "-10%");
      child.setAttribute("width", "120%");
      child.setAttribute("height", "120%");
      break;
  }

  const childIndex = parentEl.children.length;
  parentEl.appendChild(child);

  return {
    content: new XMLSerializer().serializeToString(doc),
    childPath: [...path, childIndex],
  };
}

export function createSvgChildGroup(
  svgContent: string,
  path: number[],
): { content: string; childPath: number[] } | null {
  return createSvgChildElement(svgContent, path, "g");
}

export function createSvgBackgroundRect(
  svgContent: string,
): { content: string; childPath: number[] } | null {
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const { doc, svg } = parsed;

  let bgId = "background";
  while (doc.getElementById(bgId)) {
    bgId = `background-${Math.random().toString(36).slice(2, 6)}`;
  }

  const rect = doc.createElementNS(SVG_NS, "rect");
  rect.setAttribute("id", bgId);

  const vbAttr = svg.getAttribute("viewBox");
  const vbParts = vbAttr
    ? vbAttr
        .trim()
        .split(/[\s,]+/)
        .map(Number)
    : [];
  if (vbParts.length === 4 && vbParts.every(Number.isFinite) && vbParts[2] > 0 && vbParts[3] > 0) {
    rect.setAttribute("x", String(vbParts[0]));
    rect.setAttribute("y", String(vbParts[1]));
    rect.setAttribute("width", String(vbParts[2]));
    rect.setAttribute("height", String(vbParts[3]));
  } else {
    rect.setAttribute("x", "0");
    rect.setAttribute("y", "0");
    rect.setAttribute("width", "100%");
    rect.setAttribute("height", "100%");
  }
  rect.setAttribute("fill", "#ffffff");

  let insertIndex = svg.children.length;
  let refChild: Element | null = null;
  for (let i = 0; i < svg.children.length; i++) {
    const child = svg.children[i];
    if (!SKIP_TAGS.has(child.tagName.toLowerCase())) {
      insertIndex = i;
      refChild = child;
      break;
    }
  }

  svg.insertBefore(rect, refChild);
  return {
    content: new XMLSerializer().serializeToString(doc),
    childPath: [insertIndex],
  };
}

export function isSvgIdDuplicate(svgContent: string, path: number[], nextId: string): boolean {
  const trimmed = nextId.trim();
  if (!trimmed) return false;
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return false;
  const target = findElementByPath(parsed.svg, path);
  const allWithId = parsed.doc.querySelectorAll("[id]");
  for (let i = 0; i < allWithId.length; i++) {
    const item = allWithId[i];
    if (item !== target && item.getAttribute("id") === trimmed) {
      return true;
    }
  }
  return false;
}

export function splitSvgPathNode(svgContent: string, path: number[], count: 2 | 3): string | null {
  if (path.length === 0) return null;
  const parsed = parseDocument(svgContent);
  if ("error" in parsed) return null;
  const el = findElementByPath(parsed.svg, path);
  if (!el || !el.parentElement || el.tagName.toLowerCase() !== "path") return null;

  const d = el.getAttribute("d");
  if (!d) return null;

  const parts = splitPathData(d, count);
  if (!parts || parts.length < 2) return null;

  const origId = el.getAttribute("id");
  const parent = el.parentElement;

  parts.forEach((partD, idx) => {
    const clone = el.cloneNode(false) as Element;
    clone.setAttribute("d", partD);
    if (origId) {
      clone.setAttribute("id", `${origId}-${idx + 1}`);
    }
    parent.insertBefore(clone, el);
  });

  parent.removeChild(el);
  return new XMLSerializer().serializeToString(parsed.doc);
}

export function optimizeSvgContent(svgContent: string): {
  data: string;
  originalBytes: number;
  optimizedBytes: number;
} {
  const originalBytes = new Blob([svgContent]).size;
  const result = optimize(svgContent, {
    multipass: true,
  });
  const optimizedBytes = new Blob([result.data]).size;
  return { data: result.data, originalBytes, optimizedBytes };
}

export function isSupportedSvgFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".svg") || lower.endsWith(".svgz");
}

export async function readBrowserSvgFile(file: File): Promise<string> {
  const buf = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const isGzip =
    (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) ||
    file.name.toLowerCase().endsWith(".svgz");

  if (isGzip) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream is not supported in this browser.");
    }
    const decompressed = file.stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(decompressed).text();
  }

  return await file.text();
}

const CONTAINER_TAGS = new Set([
  "svg",
  "g",
  "a",
  "switch",
  "symbol",
  "clippath",
  "lineargradient",
  "radialgradient",
  "filter",
]);

export function collectPlayableNodePaths(root: SvgNodeInfo | null): number[][] {
  if (!root || !root.visible) return [];
  const paths: number[][] = [];

  function walk(node: SvgNodeInfo) {
    if (!node.visible) return;
    if (node.children.length === 0) {
      if (!CONTAINER_TAGS.has(node.tag)) {
        paths.push(node.path);
      }
      return;
    }
    for (const child of node.children) {
      walk(child);
    }
  }

  walk(root);
  return paths;
}
