import { Button, Checkbox, Input, Slider, Tooltip } from "@heroui/react";
import { AlertTriangle, Pause, Play, RotateCcw, X } from "lucide-react";

import { Lang, t } from "../i18n";
import { MAX_TIMELINE_NODES, TimelineColorMode, TimelineStep } from "../utils/timeline";

interface TimelineBarProps {
  lang: Lang;
  totalNodes: number;
  steps: TimelineStep[];
  currentStep: number;
  isPlaying: boolean;
  stepMs: number;
  isCustomStepMs: boolean;
  strokeAnim: boolean;
  sketchRetry: boolean;
  lengthWeighted: boolean;
  colorMode: TimelineColorMode;
  onTogglePlay: () => void;
  onReplay: () => void;
  onStepChange: (step: number) => void;
  onStepMsChange: (ms: number) => void;
  onResetAutoStepMs: () => void;
  onStrokeAnimChange: (val: boolean) => void;
  onSketchRetryChange: (val: boolean) => void;
  onLengthWeightedChange: (val: boolean) => void;
  onColorModeChange: (mode: TimelineColorMode) => void;
  onClose: () => void;
}

export function TimelineBar({
  lang,
  totalNodes,
  steps,
  currentStep,
  isPlaying,
  stepMs,
  isCustomStepMs,
  strokeAnim,
  sketchRetry,
  lengthWeighted,
  colorMode,
  onTogglePlay,
  onReplay,
  onStepChange,
  onStepMsChange,
  onResetAutoStepMs,
  onStrokeAnimChange,
  onSketchRetryChange,
  onLengthWeightedChange,
  onColorModeChange,
  onClose,
}: TimelineBarProps) {
  const isOverLimit = totalNodes > MAX_TIMELINE_NODES;
  const totalSteps = steps.length;
  const isEmpty = totalNodes === 0 || totalSteps === 0;
  const disabled = isOverLimit || isEmpty;

  const clampedStep = Math.min(currentStep, totalSteps);
  const activeStep = clampedStep > 0 ? steps[clampedStep - 1] : null;
  const phaseLabel = activeStep
    ? activeStep.phase === "draw_draft"
      ? t(lang, "timelinePhaseDraft")
      : activeStep.phase === "erase_draft"
        ? t(lang, "timelinePhaseErase")
        : activeStep.phase === "color"
          ? t(lang, "timelinePhaseColor")
          : colorMode !== "sync"
            ? t(lang, "timelinePhaseDraw")
            : null
    : null;

  const colorModes: Array<{
    key: TimelineColorMode;
    label: string;
    tip: string;
  }> = [
    { key: "sync", label: t(lang, "timelineColorSync"), tip: t(lang, "timelineColorSyncTip") },
    { key: "group", label: t(lang, "timelineColorGroup"), tip: t(lang, "timelineColorGroupTip") },
    { key: "post", label: t(lang, "timelineColorPost"), tip: t(lang, "timelineColorPostTip") },
  ];

  const activeModeIndex = colorModes.findIndex((m) => m.key === colorMode);

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-surface/60 px-3 py-2">
      {/* Row 1: Settings */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          {/* Step Duration */}
          <Tooltip delay={300}>
            <Tooltip.Trigger>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted">{t(lang, "timelineStepMs")}</span>
                <Input
                  type="number"
                  min={10}
                  max={10000}
                  step={10}
                  value={String(stepMs)}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      onStepMsChange(Math.min(10000, Math.max(10, parsed)));
                    }
                  }}
                  className="h-7 w-16 px-1.5 font-mono text-xs"
                />
                {isCustomStepMs && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={onResetAutoStepMs}
                    className="h-7 px-2 text-xs text-muted"
                  >
                    {t(lang, "timelineAuto")}
                  </Button>
                )}
              </div>
            </Tooltip.Trigger>
            <Tooltip.Content className="max-w-64 px-2 py-1 text-xs">
              {t(lang, "timelineStepMsTip")}
            </Tooltip.Content>
          </Tooltip>

          {/* Stroke Animation Checkbox */}
          <Tooltip delay={300}>
            <Tooltip.Trigger>
              <div className="flex items-center">
                <Checkbox isSelected={strokeAnim} onChange={onStrokeAnimChange}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "timelineStrokeAnim")}</span>
                  </Checkbox.Content>
                </Checkbox>
              </div>
            </Tooltip.Trigger>
            <Tooltip.Content className="max-w-64 px-2 py-1 text-xs">
              {t(lang, "timelineStrokeAnimTip")}
            </Tooltip.Content>
          </Tooltip>

          {/* Sketch Retry Checkbox */}
          {strokeAnim && (
            <Tooltip delay={300}>
              <Tooltip.Trigger>
                <div className="flex items-center">
                  <Checkbox isSelected={sketchRetry} onChange={onSketchRetryChange}>
                    <Checkbox.Content className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground select-none">
                      <Checkbox.Control className="h-4 w-4">
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span>{t(lang, "timelineSketchRetry")}</span>
                    </Checkbox.Content>
                  </Checkbox>
                </div>
              </Tooltip.Trigger>
              <Tooltip.Content className="max-w-64 px-2 py-1 text-xs">
                {t(lang, "timelineSketchRetryTip")}
              </Tooltip.Content>
            </Tooltip>
          )}

          {/* Length-weighted Duration Checkbox */}
          <Tooltip delay={300}>
            <Tooltip.Trigger>
              <div className="flex items-center">
                <Checkbox isSelected={lengthWeighted} onChange={onLengthWeightedChange}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "timelineLengthWeighted")}</span>
                  </Checkbox.Content>
                </Checkbox>
              </div>
            </Tooltip.Trigger>
            <Tooltip.Content className="max-w-64 px-2 py-1 text-xs">
              {t(lang, "timelineLengthWeightedTip")}
            </Tooltip.Content>
          </Tooltip>

          {/* 3-way Segmented Slider: Sync / Group / Post */}
          <div
            role="radiogroup"
            aria-label={t(lang, "timeline")}
            className="relative inline-grid grid-cols-3 rounded-lg border border-border bg-default/40 p-0.5"
          >
            <div
              aria-hidden="true"
              style={{
                transform: `translateX(${activeModeIndex * 100}%)`,
              }}
              className="absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md bg-accent transition-transform duration-200 ease-out"
            />
            {colorModes.map((mode) => {
              const selected = mode.key === colorMode;
              return (
                <Tooltip key={mode.key} delay={300}>
                  <Tooltip.Trigger>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onColorModeChange(mode.key)}
                      className={`relative z-10 cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        selected ? "text-accent-foreground" : "text-muted hover:text-foreground"
                      }`}
                    >
                      {mode.label}
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Content className="max-w-64 px-2 py-1 text-xs">
                    {mode.tip}
                  </Tooltip.Content>
                </Tooltip>
              );
            })}
          </div>
        </div>

        <Tooltip delay={300}>
          <Tooltip.Trigger>
            <Button
              size="sm"
              variant="ghost"
              isIconOnly
              onPress={onClose}
              aria-label={t(lang, "timelineClose")}
              className="h-7 w-7 min-w-7 shrink-0 text-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content className="px-2 py-1 text-xs">
            {t(lang, "timelineClose")}
          </Tooltip.Content>
        </Tooltip>
      </div>

      {/* Row 2: Play, Replay, Scrubber */}
      <div className="flex items-center gap-3">
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip delay={300}>
            <Tooltip.Trigger>
              <Button
                size="sm"
                variant="primary"
                isIconOnly
                isDisabled={disabled}
                onPress={onTogglePlay}
                aria-label={isPlaying ? t(lang, "timelinePause") : t(lang, "timelinePlay")}
                className="h-7 w-7 min-w-7"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </Button>
            </Tooltip.Trigger>
            <Tooltip.Content className="px-2 py-1 text-xs">
              {isPlaying ? t(lang, "timelinePause") : t(lang, "timelinePlay")}
            </Tooltip.Content>
          </Tooltip>

          <Tooltip delay={300}>
            <Tooltip.Trigger>
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                isDisabled={disabled}
                onPress={onReplay}
                aria-label={t(lang, "timelineReplay")}
                className="h-7 w-7 min-w-7"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </Tooltip.Trigger>
            <Tooltip.Content className="px-2 py-1 text-xs">
              {t(lang, "timelineReplay")}
            </Tooltip.Content>
          </Tooltip>
        </div>

        {isOverLimit ? (
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {t(lang, "timelineTooManyNodes")} ({totalNodes} / {MAX_TIMELINE_NODES})
            </span>
          </div>
        ) : isEmpty ? (
          <div className="min-w-0 flex-1 truncate text-xs text-muted">
            {t(lang, "timelineEmpty")}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Slider
              minValue={0}
              maxValue={totalSteps}
              step={1}
              value={clampedStep}
              onChange={(val) => {
                const next = Array.isArray(val) ? val[0] : val;
                onStepChange(next);
              }}
              aria-label={t(lang, "timeline")}
              className="min-w-24 flex-1"
            >
              <Slider.Track>
                <Slider.Fill />
                <Slider.Thumb />
              </Slider.Track>
            </Slider>
            <div className="flex shrink-0 items-center gap-1.5 font-mono text-xs text-muted tabular-nums">
              <span>
                {clampedStep} / {totalSteps}
              </span>
              {phaseLabel && (
                <span className="rounded bg-default/50 px-1.5 py-0.5 text-[11px] text-foreground">
                  {phaseLabel}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
