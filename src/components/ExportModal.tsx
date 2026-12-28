import { Button, Checkbox, Input, Label, Modal } from "@heroui/react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";

import { Lang, t } from "../i18n";

interface ExportModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  svgContent: string;
  defaultFileName: string;
  lang: Lang;
  onExported: (message: string) => void;
}

type Format = "png" | "jpeg" | "webp" | "ico";

export function ExportModal({
  isOpen,
  onOpenChange,
  svgContent,
  defaultFileName,
  lang,
  onExported,
}: ExportModalProps) {
  const [format, setFormat] = useState<Format>("png");
  const [scale, setScale] = useState("2");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [quality, setQuality] = useState("90");
  const [background, setBackground] = useState("");
  const [multiScale, setMultiScale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isIco = format === "ico";

  const handleExport = async () => {
    setError(null);
    const stem = defaultFileName.replace(/\.svgz?$/i, "");
    const ext = format === "jpeg" ? "jpg" : format;

    if (!isIco && multiScale) {
      const outDir = await open({ directory: true });
      if (!outDir || Array.isArray(outDir)) return;

      setBusy(true);
      try {
        const sep = outDir.includes("\\") ? "\\" : "/";
        const scales = [
          { factor: 1, suffix: "" },
          { factor: 2, suffix: "@2x" },
          { factor: 3, suffix: "@3x" },
        ];
        for (const item of scales) {
          const outputPath = `${outDir}${sep}${stem}${item.suffix}.${ext}`;
          await invoke("export_svg", {
            svgContent,
            outputPath,
            format,
            scale: item.factor,
            width: null,
            height: null,
            quality: Math.min(100, Math.max(1, parseInt(quality, 10) || 90)),
            background: background.trim() || null,
          });
        }
        onExported(`${t(lang, "exportedMsg")} @1x/@2x/@3x ${format.toUpperCase()} -> ${outDir}`);
        onOpenChange(false);
      } catch (err) {
        setError(String(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const outputPath = await save({
      defaultPath: `${stem}.${ext}`,
      filters: [{ name: format.toUpperCase(), extensions: [ext] }],
    });
    if (!outputPath) return;

    setBusy(true);
    try {
      const res = await invoke<{
        outputPath: string;
        width: number;
        height: number;
        bytes: number;
      }>("export_svg", {
        svgContent,
        outputPath,
        format,
        scale: parseFloat(scale) || 1,
        width: !isIco && width ? parseInt(width, 10) : null,
        height: !isIco && height ? parseInt(height, 10) : null,
        quality: Math.min(100, Math.max(1, parseInt(quality, 10) || 90)),
        background: background.trim() || null,
      });
      onExported(
        `${t(lang, "exportedMsg")} ${res.width}x${res.height} ${format.toUpperCase()} (${(res.bytes / 1024).toFixed(1)} KB)`,
      );
      onOpenChange(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="md">
        <Modal.Dialog>
          <Modal.Header>
            <Modal.Heading>{t(lang, "exportTitle")}</Modal.Heading>
          </Modal.Header>

          <Modal.Body className="flex flex-col gap-3 text-[13px]">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[13px] font-medium">{t(lang, "format")}</Label>
              <div className="grid grid-cols-4 gap-2">
                {(["png", "jpeg", "webp", "ico"] as Format[]).map((fmt) => (
                  <Button
                    key={fmt}
                    size="sm"
                    variant={format === fmt ? "primary" : "secondary"}
                    onPress={() => setFormat(fmt)}
                    className="font-mono text-[13px] uppercase"
                  >
                    {fmt}
                  </Button>
                ))}
              </div>
              {isIco && <div className="text-xs text-muted">{t(lang, "icoHint")}</div>}
            </div>

            {!isIco && (
              <>
                <Checkbox isSelected={multiScale} onChange={setMultiScale}>
                  <Checkbox.Content className="flex cursor-pointer items-center gap-2 text-xs text-foreground select-none">
                    <Checkbox.Control className="h-4 w-4">
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t(lang, "multiScaleExport")}</span>
                  </Checkbox.Content>
                </Checkbox>

                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-1">
                    <Label className="text-[13px]">{t(lang, "scale")}</Label>
                    <Input
                      value={scale}
                      disabled={multiScale}
                      onChange={(e) => setScale(e.target.value)}
                      placeholder="2"
                      className="h-8 font-mono text-[13px]"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[13px]">{t(lang, "widthPx")}</Label>
                    <Input
                      value={width}
                      disabled={multiScale}
                      onChange={(e) => setWidth(e.target.value)}
                      placeholder="auto"
                      className="h-8 font-mono text-[13px]"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[13px]">{t(lang, "heightPx")}</Label>
                    <Input
                      value={height}
                      disabled={multiScale}
                      onChange={(e) => setHeight(e.target.value)}
                      placeholder="auto"
                      className="h-8 font-mono text-[13px]"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <Label className="text-[13px]">{t(lang, "backgroundHex")}</Label>
                <Input
                  value={background}
                  onChange={(e) => setBackground(e.target.value)}
                  placeholder={
                    format === "jpeg" ? t(lang, "jpegDefaultBg") : t(lang, "transparent")
                  }
                  className="h-8 font-mono text-[13px]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-[13px]">{t(lang, "jpegQuality")}</Label>
                <Input
                  value={quality}
                  disabled={format !== "jpeg"}
                  onChange={(e) => setQuality(e.target.value)}
                  className="h-8 font-mono text-[13px]"
                />
              </div>
            </div>

            {error && (
              <div className="rounded bg-danger/15 p-2 font-mono text-[13px] text-danger">
                {error}
              </div>
            )}
          </Modal.Body>

          <Modal.Footer>
            <Button variant="ghost" size="sm" onPress={() => onOpenChange(false)}>
              {t(lang, "cancel")}
            </Button>
            <Button variant="primary" size="sm" isDisabled={busy} onPress={handleExport}>
              {busy ? t(lang, "exporting") : `${t(lang, "exportBtn")} ${format.toUpperCase()}`}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
