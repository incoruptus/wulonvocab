import type { AppSettings, ExportPreset, LocalDictMeta, LookupSourceConfig, QuizLibrary, Wordbook } from "./types";
import { defaultExportSettings } from "./presets";
import { normalizeExportSettings } from "./export/themes";
import { sanitizeSuspension } from "./study/leech";
import { isQuizLibrary, migrateQuizLibraries } from "./study/quizLibrary";
import { stripLookupSourceCredentials } from "./credentials";

export const BACKUP_FORMAT = "wulonvocab-backup" as const;
export const BACKUP_VERSION = 2 as const;

export interface BackupCore {
  format: typeof BACKUP_FORMAT;
  version: 1 | 2;
  exportedAt: string;
  books: Wordbook[];
  settings: AppSettings;
  lookupSources: LookupSourceConfig[];
  dictionaries: LocalDictMeta[];
  exportPresets: ExportPreset[];
  quizLibraries: QuizLibrary[];
}

export interface ParsedBackupCore {
  data: BackupCore;
  warnings: string[];
}

function mergeExportSettings(base: ExportPreset["settings"], patch: Record<string, unknown>): ExportPreset["settings"] {
  const nested = patch as { margin?: Partial<ExportPreset["settings"]["margin"]>; grid?: Partial<ExportPreset["settings"]["grid"]>; cover?: Partial<ExportPreset["settings"]["cover"]>; index?: Partial<ExportPreset["settings"]["index"]>; footer?: Partial<ExportPreset["settings"]["footer"]> };
  return normalizeExportSettings({
    ...base,
    ...patch,
    margin: { ...base.margin, ...nested.margin },
    grid: { ...base.grid, ...nested.grid },
    cover: { ...base.cover, ...nested.cover },
    index: { ...base.index, ...nested.index },
    footer: { ...base.footer, ...nested.footer },
  } as Parameters<typeof normalizeExportSettings>[0]);
}

function sanitizePresetSettings(settings: ExportPreset["settings"]): ExportPreset["settings"] {
  const normalized = normalizeExportSettings(settings);
  return { ...normalized, cover: { ...normalized.cover, title: "" } };
}

/** 主账户文档的纯解析器。完整备份先校验全部文件，再调用本函数，避免恢复中途才发现主数据损坏。 */
export function parseBackupCore(json: string): ParsedBackupCore {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new Error("不是有效的 WulonVocab 备份文件");
  }
  if (!data || data.format !== BACKUP_FORMAT || ![1, 2].includes(Number(data.version)) || !Array.isArray(data.books)) {
    throw new Error("不是有效的 WulonVocab 备份文件");
  }
  const version = Number(data.version) as 1 | 2;
  const warnings: string[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  const books: Wordbook[] = [];
  for (const raw of data.books as unknown[]) {
    const book = raw as Partial<Wordbook>;
    if (
      !book || typeof book !== "object" || typeof book.id !== "string" || typeof book.name !== "string" ||
      !Array.isArray(book.entries) || !book.schema || !Array.isArray((book.schema as { sections?: unknown }).sections)
    ) {
      dropped += 1;
      continue;
    }
    if (seen.has(book.id)) {
      dropped += 1;
      continue;
    }
    seen.add(book.id);
    const entries = (book.entries as unknown[])
      .filter((entry): entry is Wordbook["entries"][number] => Boolean(entry) && typeof entry === "object" &&
        typeof (entry as Wordbook["entries"][number]).id === "string" && typeof (entry as Wordbook["entries"][number]).headword === "string")
      .map((entry) => ({
        ...entry,
        tags: Array.isArray(entry.tags) ? entry.tags : [],
        values: entry.values && typeof entry.values === "object" ? entry.values : {},
        suspension: sanitizeSuspension(entry.suspension),
      }));
    books.push({
      ...(book as Wordbook),
      entries,
      exportSettings: mergeExportSettings(defaultExportSettings(book.name), (book.exportSettings ?? {}) as unknown as Record<string, unknown>),
    });
  }
  if (!books.length && version === 1) throw new Error("备份里没有可用的词库");
  if (dropped) warnings.push(`已跳过 ${dropped} 个结构异常或重复的词库`);

  const rawSources = Array.isArray(data.lookupSources) ? data.lookupSources as unknown[] : [];
  const lookupSources = rawSources.filter((source): source is LookupSourceConfig =>
    Boolean(source) && typeof source === "object" && typeof (source as LookupSourceConfig).id === "string");
  if (rawSources.some((source) => {
    const config = (source as Partial<LookupSourceConfig>)?.config;
    return config && ("apiKey" in config || "headers" in config);
  })) warnings.push("备份中的 API Key 与请求头已忽略，请在本机重新填写");

  const dictionaries = (Array.isArray(data.dictionaries) ? data.dictionaries as unknown[] : [])
    .filter((dictionary): dictionary is LocalDictMeta => Boolean(dictionary) && typeof dictionary === "object" && typeof (dictionary as LocalDictMeta).id === "string");
  const exportPresets: ExportPreset[] = [];
  for (const raw of Array.isArray(data.exportPresets) ? data.exportPresets as unknown[] : []) {
    const preset = raw as Partial<ExportPreset>;
    if (!preset || typeof preset !== "object" || typeof preset.id !== "string" || typeof preset.name !== "string" || !preset.settings) continue;
    exportPresets.push({
      id: preset.id,
      name: preset.name,
      settings: sanitizePresetSettings(mergeExportSettings(defaultExportSettings(""), preset.settings as unknown as Record<string, unknown>)),
      createdAt: typeof preset.createdAt === "number" ? preset.createdAt : Date.now(),
      updatedAt: typeof preset.updatedAt === "number" ? preset.updatedAt : Date.now(),
    });
  }
  const quizLibraries = (Array.isArray(data.quizLibraries) ? data.quizLibraries as unknown[] : []).filter(isQuizLibrary);
  const migrated = migrateQuizLibraries(books, quizLibraries);
  return {
    data: {
      format: BACKUP_FORMAT,
      version,
      exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : new Date().toISOString(),
      books: migrated.books,
      quizLibraries: migrated.quizLibraries,
      settings: data.settings && typeof data.settings === "object" ? data.settings as AppSettings : {} as AppSettings,
      lookupSources: stripLookupSourceCredentials(lookupSources),
      dictionaries,
      exportPresets,
    },
    warnings,
  };
}
