const SAMPLE_SIZE = 48;
const DARKNESS_LUMINANCE_THRESHOLD = 70; // 0..255 perceived luminance
const MIN_ALPHA_THRESHOLD = 16;

function ensureRenderableSvgDimensions(svgContent: string): string {
  // If <svg> lacks explicit non-percentage width/height, browsers may rasterize Image at 0x0.
  const openTagMatch = svgContent.match(/<svg\b[^>]*>/i);
  if (!openTagMatch) return svgContent;

  const openTag = openTagMatch[0];
  const hasWidth = /\bwidth\s*=\s*["']\s*[^"'%\s]+(?:\s*px)?\s*["']/i.test(openTag);
  const hasHeight = /\bheight\s*=\s*["']\s*[^"'%\s]+(?:\s*px)?\s*["']/i.test(openTag);
  if (hasWidth && hasHeight) return svgContent;

  let width = SAMPLE_SIZE;
  let height = SAMPLE_SIZE;
  const vbMatch = openTag.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const nums = vbMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (nums.length === 4 && nums.every((n) => Number.isFinite(n)) && nums[2] > 0 && nums[3] > 0) {
      const aspect = nums[2] / nums[3];
      if (aspect >= 1) {
        width = SAMPLE_SIZE;
        height = Math.max(1, Math.round(SAMPLE_SIZE / aspect));
      } else {
        height = SAMPLE_SIZE;
        width = Math.max(1, Math.round(SAMPLE_SIZE * aspect));
      }
    }
  }

  let patchedTag = openTag;
  if (!hasWidth) {
    patchedTag = patchedTag.replace(/<svg\b/i, `<svg width="${width}"`);
  }
  if (!hasHeight) {
    patchedTag = patchedTag.replace(/<svg\b/i, `<svg height="${height}"`);
  }
  return (
    svgContent.slice(0, openTagMatch.index!) +
    patchedTag +
    svgContent.slice(openTagMatch.index! + openTag.length)
  );
}

/**
 * Asynchronously estimates whether an SVG's visible pixels are predominantly dark
 * by rasterizing it to a tiny 48x48 offscreen canvas.
 */
export function detectHighDarknessSvg(svgContent: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!svgContent.trim() || typeof document === "undefined") {
      resolve(false);
      return;
    }

    const normalized = ensureRenderableSvgDimensions(svgContent);
    const blob = new Blob([normalized], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();

    const cleanup = () => {
      URL.revokeObjectURL(url);
    };

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = SAMPLE_SIZE;
        canvas.height = SAMPLE_SIZE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          cleanup();
          resolve(false);
          return;
        }

        ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

        let weightedLuminanceSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a <= MIN_ALPHA_THRESHOLD) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          const weight = a / 255;
          weightedLuminanceSum += luminance * weight;
          weightSum += weight;
        }

        cleanup();
        if (weightSum < 0.5) {
          resolve(false);
          return;
        }
        resolve(weightedLuminanceSum / weightSum < DARKNESS_LUMINANCE_THRESHOLD);
      } catch {
        cleanup();
        resolve(false);
      }
    };

    img.onerror = () => {
      cleanup();
      resolve(false);
    };

    img.src = url;
  });
}
