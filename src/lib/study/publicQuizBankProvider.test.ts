import { describe, expect, it } from "vitest";
import type { AppSettings } from "../types";
import { hasSyncedSettingChange, stripLocalSettings } from "../sync/types";
import {
  customPublicQuizBankSettings,
  disabledPublicQuizBankSettings,
  normalizePublicQuizBankSettings,
  OFFICIAL_PUBLIC_QUIZ_BANK_URL,
  officialPublicQuizBankSettings,
  resolvePublicQuizBank,
} from "./publicQuizBankProvider";

const base: AppSettings = {
  theme: "system",
  accent: "blue",
  uiScale: 1,
  sidebarCollapsed: false,
  lastBookId: null,
  updatedAt: 123,
};

describe("公共题库提供方", () => {
  it("新设置与旧空地址默认使用官方源", () => {
    expect(resolvePublicQuizBank(base)).toMatchObject({ mode: "official", url: OFFICIAL_PUBLIC_QUIZ_BANK_URL });
    expect(normalizePublicQuizBankSettings({ ...base, quizBankUrl: "" })).toMatchObject({
      publicQuizBankMode: "official",
      quizBankUrl: OFFICIAL_PUBLIC_QUIZ_BANK_URL,
      updatedAt: 123,
    });
  });

  it("旧自定义地址保持自定义，不静默改道官方", () => {
    const result = normalizePublicQuizBankSettings({ ...base, quizBankUrl: "https://example.com/bank.json" });
    expect(result).toMatchObject({
      publicQuizBankMode: "custom",
      customQuizBankUrl: "https://example.com/bank.json",
      quizBankUrl: "https://example.com/bank.json",
    });
  });

  it("官方 Raw 地址与固定 revision 都识别为官方预设", () => {
    const revision = OFFICIAL_PUBLIC_QUIZ_BANK_URL.replace("/raw/", "/raw/revision/");
    expect(resolvePublicQuizBank({ ...base, quizBankUrl: revision }).mode).toBe("official");
  });

  it("一键官方保留自定义地址，只切换生效源", () => {
    const settings = { ...base, ...officialPublicQuizBankSettings("https://example.com/mine.json") };
    expect(settings.publicQuizBankMode).toBe("official");
    expect(settings.quizBankUrl).toBe(OFFICIAL_PUBLIC_QUIZ_BANK_URL);
    expect(settings.customQuizBankUrl).toBe("https://example.com/mine.json");
  });

  it("自定义非法地址不静默回退官方", () => {
    const settings = { ...base, ...customPublicQuizBankSettings("http://example.com/bank.json") };
    expect(resolvePublicQuizBank(settings)).toMatchObject({ mode: "custom", url: null });
  });

  it("停用是显式状态，同时保留自定义地址", () => {
    const settings = { ...base, ...disabledPublicQuizBankSettings("https://example.com/mine.json") };
    expect(resolvePublicQuizBank(settings)).toMatchObject({ mode: "off", url: null });
    expect(settings.customQuizBankUrl).toBe("https://example.com/mine.json");
  });

  it("提供方与自定义地址参与同步，运行状态不进入设置", () => {
    const settings: AppSettings = {
      ...base,
      ...officialPublicQuizBankSettings("https://example.com/mine.json"),
    };
    const payload = stripLocalSettings(settings);
    expect(payload.publicQuizBankMode).toBe("official");
    expect(payload.quizBankUrl).toBe(OFFICIAL_PUBLIC_QUIZ_BANK_URL);
    expect(payload.customQuizBankUrl).toBe("https://example.com/mine.json");
    expect(hasSyncedSettingChange({ publicQuizBankMode: "off" })).toBe(true);
  });

  it("同步或备份中的旧设置可再次规范化", () => {
    const once = normalizePublicQuizBankSettings({ ...base, quizBankUrl: "https://example.com/bank.json" });
    const twice = normalizePublicQuizBankSettings(once);
    expect(twice).toEqual(once);
  });
});
