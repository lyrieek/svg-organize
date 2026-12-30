import { describe, expect, it } from "vitest";

import { parseSvgTree } from "./svgDom";
import {
  applyOrderToSvgDom,
  buildTimelineSteps,
  collectNoDraftKeys,
  collectPlayableGroups,
  computeNodeComplexityWeights,
  exportAnimatedSvg,
  getDefaultTimelineStepMs,
  getTimelineStepDurationMs,
  pathKey,
  reorderPlayableGroups,
  to16LevelGray,
} from "./timeline";

const TIMELINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  <rect id="bg" data-timeline="static" x="0" y="0" width="200" height="200" fill="#fff" />
  <rect id="r1" x="10" y="80" width="100" height="50" fill="#ff0000" />
  <g id="g1" data-timeline="no-draft">
    <line id="l1" x1="5" y1="5" x2="25" y2="5" fill="none" stroke="#0000ff" />
    <circle id="c1" cx="150" cy="20" r="10" fill="#00ff00" />
  </g>
</svg>`;

describe("timeline grouping, ordering & step generation", () => {
  it("computes adaptive default step duration", () => {
    expect(getDefaultTimelineStepMs(5)).toBe(300);
    expect(getDefaultTimelineStepMs(20)).toBe(200);
    expect(getDefaultTimelineStepMs(100)).toBe(100);
    expect(getDefaultTimelineStepMs(500)).toBe(50);
  });

  it("collects playable groups skipping static nodes and collects no-draft keys", () => {
    const root = parseSvgTree(TIMELINE_SVG).root;
    const groups = collectPlayableGroups(root);
    // [1] is top-level default group, [2,0] and [2,1] are inside <g id="g1">
    expect(groups).toEqual([
      [[1]],
      [
        [2, 0],
        [2, 1],
      ],
    ]);

    const noDraft = collectNoDraftKeys(root);
    expect(noDraft.has("1")).toBe(false);
    expect(noDraft.has("2.0")).toBe(true);
    expect(noDraft.has("2.1")).toBe(true);
  });

  it("reorders playable groups by area, position, strokes-first and color", () => {
    const root = parseSvgTree(TIMELINE_SVG).root;
    const groups = collectPlayableGroups(root);

    const byArea = reorderPlayableGroups(groups, root, "area-desc");
    expect(byArea[0][0]).toEqual([1]); // 100x50 is largest

    const topDown = reorderPlayableGroups(groups, root, "top-down");
    expect(topDown[0].map(pathKey)).toEqual(["2.0", "2.1", "1"]);

    const strokesFirst = reorderPlayableGroups(groups, root, "strokes-first");
    expect(strokesFirst[0][0]).toEqual([2, 0]); // line has stroke & fill="none"

    const byColor = reorderPlayableGroups(groups, root, "by-color");
    expect(byColor[0].map(pathKey)).toEqual(["2.1", "1", "2.0"]); // #00ff00 < #ff0000 < none
  });

  it("builds sync, group and post timeline steps with draft and multi-round coloring", () => {
    const groups = [
      [[1]],
      [
        [2, 0],
        [2, 1],
      ],
    ];
    const chromatic = new Set(["1", "2.1"]);
    const rounds = new Map([["1", 2]]);
    const drafts = new Set(["1"]);

    const syncSteps = buildTimelineSteps(groups, "sync", chromatic, rounds, drafts);
    expect(syncSteps.map((s) => `${pathKey(s.path)}:${s.phase}`)).toEqual([
      "1:draw_draft",
      "1:draw_draft",
      "1:erase_draft",
      "1:draw",
      "2.0:draw",
      "2.1:draw",
    ]);

    const groupSteps = buildTimelineSteps(groups, "group", chromatic, rounds);
    expect(groupSteps.map((s) => `${pathKey(s.path)}:${s.phase}:${s.colorRound ?? ""}`)).toEqual([
      "1:draw:",
      "1:color:1",
      "1:color:2",
      "2.0:draw:",
      "2.1:draw:",
      "2.1:color:1",
    ]);

    const postSteps = buildTimelineSteps(groups, "post", chromatic);
    expect(postSteps.map((s) => `${pathKey(s.path)}:${s.phase}`)).toEqual([
      "1:draw",
      "2.0:draw",
      "2.1:draw",
      "1:color",
      "2.1:color",
    ]);
  });
});

describe("complexity weights, grayscale & animated SVG export", () => {
  it("computes complexity weights in [0.5, 2.0] and scales step duration", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <line x1="0" y1="0" x2="2" y2="0" />
      <rect width="20" height="20" />
      <path d="M0 0 L10 10 L20 20 L30 30 L40 40 L50 50 L60 60 L70 70 L80 80 L90 90 Z" />
    </svg>`;
    const weights = computeNodeComplexityWeights(parseSvgTree(svg).root);
    expect(weights.size).toBe(3);
    for (const w of weights.values()) {
      expect(w).toBeGreaterThanOrEqual(0.5);
      expect(w).toBeLessThanOrEqual(2.0);
    }
    expect(weights.get("2")!).toBeGreaterThan(weights.get("0")!);

    const drawDur = getTimelineStepDurationMs({ path: [2], phase: "draw" }, 100, true, weights);
    const draftDur = getTimelineStepDurationMs(
      { path: [0], phase: "draw_draft", draftIndex: 1 },
      100,
      true,
      weights,
    );
    expect(drawDur).toBeGreaterThan(draftDur);
    expect(draftDur).toBeGreaterThanOrEqual(30);
  });

  it("converts colors to 16-level grayscale and identifies chromatic/gradient values", () => {
    expect(to16LevelGray("none")).toEqual({ gray: "none", isChromaticOrGradient: false });
    expect(to16LevelGray("url(#g1)")).toEqual({ gray: "#888888", isChromaticOrGradient: true });
    expect(to16LevelGray("rgb(128, 128, 128)").isChromaticOrGradient).toBe(false);
    expect(to16LevelGray("rgb(255, 0, 0)")).toEqual({
      gray: "rgb(68, 68, 68)",
      isChromaticOrGradient: true,
    });
    expect(to16LevelGray("rgba(255, 0, 0, 0)")).toEqual({
      gray: "rgba(255, 0, 0, 0)",
      isChromaticOrGradient: false,
    });
  });

  it("applies order to DOM and exports standalone animated SVG with keyframes", () => {
    const simple = `<svg xmlns="http://www.w3.org/2000/svg">
      <rect id="a" width="10" height="10" fill="#f00" />
      <line id="b" x1="0" y1="0" x2="10" y2="10" stroke="#000" />
    </svg>`;
    const reordered = applyOrderToSvgDom(simple, [[1], [0]]);
    expect(parseSvgTree(reordered!).root?.children.map((c) => c.domId)).toEqual(["b", "a"]);

    const steps = buildTimelineSteps([[[0], [1]]], "sync", new Set());
    const animated = exportAnimatedSvg(simple, steps, 200, false, new Map(), true);
    expect(animated).not.toBeNull();
    expect(animated).toContain("@keyframes svg-org-fade");
    expect(animated).toContain("@keyframes svg-org-stroke");
    expect(animated).toContain('pathLength="1000"');
    expect(animated).toContain("svg-org-s0");
    expect(animated).toContain("svg-org-s1");
  });
});
