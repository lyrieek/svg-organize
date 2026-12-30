import { describe, expect, it } from "vitest";

import { findNodeInTree, parseSvgTree } from "./svgDom";
import {
  bakeSimpleTransforms,
  batchDeleteSvgNodes,
  batchRecolorSvgNodes,
  batchSetSvgNodesVisibility,
  buildSvgSprite,
  convertSvgToDataUri,
  convertSvgToJsx,
  convertSvgToVue,
  deduplicateSvgIds,
  duplicateSvgNode,
  extractDefsItems,
  extractSvgColors,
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
} from "./svgOrganize";

const BASE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <rect id="r1" x="0" y="0" width="20" height="20" fill="#f00" />
  <circle id="c1" cx="50" cy="50" r="10" fill="#ff0000" stroke="#00f" />
  <path id="p1" d="M 0 0 L 10 10" style="stroke: #0000ff; fill: none" />
</svg>`;

describe("layer ordering, grouping & batch operations", () => {
  it("moves nodes down, to edge, and relative to siblings/groups", () => {
    const down = moveSvgNodeDown(BASE_SVG, [0]);
    expect(down).not.toBeNull();
    expect(down!.newPath).toEqual([1]);
    expect(parseSvgTree(down!.content).root?.children.map((c) => c.domId)).toEqual([
      "c1",
      "r1",
      "p1",
    ]);

    const front = moveSvgNodeToEdge(BASE_SVG, [0], "front");
    expect(parseSvgTree(front!.content).root?.children.map((c) => c.domId)).toEqual([
      "c1",
      "p1",
      "r1",
    ]);

    const back = moveSvgNodeToEdge(BASE_SVG, [2], "back");
    expect(parseSvgTree(back!.content).root?.children.map((c) => c.domId)).toEqual([
      "p1",
      "r1",
      "c1",
    ]);

    const rel = moveSvgNodeRelative(BASE_SVG, [2], [0], "before");
    expect(parseSvgTree(rel!.content).root?.children.map((c) => c.domId)).toEqual([
      "p1",
      "r1",
      "c1",
    ]);
    // Cannot drop node inside itself or non-container
    expect(moveSvgNodeRelative(BASE_SVG, [0], [0], "before")).toBeNull();
    expect(moveSvgNodeRelative(BASE_SVG, [0], [1], "inside")).toBeNull();
  });

  it("groups and ungroups nodes while propagating group transform and opacity", () => {
    const grouped = groupSvgNodes(BASE_SVG, [[0], [1]]);
    expect(grouped).not.toBeNull();
    expect(grouped!.groupPath).toEqual([0]);
    const tree = parseSvgTree(grouped!.content).root!;
    expect(tree.children[0].tag).toBe("g");
    expect(tree.children[0].children.map((c) => c.domId)).toEqual(["r1", "c1"]);

    const withAttrs = `<svg xmlns="http://www.w3.org/2000/svg">
      <g transform="translate(5,5)" opacity="0.5">
        <rect id="a" opacity="0.5" transform="scale(2)" width="10" height="10" />
      </g>
    </svg>`;
    const ungrouped = ungroupSvgNode(withAttrs, [0]);
    expect(ungrouped).not.toBeNull();
    const rect = findNodeInTree(parseSvgTree(ungrouped!.content).root, [0]);
    expect(rect?.attributes.transform).toBe("translate(5,5) scale(2)");
    expect(rect?.attributes.opacity).toBe("0.25");
  });

  it("supports batch delete, visibility toggle, and recolor", () => {
    const deleted = batchDeleteSvgNodes(BASE_SVG, [[0], [2]]);
    expect(parseSvgTree(deleted!).root?.children.map((c) => c.domId)).toEqual(["c1"]);

    const hidden = batchSetSvgNodesVisibility(BASE_SVG, [[0], [1]], false);
    const hiddenTree = parseSvgTree(hidden!).root!;
    expect(hiddenTree.children[0].visible).toBe(false);
    expect(hiddenTree.children[1].visible).toBe(false);

    const shown = batchSetSvgNodesVisibility(hidden!, [[0], [1]], true);
    const shownTree = parseSvgTree(shown!).root!;
    expect(shownTree.children[0].visible).toBe(true);
    expect(shownTree.children[1].visible).toBe(true);

    const recolored = batchRecolorSvgNodes(BASE_SVG, [[0], [1]], "fill", "#00ff00");
    const recoloredTree = parseSvgTree(recolored!).root!;
    expect(recoloredTree.children[0].attributes.fill).toBe("#00ff00");
    expect(recoloredTree.children[1].attributes.fill).toBe("#00ff00");
  });
});

describe("color palette extraction & replacement", () => {
  it("normalizes 3-digit hex and merges attribute + inline style counts", () => {
    const colors = extractSvgColors(BASE_SVG);
    expect(colors.length).toBe(2);
    const red = colors.find((c) => c.key === "#ff0000");
    const blue = colors.find((c) => c.key === "#0000ff");
    expect(red?.count).toBe(2);
    expect(red?.usesFill).toBe(true);
    expect(blue?.count).toBe(2);
    expect(blue?.usesStroke).toBe(true);
  });

  it("replaces colors across attributes and inline style declarations", () => {
    const res = replaceSvgColor(BASE_SVG, "#00f", "#00aa00");
    expect(res).not.toBeNull();
    expect(res!.replacements).toBe(2);
    const tree = parseSvgTree(res!.content).root!;
    expect(tree.children[1].attributes.stroke).toBe("#00aa00");
    expect(tree.children[2].attributes.style).toContain("stroke: #00aa00");

    expect(replaceSvgColor(BASE_SVG, "#abcdef", "#111111")).toBeNull();
  });
});

describe("cleanup & normalization toolbox", () => {
  it("fits viewBox with optional padding and square mode", () => {
    const fitted = fitSvgViewBox(
      BASE_SVG,
      { x: 10, y: 20, width: 40, height: 20 },
      { padding: 5, square: true },
    );
    expect(fitted).not.toBeNull();
    const parsed = parseSvgTree(fitted!);
    expect(parsed.viewBox).toBe("5 5 50 50");
    expect(parsed.width).toBe("50");
    expect(parsed.height).toBe("50");
  });

  it("removes empty groups recursively and removes hidden elements", () => {
    const messy = `<svg xmlns="http://www.w3.org/2000/svg">
      <g><g /></g>
      <rect display="none" width="5" height="5" />
      <circle opacity="0" r="5" />
      <rect id="keep" width="5" height="5" />
    </svg>`;
    const noEmpty = removeEmptyGroups(messy);
    expect(noEmpty?.removed).toBe(2);

    const noHidden = removeHiddenElements(noEmpty!.content);
    expect(noHidden?.removed).toBe(2);
    expect(parseSvgTree(noHidden!.content).root?.children.map((c) => c.domId)).toEqual(["keep"]);
  });

  it("flattens single-child nested groups and deduplicates IDs", () => {
    const nested = `<svg xmlns="http://www.w3.org/2000/svg">
      <g id="dup" transform="translate(1,2)"><g id="dup" transform="scale(2)"><rect id="dup" width="5" height="5" /></g></g>
    </svg>`;
    const flat = flattenSingleChildGroups(nested);
    expect(flat?.flattened).toBe(1);
    const group = parseSvgTree(flat!.content).root!.children[0];
    expect(group.attributes.transform).toBe("translate(1,2) scale(2)");

    const deduped = deduplicateSvgIds(flat!.content);
    expect(deduped?.fixed).toBe(1);
    expect(parseSvgTree(deduped!.content).root!.children[0].children[0].domId).toBe("dup-2");
  });

  it("bakes pure translate transforms into rect, circle, line, polygon and path", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <rect x="10" y="20" width="5" height="5" transform="translate(5, -5)" />
      <circle cx="10" cy="10" r="4" transform="translate(2, 3)" />
      <line x1="0" y1="0" x2="10" y2="10" transform="translate(1, 2)" />
      <polygon points="0,0 10,0 10,10" transform="translate(5, 5)" />
      <path d="M 1 2 L 3 4 H 5 V 6 Z" transform="translate(10, 20)" />
      <rect x="0" y="0" width="5" height="5" transform="rotate(45)" />
    </svg>`;
    const baked = bakeSimpleTransforms(svg);
    expect(baked?.baked).toBe(5);
    const children = parseSvgTree(baked!.content).root!.children;
    expect(children[0].attributes.x).toBe("15");
    expect(children[0].attributes.y).toBe("15");
    expect(children[0].attributes.transform).toBeUndefined();
    expect(children[1].attributes.cx).toBe("12");
    expect(children[1].attributes.cy).toBe("13");
    expect(children[2].attributes.x2).toBe("11");
    expect(children[3].attributes.points).toBe("5,5 15,5 15,15");
    expect(children[4].attributes.d).toBe("M 11 22 L 13 24 H 15 V 26 Z");
    // Non-translate transform is untouched
    expect(children[5].attributes.transform).toBe("rotate(45)");
  });
});

describe("converters, sprite builder, node editing & defs helpers", () => {
  it("converts SVG to JSX, Vue, Data URI, and builds sprite", () => {
    const jsx = convertSvgToJsx(
      `<svg xmlns="http://www.w3.org/2000/svg" class="ic" stroke-width="2" style="fill: red; stroke-linecap: round"><path d="M0 0" /></svg>`,
      "BoltIcon",
    );
    expect(jsx).toContain("export function BoltIcon");
    expect(jsx).toContain("<svg {...props}");
    expect(jsx).toContain('className="ic"');
    expect(jsx).toContain('strokeWidth="2"');
    expect(jsx).toContain('style={{ fill: "red", strokeLinecap: "round" }}');

    const vue = convertSvgToVue(`<svg><rect /></svg>`);
    expect(vue).toBe("<template>\n  <svg><rect /></svg>\n</template>\n");

    const uri = convertSvgToDataUri(`<svg xmlns="http://www.w3.org/2000/svg"><rect /></svg>`);
    expect(uri.startsWith('url("data:image/svg+xml,')).toBe(true);

    const sprite = buildSvgSprite([
      { name: "star.svg", content: `<svg viewBox="0 0 24 24"><path d="M0 0" /></svg>` },
      { name: "star.svgz", content: `<svg width="16" height="16"><circle r="4" /></svg>` },
    ]);
    expect(sprite).toContain('<symbol id="star" viewBox="0 0 24 24">');
    expect(sprite).toContain('<symbol id="star-2" viewBox="0 0 16 16">');
  });

  it("duplicates, nudges, flips nodes and prettifies XML", () => {
    const dup = duplicateSvgNode(BASE_SVG, [0]);
    expect(dup?.newPath).toEqual([1]);
    const dupNode = findNodeInTree(parseSvgTree(dup!.content).root, [1]);
    expect(dupNode?.domId).toBe("r1-copy-2");
    expect(dupNode?.attributes.transform).toBe("translate(10, 10)");

    const nudged1 = nudgeSvgNode(BASE_SVG, [0], 5, -3);
    expect(findNodeInTree(parseSvgTree(nudged1!).root, [0])?.attributes.transform).toBe(
      "translate(5, -3)",
    );
    const nudgedBack = nudgeSvgNode(nudged1!, [0], -5, 3);
    expect(
      findNodeInTree(parseSvgTree(nudgedBack!).root, [0])?.attributes.transform,
    ).toBeUndefined();

    const flipped = flipSvgNode(BASE_SVG, [0], "h", { cx: 10, cy: 10 });
    expect(findNodeInTree(parseSvgTree(flipped!).root, [0])?.attributes.transform).toBe(
      "translate(10, 10) scale(-1, 1) translate(-10, -10)",
    );

    const pretty = prettifySvgXml(`<svg xmlns="http://www.w3.org/2000/svg"><g><rect /></g></svg>`);
    expect(pretty).toContain("  <g>\n    <rect");
  });

  it("extracts <defs> gradients and updates gradient stops", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="grad1">
          <stop offset="0%" stop-color="#111111" />
          <stop offset="100%" stop-color="#eeeeee" stop-opacity="0.5" />
        </linearGradient>
      </defs>
    </svg>`;
    const defs = extractDefsItems(svg);
    expect(defs.length).toBe(1);
    expect(defs[0].id).toBe("grad1");
    expect(defs[0].stops?.length).toBe(2);
    expect(defs[0].stops?.[1].opacity).toBe("0.5");

    const updated = updateGradientStop(svg, defs[0].path, 0, "stop-color", "#ff0000");
    expect(updated).not.toBeNull();
    expect(extractDefsItems(updated!)[0].stops?.[0].color).toBe("#ff0000");
  });
});
