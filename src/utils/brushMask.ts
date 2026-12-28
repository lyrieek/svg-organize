const SVG_NS = "http://www.w3.org/2000/svg";

export interface BrushStrokeCmd {
  d: string;
  width: number;
  opacity: number;
}

export interface BrushCircleCmd {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
}

export interface BrushRoundPlan {
  strokes: BrushStrokeCmd[];
  circles: BrushCircleCmd[];
  sealRect?: { x: number; y: number; width: number; height: number };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seedStr: string): () => number {
  let state = hashSeed(seedStr) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Generates deterministic, bbox-adaptive brush strokes and tip splatters for a given coloring round.
 */
export function buildBrushRoundPlan(
  bbox: { x: number; y: number; width: number; height: number },
  key: string,
  round: number,
  totalRounds: number,
): BrushRoundPlan {
  const rng = createSeededRng(`${key}#r${round}`);
  const range = (min: number, max: number) => min + rng() * (max - min);

  const cx = bbox.x + bbox.width * 0.5;
  const cy = bbox.y + bbox.height * 0.5;
  const minDim = Math.max(1, Math.min(bbox.width, bbox.height));
  const maxDim = Math.max(1, Math.max(bbox.width, bbox.height));
  const diag = Math.hypot(bbox.width, bbox.height);

  const strokes: BrushStrokeCmd[] = [];
  const circles: BrushCircleCmd[] = [];

  const appendSweep = (
    count: number,
    angleRad: number,
    widthMin: number,
    widthMax: number,
    opacityMin: number,
    opacityMax: number,
    splatterProb: number,
  ) => {
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const perpX = -sinA;
    const perpY = cosA;
    const halfSpan = diag * 0.48;
    const halfReach = diag * 0.56;
    const bendScale = minDim * 0.16;

    for (let i = 0; i < count; i++) {
      const ratio = count > 1 ? i / (count - 1) : 0.5;
      const dir = i % 2 === 0 ? 1 : -1;
      const offset = (ratio - 0.5) * 2 * halfSpan + range(-minDim * 0.04, minDim * 0.04);

      const midX = cx + perpX * offset;
      const midY = cy + perpY * offset;

      const x0 = midX - cosA * halfReach * dir + range(-minDim * 0.03, minDim * 0.03);
      const y0 = midY - sinA * halfReach * dir + range(-minDim * 0.03, minDim * 0.03);
      const x1 = midX + cosA * halfReach * dir + range(-minDim * 0.03, minDim * 0.03);
      const y1 = midY + sinA * halfReach * dir + range(-minDim * 0.03, minDim * 0.03);

      const bend = range(-bendScale, bendScale);
      const ctrlX = (x0 + x1) * 0.5 + perpX * bend;
      const ctrlY = (y0 + y1) * 0.5 + perpY * bend;
      const width = Math.max(1, r2(range(widthMin, widthMax)));
      const opacity = r2(range(opacityMin, opacityMax));

      strokes.push({
        d: `M${r2(x0)} ${r2(y0)}Q${r2(ctrlX)} ${r2(ctrlY)} ${r2(x1)} ${r2(y1)}`,
        width,
        opacity,
      });

      if (rng() < splatterProb) {
        const dropCount = rng() < 0.4 ? 2 : 1;
        for (let d = 0; d < dropCount; d++) {
          const t = range(0.2, 0.85);
          const mt = 1 - t;
          const px = mt * mt * x0 + 2 * mt * t * ctrlX + t * t * x1;
          const py = mt * mt * y0 + 2 * mt * t * ctrlY + t * t * y1;
          const side = rng() < 0.5 ? 1 : -1;
          const dist = width * range(0.45, 0.85);
          circles.push({
            cx: r2(px + perpX * side * dist),
            cy: r2(py + perpY * side * dist),
            r: Math.max(0.5, r2(width * range(0.08, 0.16))),
            opacity: r2(range(0.65, 0.95)),
          });
        }
      }
    }
  };

  // Base angle seeded consistently across rounds for this element
  const baseRng = createSeededRng(`${key}#base`);
  const baseAngle = -0.85 + baseRng() * 0.5;

  if (round === 1 && totalRounds > 1) {
    // Round 1: bold diagonal base wash (~45-55% coverage with crisp brush gaps)
    appendSweep(4, baseAngle, minDim * 0.16, minDim * 0.24, 0.65, 0.85, 0.7);
    return { strokes, circles };
  }

  if (round === 2 && totalRounds > 2) {
    // Round 2: cross-direction strokes filling out texture and splatters
    const crossAngle = baseAngle + 0.95 + baseRng() * 0.3;
    appendSweep(5, crossAngle, minDim * 0.14, minDim * 0.22, 0.8, 0.95, 0.55);
    return { strokes, circles };
  }

  // Final round: extra-thick sweeps + full-coverage seal rect
  const sealAngle = -0.2 + baseRng() * 0.4;
  appendSweep(
    3,
    sealAngle,
    Math.max(minDim * 0.42, maxDim * 0.28),
    Math.max(minDim * 0.58, maxDim * 0.4),
    0.95,
    1,
    0.15,
  );
  const pad = maxDim * 0.2;
  return {
    strokes,
    circles,
    sealRect: {
      x: r2(bbox.x - pad),
      y: r2(bbox.y - pad),
      width: r2(bbox.width + pad * 2),
      height: r2(bbox.height + pad * 2),
    },
  };
}

/**
 * Appends a brush round's SVG mask shapes to `maskEl`.
 * If `animate` is true, staggers stroke-dashoffset sweeps over `durationMs`.
 */
export function appendBrushRoundToMask(
  maskEl: SVGMaskElement,
  plan: BrushRoundPlan,
  animate: boolean,
  durationMs: number,
  animationsOut: Animation[],
): void {
  const strokeCount = plan.strokes.length;
  const sweepBudget = Math.max(40, durationMs * (plan.sealRect ? 0.82 : 0.95));
  const perStrokeDur =
    strokeCount > 0 ? Math.max(30, sweepBudget / Math.max(1, strokeCount * 0.65)) : sweepBudget;
  const stepDelay =
    strokeCount > 1 ? Math.max(0, (sweepBudget - perStrokeDur) / (strokeCount - 1)) : 0;

  plan.strokes.forEach((cmd, idx) => {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", cmd.d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "#ffffff");
    path.setAttribute("stroke-width", String(cmd.width));
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("stroke-opacity", String(cmd.opacity));
    maskEl.appendChild(path);

    if (animate) {
      let len = 0;
      try {
        len = path.getTotalLength();
      } catch {
        len = 0;
      }
      if (len > 0) {
        path.style.strokeDasharray = `${len}`;
        path.style.strokeDashoffset = `${len}`;
        const anim = path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
          duration: perStrokeDur,
          delay: idx * stepDelay,
          easing: "ease-out",
          fill: "forwards",
        });
        animationsOut.push(anim);
      }
    }
  });

  plan.circles.forEach((c, idx) => {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", String(c.cx));
    circle.setAttribute("cy", String(c.cy));
    circle.setAttribute("r", String(c.r));
    circle.setAttribute("fill", "#ffffff");
    circle.setAttribute("fill-opacity", String(c.opacity));
    maskEl.appendChild(circle);

    if (animate) {
      circle.style.opacity = "0";
      const delay = Math.min(
        sweepBudget * 0.85,
        (idx / Math.max(1, plan.circles.length)) * sweepBudget * 0.75,
      );
      const anim = circle.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: Math.max(30, durationMs * 0.18),
        delay,
        easing: "ease-out",
        fill: "forwards",
      });
      animationsOut.push(anim);
    }
  });

  if (plan.sealRect) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(plan.sealRect.x));
    rect.setAttribute("y", String(plan.sealRect.y));
    rect.setAttribute("width", String(plan.sealRect.width));
    rect.setAttribute("height", String(plan.sealRect.height));
    rect.setAttribute("fill", "#ffffff");
    maskEl.appendChild(rect);

    if (animate) {
      rect.style.opacity = "0";
      const anim = rect.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: Math.max(30, durationMs * 0.25),
        delay: Math.max(0, durationMs * 0.72),
        easing: "ease-in",
        fill: "forwards",
      });
      animationsOut.push(anim);
    }
  }
}
