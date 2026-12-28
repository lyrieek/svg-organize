import { Button, Input } from "@heroui/react";
import { Check, Palette } from "lucide-react";
import { useMemo, useState } from "react";

import { Lang, t } from "../i18n";
import { extractSvgColors, SvgColorEntry } from "../utils/svgOrganize";

interface ColorPalettePanelProps {
  svgContent: string;
  lang: Lang;
  onHighlightPaths: (paths: number[][]) => void;
  onSelectPaths: (paths: number[][]) => void;
  onReplaceColor: (fromColor: string, toColor: string) => void;
}

export function ColorPalettePanel({
  svgContent,
  lang,
  onHighlightPaths,
  onSelectPaths,
  onReplaceColor,
}: ColorPalettePanelProps) {
  const colors = useMemo(() => extractSvgColors(svgContent), [svgContent]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftColor, setDraftColor] = useState("");

  if (colors.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 p-4 text-center text-xs text-muted">
        <Palette className="h-5 w-5 opacity-50" />
        <span>{t(lang, "paletteEmpty")}</span>
      </div>
    );
  }

  const startEdit = (entry: SvgColorEntry) => {
    setEditingKey(entry.key);
    setDraftColor(entry.color);
    onHighlightPaths(entry.paths);
  };

  const commitReplace = (fromKey: string, nextVal: string) => {
    const trimmed = nextVal.trim();
    if (trimmed && trimmed.toLowerCase() !== fromKey.toLowerCase()) {
      onReplaceColor(fromKey, trimmed);
    }
    setEditingKey(null);
    onHighlightPaths([]);
  };

  return (
    <div className="flex h-full flex-col gap-1.5 overflow-y-auto p-2 text-xs">
      {colors.map((entry) => {
        const isEditing = editingKey === entry.key;
        const hexForPicker = /^#[0-9a-f]{6}$/i.test(isEditing ? draftColor : entry.color)
          ? isEditing
            ? draftColor
            : entry.color
          : "#3b82f6";

        return (
          <div
            key={entry.key}
            onMouseEnter={() => onHighlightPaths(entry.paths)}
            onMouseLeave={() => {
              if (!isEditing) onHighlightPaths([]);
            }}
            className={`flex flex-col gap-1.5 rounded-lg border p-2 transition-colors ${
              isEditing
                ? "border-accent bg-accent/10"
                : "border-border/60 bg-background/40 hover:border-border hover:bg-default/30"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (entry.paths.length > 0) {
                    onSelectPaths(entry.paths);
                  }
                  startEdit(entry);
                }}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
              >
                <span
                  className="h-5 w-5 shrink-0 rounded border border-foreground/20 shadow-xs"
                  style={{
                    backgroundColor: entry.color === "currentcolor" ? undefined : entry.color,
                    backgroundImage:
                      entry.color === "currentcolor"
                        ? "repeating-linear-gradient(45deg, #888 0 3px, #ddd 3px 6px)"
                        : undefined,
                  }}
                />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-mono text-xs text-foreground">{entry.color}</span>
                  <span className="text-[11px] text-muted">
                    {entry.count} {t(lang, "paletteUses")}
                    {" · "}
                    {[
                      entry.usesFill ? "fill" : null,
                      entry.usesStroke ? "stroke" : null,
                      entry.usesStop ? "stop" : null,
                    ]
                      .filter(Boolean)
                      .join("/")}
                  </span>
                </div>
              </button>

              {!isEditing && (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => startEdit(entry)}
                  className="h-6 px-2 text-[11px]"
                >
                  {t(lang, "replaceColor")}
                </Button>
              )}
            </div>

            {isEditing && (
              <div className="flex flex-col gap-1.5 pt-1">
                <div className="flex items-center gap-1">
                  <input
                    type="color"
                    value={hexForPicker}
                    onChange={(e) => setDraftColor(e.target.value)}
                    className="h-7 w-7 shrink-0 cursor-pointer rounded border border-border bg-transparent"
                  />
                  <Input
                    fullWidth
                    value={draftColor}
                    onChange={(e) => setDraftColor(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitReplace(entry.key, draftColor);
                      if (e.key === "Escape") {
                        setEditingKey(null);
                        onHighlightPaths([]);
                      }
                    }}
                    className="h-7 min-w-0 flex-1 px-2 font-mono text-xs"
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    isIconOnly
                    onPress={() => commitReplace(entry.key, draftColor)}
                    aria-label={t(lang, "replaceColor")}
                    className="h-7 w-7 min-w-7 shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {entry.color !== "currentcolor" && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => commitReplace(entry.key, "currentColor")}
                    className="h-6 justify-center font-mono text-[11px]"
                  >
                    {t(lang, "replaceWithCurrentColor")}
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
