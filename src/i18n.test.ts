import { describe, expect, it } from "vitest";

import { I18nKey, messages, t } from "./i18n";

describe("i18n", () => {
  it("has identical key sets for zh and en with non-empty strings", () => {
    const zhKeys = Object.keys(messages.zh).sort();
    const enKeys = Object.keys(messages.en).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys as I18nKey[]) {
      expect(t("zh", key).trim().length).toBeGreaterThan(0);
      expect(t("en", key).trim().length).toBeGreaterThan(0);
    }
  });
});
