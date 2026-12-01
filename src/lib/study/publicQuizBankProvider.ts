import type { AppSettings, PublicQuizBankProvider } from "../types";
import { normalizePublicQuizBankUrl } from "./quizBankUrl";

/** 官方公共 Gist 只读分发地址。应用只内嵌地址，不内嵌整份题库。 */
export const OFFICIAL_PUBLIC_QUIZ_BANK_URL =
  "https://gist.githubusercontent.com/incoruptus/2446bf2794a4c2ff5de271ec7feb9e67/raw/wulonvocab-public-bank.json";

export interface ResolvedPublicQuizBank {
  mode: PublicQuizBankProvider;
  url: string | null;
  label: "官方公共题库" | "自定义公共题库" | "公共题库已停用";
  isOfficial: boolean;
}

function normalizedCustom(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  return normalizePublicQuizBankUrl(value);
}

/**
 * 将旧设置迁移为官方/自定义/停用三态，并保持 quizBankUrl 作为旧版本兼容的生效地址。
 * 不修改 updatedAt，避免本地迁移被误判成一次用户设置变更。
 */
export function normalizePublicQuizBankSettings(settings: AppSettings): AppSettings {
  const mode = settings.publicQuizBankMode;
  if (mode === "off") {
    return { ...settings, publicQuizBankMode: "off", quizBankUrl: undefined };
  }
  if (mode === "official") {
    return { ...settings, publicQuizBankMode: "official", quizBankUrl: OFFICIAL_PUBLIC_QUIZ_BANK_URL };
  }
  if (mode === "custom") {
    const raw = settings.customQuizBankUrl?.trim() || settings.quizBankUrl?.trim() || "";
    return {
      ...settings,
      publicQuizBankMode: "custom",
      customQuizBankUrl: raw || undefined,
      quizBankUrl: normalizedCustom(raw) ?? undefined,
    };
  }

  // 旧版本没有模式字段：已有自定义地址保持自定义，空地址采用官方默认。
  const raw = settings.customQuizBankUrl?.trim() || settings.quizBankUrl?.trim() || "";
  const normalized = normalizedCustom(raw);
  if (!raw) {
    return { ...settings, publicQuizBankMode: "official", quizBankUrl: OFFICIAL_PUBLIC_QUIZ_BANK_URL };
  }
  if (normalized === OFFICIAL_PUBLIC_QUIZ_BANK_URL) {
    return { ...settings, publicQuizBankMode: "official", quizBankUrl: OFFICIAL_PUBLIC_QUIZ_BANK_URL };
  }
  return {
    ...settings,
    publicQuizBankMode: "custom",
    customQuizBankUrl: raw,
    quizBankUrl: normalized ?? undefined,
  };
}

export function resolvePublicQuizBank(settings: AppSettings): ResolvedPublicQuizBank {
  const normalized = normalizePublicQuizBankSettings(settings);
  if (normalized.publicQuizBankMode === "off") {
    return { mode: "off", url: null, label: "公共题库已停用", isOfficial: false };
  }
  if (normalized.publicQuizBankMode === "custom") {
    const url = normalizedCustom(normalized.customQuizBankUrl) ?? normalizedCustom(normalized.quizBankUrl);
    return { mode: "custom", url, label: "自定义公共题库", isOfficial: false };
  }
  return { mode: "official", url: OFFICIAL_PUBLIC_QUIZ_BANK_URL, label: "官方公共题库", isOfficial: true };
}

export function officialPublicQuizBankSettings(customUrl?: string): Partial<AppSettings> {
  return {
    publicQuizBankMode: "official",
    quizBankUrl: OFFICIAL_PUBLIC_QUIZ_BANK_URL,
    customQuizBankUrl: customUrl?.trim() || undefined,
  };
}

export function customPublicQuizBankSettings(value: string): Partial<AppSettings> {
  const raw = value.trim();
  return {
    publicQuizBankMode: "custom",
    customQuizBankUrl: raw || undefined,
    quizBankUrl: normalizedCustom(raw) ?? undefined,
  };
}

export function disabledPublicQuizBankSettings(customUrl?: string): Partial<AppSettings> {
  return {
    publicQuizBankMode: "off",
    quizBankUrl: undefined,
    customQuizBankUrl: customUrl?.trim() || undefined,
  };
}
