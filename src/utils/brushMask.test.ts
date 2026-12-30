import { describe, expect, it } from "vitest";

import { appendBrushRoundToMask, buildBrushRoundPlan } from "./brushMask";

const SVG_NS = "http://www.w3.org/2000/svg";

describe("brushMask", () => {
  const bbox = { x: 10, y: 20, width: 100, height: 60 };

  it("generates deterministic plans per key and round", () => {
    const a = buildBrushRoundPlan(bbox, "0.1", 1, 3);
    const b = buildBrushRoundPlan(bbox, "0.1", 1, 3);
    const c = buildBrushRoundPlan(bbox, "0.2", 1, 3);

    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a.strokes.length).toBe(4);
    expect(a.sealRect).toBeUndefined();
  });

  it("generates cross-direction strokes on round 2 and a padded sealRect on the final round", () => {
    const round2 = buildBrushRoundPlan(bbox, "1.0", 2, 3);
    expect(round2.strokes.length).toBe(5);
    expect(round2.sealRect).toBeUndefined();

    const finalRound = buildBrushRoundPlan(bbox, "1.0", 3, 3);
    expect(finalRound.strokes.length).toBe(3);
    expect(finalRound.sealRect).toBeDefined();
    expect(finalRound.sealRect!.x).toBeLessThan(bbox.x);
    expect(finalRound.sealRect!.width).toBeGreaterThan(bbox.width);
  });

  it("appends path, circle, and seal rect elements to an SVGMaskElement", () => {
    const plan = buildBrushRoundPlan(bbox, "0.0", 1, 1);
    const mask = document.createElementNS(SVG_NS, "mask") as unknown as SVGMaskElement;
    const animations: Animation[] = [];

    appendBrushRoundToMask(mask, plan, false, 300, animations);

    expect(mask.querySelectorAll("path").length).toBe(plan.strokes.length);
    expect(mask.querySelectorAll("circle").length).toBe(plan.circles.length);
    expect(mask.querySelectorAll("rect").length).toBe(1);
    expect(animations.length).toBe(0);
  });
});
