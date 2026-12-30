import { describe, expect, it } from "vitest";

import {
  collectPlayableNodePaths,
  createSvgBackgroundRect,
  createSvgChildElement,
  createSvgChildGroup,
  deleteSvgNode,
  findNodeInTree,
  isSupportedSvgFileName,
  isSvgIdDuplicate,
  mergeSvgGroupWithChild,
  mergeSvgGroupWithParent,
  moveSvgNodeUp,
  parseSvgTree,
  replaceSvgPathNodeWithParts,
  toggleSvgNodeVisibility,
  updateSvgNodeAttribute,
  updateSvgNodeTextContent,
} from "./svgDom";

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
  <defs><linearGradient id="g1"><stop offset="0%" stop-color="#000" /></linearGradient></defs>
  <rect id="bg" x="0" y="0" width="200" height="100" fill="#fff" />
  <g id="layer1">
    <circle id="c1" cx="50" cy="50" r="20" fill="#f00" />
    <text id="t1" x="10" y="20">Hello<tspan id="ts1">World</tspan></text>
  </g>
</svg>`;

describe("parseSvgTree & findNodeInTree", () => {
  it("parses valid SVG and skips non-drawable metadata/defs tags while preserving DOM indices", () => {
    const parsed = parseSvgTree(SAMPLE_SVG);
    expect(parsed.valid).toBe(true);
    expect(parsed.width).toBe("200");
    expect(parsed.height).toBe("100");
    expect(parsed.viewBox).toBe("0 0 200 100");
    expect(parsed.root?.tag).toBe("svg");
    // <defs> is index 0 and skipped, so visible children have paths [1] and [2]
    expect(parsed.root?.children.map((c) => c.path)).toEqual([[1], [2]]);
    expect(parsed.root?.children[0].domId).toBe("bg");

    const textNode = findNodeInTree(parsed.root, [2, 1]);
    expect(textNode?.tag).toBe("text");
    expect(textNode?.textContent).toBe("Hello");
    expect(findNodeInTree(parsed.root, [2, 1, 0])?.textContent).toBe("World");
    expect(findNodeInTree(parsed.root, [99])).toBeNull();
    expect(findNodeInTree(null, [0])).toBeNull();
  });

  it("rejects malformed XML and non-svg root elements", () => {
    const malformed = parseSvgTree("<svg><rect></svg>");
    expect(malformed.valid).toBe(false);
    expect(malformed.root).toBeNull();

    const nonSvg = parseSvgTree("<div><span>hi</span></div>");
    expect(nonSvg.valid).toBe(false);
    expect(nonSvg.error).toContain("<svg>");
  });
});

describe("attribute, text, visibility & deletion helpers", () => {
  it("updates and removes attributes", () => {
    const updated = updateSvgNodeAttribute(SAMPLE_SVG, [1], "fill", "#123456");
    expect(updated).not.toBeNull();
    expect(findNodeInTree(parseSvgTree(updated!).root, [1])?.attributes.fill).toBe("#123456");

    const removed = updateSvgNodeAttribute(updated!, [1], "fill", "");
    expect(findNodeInTree(parseSvgTree(removed!).root, [1])?.attributes.fill).toBeUndefined();
    expect(updateSvgNodeAttribute(SAMPLE_SVG, [99], "fill", "#000")).toBeNull();
  });

  it("updates direct text content without clobbering child <tspan>", () => {
    const updated = updateSvgNodeTextContent(SAMPLE_SVG, [2, 1], "Hi ");
    expect(updated).not.toBeNull();
    const parsed = parseSvgTree(updated!);
    const textNode = findNodeInTree(parsed.root, [2, 1]);
    expect(textNode?.textContent).toBe("Hi ");
    expect(textNode?.children[0].tag).toBe("tspan");
    expect(textNode?.children[0].textContent).toBe("World");
  });

  it("toggles visibility between visible and display=none", () => {
    const hidden = toggleSvgNodeVisibility(SAMPLE_SVG, [1]);
    expect(hidden).not.toBeNull();
    expect(findNodeInTree(parseSvgTree(hidden!).root, [1])?.visible).toBe(false);

    const shown = toggleSvgNodeVisibility(hidden!, [1]);
    expect(findNodeInTree(parseSvgTree(shown!).root, [1])?.visible).toBe(true);
  });

  it("deletes non-root nodes and refuses to delete root", () => {
    expect(deleteSvgNode(SAMPLE_SVG, [])).toBeNull();
    const deleted = deleteSvgNode(SAMPLE_SVG, [2, 0]);
    expect(deleted).not.toBeNull();
    const layer = findNodeInTree(parseSvgTree(deleted!).root, [2]);
    expect(layer?.children.length).toBe(1);
    expect(layer?.children[0].domId).toBe("t1");
  });
});

describe("moveSvgNodeUp & group merging", () => {
  it("moves a node up past its previous visible sibling and skips <defs>", () => {
    // [1] is the first visible element (index 0 is <defs>), so moving it up returns null
    expect(moveSvgNodeUp(SAMPLE_SVG, [1])).toBeNull();

    const moved = moveSvgNodeUp(SAMPLE_SVG, [2]);
    expect(moved).not.toBeNull();
    expect(moved!.newPath).toEqual([1]);
    const parsed = parseSvgTree(moved!.content);
    expect(parsed.root?.children.map((c) => c.domId)).toEqual(["layer1", "bg"]);
  });

  it("merges nested groups with child or parent, combining transform, opacity, class and style", () => {
    const nested = `<svg xmlns="http://www.w3.org/2000/svg">
      <g id="outer" transform="translate(10,0)" opacity="0.5" class="a b" style="fill: red">
        <g id="inner" transform="scale(2)" opacity="0.5" class="b c" style="stroke: blue">
          <rect width="10" height="10" />
        </g>
      </g>
    </svg>`;

    const withChild = mergeSvgGroupWithChild(nested, [0]);
    expect(withChild).not.toBeNull();
    const nodeA = findNodeInTree(parseSvgTree(withChild!).root, [0]);
    expect(nodeA?.domId).toBe("outer");
    expect(nodeA?.attributes.transform).toBe("translate(10,0) scale(2)");
    expect(nodeA?.attributes.opacity).toBe("0.25");
    expect(nodeA?.attributes.class).toBe("a b c");
    expect(nodeA?.attributes.style).toBe("fill: red; stroke: blue");
    expect(nodeA?.children[0].tag).toBe("rect");

    const withParent = mergeSvgGroupWithParent(nested, [0, 0]);
    expect(withParent).not.toBeNull();
    const nodeB = findNodeInTree(parseSvgTree(withParent!).root, [0]);
    expect(nodeB?.domId).toBe("inner");
    expect(nodeB?.children[0].tag).toBe("rect");

    // Cannot merge when parent has multiple visible children
    expect(mergeSvgGroupWithChild(SAMPLE_SVG, [2])).toBeNull();
  });
});

describe("element creation, background rect, duplicate IDs & path splitting", () => {
  it("creates child elements and enforces allowed parent-child tag rules", () => {
    const rectRes = createSvgChildElement(SAMPLE_SVG, [2], "rect");
    expect(rectRes).not.toBeNull();
    expect(rectRes!.childPath).toEqual([2, 2]);
    const rectNode = findNodeInTree(parseSvgTree(rectRes!.content).root, rectRes!.childPath);
    expect(rectNode?.tag).toBe("rect");

    const groupRes = createSvgChildGroup(SAMPLE_SVG, []);
    expect(groupRes).not.toBeNull();
    expect(findNodeInTree(parseSvgTree(groupRes!.content).root, groupRes!.childPath)?.domId).toBe(
      "g-1",
    );

    // <tspan> allowed under <text>, disallowed under <g>
    expect(createSvgChildElement(SAMPLE_SVG, [2, 1], "tspan")).not.toBeNull();
    expect(createSvgChildElement(SAMPLE_SVG, [2], "tspan")).toBeNull();
    // <rect> disallowed under <rect>
    expect(createSvgChildElement(SAMPLE_SVG, [1], "rect")).toBeNull();
  });

  it("inserts background rect matching viewBox before first visible element", () => {
    const res = createSvgBackgroundRect(SAMPLE_SVG);
    expect(res).not.toBeNull();
    expect(res!.childPath).toEqual([1]); // right after <defs>
    const bg = findNodeInTree(parseSvgTree(res!.content).root, [1]);
    expect(bg?.domId).toBe("background");
    expect(bg?.attributes.width).toBe("200");
    expect(bg?.attributes.height).toBe("100");
  });

  it("detects duplicate IDs across other elements but ignores self", () => {
    expect(isSvgIdDuplicate(SAMPLE_SVG, [1], "c1")).toBe(true);
    expect(isSvgIdDuplicate(SAMPLE_SVG, [1], "bg")).toBe(false);
    expect(isSvgIdDuplicate(SAMPLE_SVG, [1], "unique-id")).toBe(false);
    expect(isSvgIdDuplicate(SAMPLE_SVG, [1], "   ")).toBe(false);
  });

  it("replaces a <path> with multiple split part paths", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><path id="p" d="M0 0 L10 0 L20 0" stroke="#000" /></svg>`;
    const replaced = replaceSvgPathNodeWithParts(svg, [0], ["M0 0 L10 0", "M10 0 L20 0"]);
    expect(replaced).not.toBeNull();
    const children = parseSvgTree(replaced!).root?.children ?? [];
    expect(children.length).toBe(2);
    expect(children.map((c) => c.domId)).toEqual(["p-1", "p-2"]);
    expect(children.map((c) => c.attributes.d)).toEqual(["M0 0 L10 0", "M10 0 L20 0"]);

    expect(replaceSvgPathNodeWithParts(svg, [0], ["only-one"])).toBeNull();
  });

  it("checks supported SVG file names and collects playable leaf paths", () => {
    expect(isSupportedSvgFileName("icon.svg")).toBe(true);
    expect(isSupportedSvgFileName("ICON.SVGZ")).toBe(true);
    expect(isSupportedSvgFileName("photo.png")).toBe(false);

    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <rect width="10" height="10" />
      <g display="none"><circle r="5" /></g>
      <g><path d="M0 0 L5 5" /></g>
      <g />
    </svg>`;
    const paths = collectPlayableNodePaths(parseSvgTree(svg).root);
    expect(paths).toEqual([[0], [2, 0]]);
  });
});
