import { Button, Input, Label, Modal } from "@heroui/react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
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

type Format = "png" | "jpeg" | "webp";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setError(null);
    const stem = defaultFileName.replace(/\.svgz?$/i, "");
    const ext = format === "jpeg" ? "jpg" : format;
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
        width: width ? parseInt(width, 10) : null,
        height: height ? parseInt(height, 10) : null,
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
              <div className="grid grid-cols-3 gap-2">
                {(["png", "jpeg", "webp"] as Format[]).map((fmt) => (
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
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <Label className="text-[13px]">{t(lang, "scale")}</Label>
                <Input
                  value={scale}
                  onChange={(e) => setScale(e.target.value)}
                  placeholder="2"
                  className="h-8 font-mono text-[13px]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-[13px]">{t(lang, "widthPx")}</Label>
                <Input
                  value={width}
                  onChange={(e) => setWidth(e.target.value)}
                  placeholder="auto"
                  className="h-8 font-mono text-[13px]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label className="text-[13px]">{t(lang, "heightPx")}</Label>
                <Input
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                  placeholder="auto"
                  className="h-8 font-mono text-[13px]"
                />
              </div>
            </div>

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
