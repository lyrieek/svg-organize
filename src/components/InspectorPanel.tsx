import { Button, Input, Label, Popover, Separator, Slider } from "@heroui/react";
import { Settings } from "lucide-react";

import { Lang, t } from "../i18n";
import { SvgNodeInfo } from "../utils/svgDom";

interface InspectorPanelProps {
  root: SvgNodeInfo | null;
  lang: Lang;
  selectedNode: SvgNodeInfo | null;
  onUpdateAttr: (path: number[], attr: string, value: string) => void;
  onUpdateTextContent: (path: number[], value: string) => void;
}

function AttrField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (val: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label className="font-mono text-xs text-muted">{label}</Label>
      <Input
        fullWidth
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-full min-w-0 px-2 font-mono text-[13px]"
      />
    </div>
  );
}

function SliderAttrField({
  label,
  value,
  placeholder = "1",
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  min: number;
  max: number;
  step: number;
  onChange: (val: string) => void;
}) {
  const parsed = Number.parseFloat(value);
  const rawNumeric = Number.isFinite(parsed) ? parsed : 1;
  const sliderValue = Math.min(max, Math.max(min, rawNumeric));
  const decimals = step < 1 ? 1 : 0;

  const handleSliderChange = (next: number | number[]) => {
    const num = Array.isArray(next) ? next[0] : next;
    const rounded = Number(num.toFixed(decimals));
    // Remove attribute from SVG source when it equals the SVG default (1)
    onChange(rounded === 1 ? "" : String(rounded));
  };

  const handleBlur = () => {
    const trimmed = value.trim();
    if (trimmed !== "" && Number(trimmed) === 1) {
      onChange("");
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label className="font-mono text-xs text-muted">{label}</Label>
      <div className="flex min-w-0 items-center gap-1">
        <Input
          fullWidth
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onBlur={handleBlur}
          className="h-7 min-w-0 flex-1 px-2 font-mono text-[13px]"
        />
        <Popover>
          <Popover.Trigger>
            <Button
              size="sm"
              variant="ghost"
              isIconOnly
              aria-label={`${label} slider`}
              className="h-7 w-7 min-w-7 shrink-0 p-0 text-muted hover:text-foreground"
            >
              <Settings className="h-3.5 w-3.5" />
            </Button>
          </Popover.Trigger>
          <Popover.Content placement="bottom end" className="w-48 p-2.5">
            <Popover.Dialog className="flex flex-col gap-2">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="text-muted">{label}</span>
                <span className="text-foreground">{Number.isFinite(parsed) ? parsed : 1}</span>
              </div>
              <Slider
                minValue={min}
                maxValue={max}
                step={step}
                value={sliderValue}
                onChange={handleSliderChange}
                aria-label={label}
              >
                <Slider.Track>
                  <Slider.Fill />
                  <Slider.Thumb />
                </Slider.Track>
              </Slider>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      </div>
    </div>
  );
}

export function InspectorPanel({
  root,
  lang,
  selectedNode,
  onUpdateAttr,
  onUpdateTextContent,
}: InspectorPanelProps) {
  if (!root) {
    return <div className="p-3 text-[13px] text-muted">{t(lang, "invalidSvgInspector")}</div>;
  }

  const target = selectedNode ?? root;
  const attrs = target.attributes;
  const isRoot = target.path.length === 0;

  return (
    <div className="flex h-full flex-col gap-3 overflow-x-hidden overflow-y-auto p-3 text-[13px]">
      <div>
        <div className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">
          {t(lang, "canvasRoot")}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <AttrField
            label="width"
            value={root.attributes.width ?? ""}
            placeholder="auto"
            onChange={(v) => onUpdateAttr([], "width", v)}
          />
          <AttrField
            label="height"
            value={root.attributes.height ?? ""}
            placeholder="auto"
            onChange={(v) => onUpdateAttr([], "height", v)}
          />
        </div>
        <div className="mt-2">
          <AttrField
            label="viewBox"
            value={root.attributes.viewBox ?? ""}
            placeholder="0 0 256 256"
            onChange={(v) => onUpdateAttr([], "viewBox", v)}
          />
        </div>
      </div>

      <Separator />

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider text-muted uppercase">
            {isRoot ? t(lang, "rootAttributes") : `${t(lang, "element")} <${target.tag}>`}
          </span>
          {target.domId && <span className="font-mono text-xs text-accent">#{target.domId}</span>}
        </div>

        <div className="flex flex-col gap-2">
          <AttrField
            label="id"
            value={attrs.id ?? ""}
            placeholder="element-id"
            onChange={(v) => onUpdateAttr(target.path, "id", v)}
          />

          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <Label className="font-mono text-xs text-muted">fill</Label>
              <div className="flex min-w-0 items-center gap-1">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(attrs.fill ?? "") ? attrs.fill : "#ffffff"}
                  onChange={(e) => onUpdateAttr(target.path, "fill", e.target.value)}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded border border-border bg-transparent"
                />
                <Input
                  fullWidth
                  value={attrs.fill ?? ""}
                  placeholder="none"
                  onChange={(e) => onUpdateAttr(target.path, "fill", e.target.value)}
                  className="h-7 min-w-0 flex-1 px-2 font-mono text-[13px]"
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <Label className="font-mono text-xs text-muted">stroke</Label>
              <div className="flex min-w-0 items-center gap-1">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(attrs.stroke ?? "") ? attrs.stroke : "#000000"}
                  onChange={(e) => onUpdateAttr(target.path, "stroke", e.target.value)}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded border border-border bg-transparent"
                />
                <Input
                  fullWidth
                  value={attrs.stroke ?? ""}
                  placeholder="none"
                  onChange={(e) => onUpdateAttr(target.path, "stroke", e.target.value)}
                  className="h-7 min-w-0 flex-1 px-2 font-mono text-[13px]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <SliderAttrField
              label="stroke-width"
              value={attrs["stroke-width"] ?? ""}
              placeholder="1"
              min={1}
              max={10}
              step={1}
              onChange={(v) => onUpdateAttr(target.path, "stroke-width", v)}
            />
            <SliderAttrField
              label="opacity"
              value={attrs.opacity ?? ""}
              placeholder="1"
              min={0}
              max={1}
              step={0.1}
              onChange={(v) => onUpdateAttr(target.path, "opacity", v)}
            />
          </div>

          <AttrField
            label="transform"
            value={attrs.transform ?? ""}
            placeholder="translate(0, 0)"
            onChange={(v) => onUpdateAttr(target.path, "transform", v)}
          />

          {!isRoot && (
            <AttrField
              label="clip-path"
              value={attrs["clip-path"] ?? ""}
              placeholder="url(#clip-1)"
              onChange={(v) => onUpdateAttr(target.path, "clip-path", v)}
            />
          )}

          {target.tag === "path" && (
            <div className="flex flex-col gap-1">
              <Label className="font-mono text-xs text-muted">{t(lang, "pathData")}</Label>
              <textarea
                value={attrs.d ?? ""}
                onChange={(e) => onUpdateAttr(target.path, "d", e.target.value)}
                rows={4}
                className="w-full resize-y rounded-lg border border-border bg-default/30 p-2 font-mono text-xs text-foreground focus:ring-1 focus:ring-accent focus:outline-none"
              />
            </div>
          )}

          {target.tag === "rect" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x"
                  value={attrs.x ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "x", v)}
                />
                <AttrField
                  label="y"
                  value={attrs.y ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "y", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="width"
                  value={attrs.width ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "width", v)}
                />
                <AttrField
                  label="height"
                  value={attrs.height ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "height", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="rx"
                  value={attrs.rx ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "rx", v)}
                />
                <AttrField
                  label="ry"
                  value={attrs.ry ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "ry", v)}
                />
              </div>
            </>
          )}

          {target.tag === "circle" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="cx"
                  value={attrs.cx ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "cx", v)}
                />
                <AttrField
                  label="cy"
                  value={attrs.cy ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "cy", v)}
                />
              </div>
              <AttrField
                label="r"
                value={attrs.r ?? ""}
                placeholder="0"
                onChange={(v) => onUpdateAttr(target.path, "r", v)}
              />
            </>
          )}

          {target.tag === "ellipse" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="cx"
                  value={attrs.cx ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "cx", v)}
                />
                <AttrField
                  label="cy"
                  value={attrs.cy ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "cy", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="rx"
                  value={attrs.rx ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "rx", v)}
                />
                <AttrField
                  label="ry"
                  value={attrs.ry ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "ry", v)}
                />
              </div>
            </>
          )}

          {target.tag === "line" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x1"
                  value={attrs.x1 ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "x1", v)}
                />
                <AttrField
                  label="y1"
                  value={attrs.y1 ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "y1", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x2"
                  value={attrs.x2 ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "x2", v)}
                />
                <AttrField
                  label="y2"
                  value={attrs.y2 ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "y2", v)}
                />
              </div>
            </>
          )}

          {(target.tag === "polygon" || target.tag === "polyline") && (
            <div className="flex flex-col gap-1">
              <Label className="font-mono text-xs text-muted">points</Label>
              <textarea
                value={attrs.points ?? ""}
                onChange={(e) => onUpdateAttr(target.path, "points", e.target.value)}
                rows={3}
                className="w-full resize-y rounded-lg border border-border bg-default/30 p-2 font-mono text-xs text-foreground focus:ring-1 focus:ring-accent focus:outline-none"
              />
            </div>
          )}

          {target.tag === "text" && (
            <>
              <AttrField
                label={t(lang, "textContent")}
                value={target.textContent ?? ""}
                placeholder="Text"
                onChange={(v) => onUpdateTextContent(target.path, v)}
              />
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x"
                  value={attrs.x ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "x", v)}
                />
                <AttrField
                  label="y"
                  value={attrs.y ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "y", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="font-size"
                  value={attrs["font-size"] ?? ""}
                  placeholder="16"
                  onChange={(v) => onUpdateAttr(target.path, "font-size", v)}
                />
                <AttrField
                  label="text-anchor"
                  value={attrs["text-anchor"] ?? ""}
                  placeholder="start"
                  onChange={(v) => onUpdateAttr(target.path, "text-anchor", v)}
                />
              </div>
              <AttrField
                label="font-family"
                value={attrs["font-family"] ?? ""}
                placeholder="sans-serif"
                onChange={(v) => onUpdateAttr(target.path, "font-family", v)}
              />
            </>
          )}

          {target.tag === "tspan" && (
            <>
              <AttrField
                label={t(lang, "textContent")}
                value={target.textContent ?? ""}
                placeholder="tspan"
                onChange={(v) => onUpdateTextContent(target.path, v)}
              />
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x"
                  value={attrs.x ?? ""}
                  placeholder=""
                  onChange={(v) => onUpdateAttr(target.path, "x", v)}
                />
                <AttrField
                  label="y"
                  value={attrs.y ?? ""}
                  placeholder=""
                  onChange={(v) => onUpdateAttr(target.path, "y", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="dx"
                  value={attrs.dx ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "dx", v)}
                />
                <AttrField
                  label="dy"
                  value={attrs.dy ?? ""}
                  placeholder="0"
                  onChange={(v) => onUpdateAttr(target.path, "dy", v)}
                />
              </div>
              <AttrField
                label="font-size"
                value={attrs["font-size"] ?? ""}
                placeholder="inherit"
                onChange={(v) => onUpdateAttr(target.path, "font-size", v)}
              />
            </>
          )}

          {target.tag === "clippath" && (
            <AttrField
              label="clipPathUnits"
              value={attrs.clipPathUnits ?? ""}
              placeholder="userSpaceOnUse"
              onChange={(v) => onUpdateAttr(target.path, "clipPathUnits", v)}
            />
          )}

          {target.tag === "lineargradient" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x1"
                  value={attrs.x1 ?? ""}
                  placeholder="0%"
                  onChange={(v) => onUpdateAttr(target.path, "x1", v)}
                />
                <AttrField
                  label="y1"
                  value={attrs.y1 ?? ""}
                  placeholder="0%"
                  onChange={(v) => onUpdateAttr(target.path, "y1", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x2"
                  value={attrs.x2 ?? ""}
                  placeholder="100%"
                  onChange={(v) => onUpdateAttr(target.path, "x2", v)}
                />
                <AttrField
                  label="y2"
                  value={attrs.y2 ?? ""}
                  placeholder="0%"
                  onChange={(v) => onUpdateAttr(target.path, "y2", v)}
                />
              </div>
              <AttrField
                label="gradientUnits"
                value={attrs.gradientUnits ?? ""}
                placeholder="objectBoundingBox"
                onChange={(v) => onUpdateAttr(target.path, "gradientUnits", v)}
              />
            </>
          )}

          {target.tag === "filter" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="x"
                  value={attrs.x ?? ""}
                  placeholder="-10%"
                  onChange={(v) => onUpdateAttr(target.path, "x", v)}
                />
                <AttrField
                  label="y"
                  value={attrs.y ?? ""}
                  placeholder="-10%"
                  onChange={(v) => onUpdateAttr(target.path, "y", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <AttrField
                  label="width"
                  value={attrs.width ?? ""}
                  placeholder="120%"
                  onChange={(v) => onUpdateAttr(target.path, "width", v)}
                />
                <AttrField
                  label="height"
                  value={attrs.height ?? ""}
                  placeholder="120%"
                  onChange={(v) => onUpdateAttr(target.path, "height", v)}
                />
              </div>
              <AttrField
                label="filterUnits"
                value={attrs.filterUnits ?? ""}
                placeholder="objectBoundingBox"
                onChange={(v) => onUpdateAttr(target.path, "filterUnits", v)}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
