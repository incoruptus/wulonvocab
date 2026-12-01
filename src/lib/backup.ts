import { collectLocalBackup, restoreLocalBackup, type LocalBackupData, type SyncBackupData } from "./backupLocal";
import { parseBackupCore } from "./backupCore";
import type { LocalDictData } from "./lookup/localdict";

export const FULL_BACKUP_FORMAT = "wulonvocab-full-backup" as const;
export const FULL_BACKUP_VERSION = 1 as const;
export const FULL_BACKUP_EXTENSION = ".wvbackup";
const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;

interface BackupFileEntry {
  path: string;
  bytes: number;
  sha256: string;
}

interface BackupManifest {
  format: typeof FULL_BACKUP_FORMAT;
  version: typeof FULL_BACKUP_VERSION;
  createdAt: string;
  files: BackupFileEntry[];
  counts: {
    books: number;
    entries: number;
    quizLibraries: number;
    reviewEvents: number;
    agentChats: number;
    quizReports: number;
    aiCandidates: number;
    aiTasks: number;
    dictionaries: number;
  };
  excluded: string[];
}

export interface FullBackupResult {
  local: LocalBackupData;
  sync: SyncBackupData;
  dictionaries: LocalDictData[];
  coreJson: string;
  warnings: string[];
  manifest: BackupManifest;
}

const encoder = new TextEncoder();

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function dictionaryPath(id: string): string {
  return `dictionaries/${encodeURIComponent(id)}.json`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 完整账户备份：压缩包内每个文件都有独立 SHA-256，恢复前全部校验。 */
export async function createFullBackup(mainJson: string): Promise<Blob> {
  const parsed = parseBackupCore(mainJson);
  const collected = await collectLocalBackup();
  const coreJson = JSON.stringify(parsed.data);
  const files = new Map<string, string>([
    ["account.json", coreJson],
    ["local.json", JSON.stringify(collected.local)],
    ["sync.json", JSON.stringify(collected.sync)],
    ...collected.dictionaries.map((dictionary): [string, string] => [dictionaryPath(dictionary.meta.id), JSON.stringify(dictionary)]),
  ]);
  const manifest: BackupManifest = {
    format: FULL_BACKUP_FORMAT,
    version: FULL_BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    files: await Promise.all([...files].map(async ([path, text]) => ({ path, bytes: encoder.encode(text).byteLength, sha256: await sha256(text) }))),
    counts: {
      books: parsed.data.books.length,
      entries: parsed.data.books.reduce((sum, book) => sum + book.entries.length, 0),
      quizLibraries: parsed.data.quizLibraries.length,
      reviewEvents: collected.local.reviewEvents.length,
      agentChats: Object.keys(collected.local.agentChats).length,
      quizReports: collected.local.quizReports.length,
      aiCandidates: collected.local.aiCandidates.length,
      aiTasks: collected.local.aiTasks.length,
      dictionaries: collected.dictionaries.length,
    },
    excluded: ["API Key 与自定义请求头", "GitHub 访问令牌与刷新令牌", "设备身份与同步游标", "可重建的检索、题库与 Cloze 缓存", "正在进行的 GitHub 授权会话"],
  };
  files.set("manifest.json", JSON.stringify(manifest, null, 2));
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const [path, text] of files) zip.file(path, text, { compression: "DEFLATE", compressionOptions: { level: 6 } });
  return zip.generateAsync({ type: "blob", mimeType: "application/zip", streamFiles: true });
}

/** 读取并验证完整备份；任何缺失、篡改、额外文件或超限输入都在写入前拒绝。 */
export async function readFullBackup(input: Blob | ArrayBuffer): Promise<FullBackupResult> {
  const { default: JSZip } = await import("jszip");
  let zip: InstanceType<typeof JSZip>;
  try {
    zip = await JSZip.loadAsync(input, { checkCRC32: true });
  } catch {
    throw new Error("无法读取备份压缩包，文件可能损坏");
  }
  const paths = Object.keys(zip.files).filter((path) => !zip.files[path].dir);
  const uniquePaths = new Set(paths);
  if (uniquePaths.size !== paths.length) throw new Error("备份压缩包包含重复文件");
  let totalBytes = 0;
  const texts = new Map<string, string>();
  for (const path of paths) {
    if (path === "manifest.json") continue;
    const bytes = await zip.files[path].async("uint8array");
    totalBytes += bytes.byteLength;
    if (bytes.byteLength > MAX_FILE_BYTES || totalBytes > MAX_TOTAL_BYTES) throw new Error("备份文件超出可恢复大小上限");
    texts.set(path, new TextDecoder().decode(bytes));
  }
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(await zip.files["manifest.json"].async("string")) as BackupManifest;
  } catch {
    throw new Error("备份缺少清单或清单损坏");
  }
  if (!isRecord(manifest) || manifest.format !== FULL_BACKUP_FORMAT || manifest.version !== FULL_BACKUP_VERSION || !Array.isArray(manifest.files)) {
    throw new Error("不是受支持的 WulonVocab 完整备份");
  }
  const listed = new Set<string>();
  for (const entry of manifest.files) {
    if (!isRecord(entry) || typeof entry.path !== "string" || listed.has(entry.path)) throw new Error("备份清单结构异常");
    listed.add(entry.path);
    const text = texts.get(entry.path);
    if (text === undefined) throw new Error(`备份缺少 ${entry.path}`);
    if (entry.bytes !== encoder.encode(text).byteLength || entry.sha256 !== await sha256(text)) throw new Error(`${entry.path} 校验失败，备份可能被修改或损坏`);
  }
  if (listed.size !== texts.size || [...listed].some((path) => !texts.has(path))) throw new Error("备份包含清单未声明的文件");
  for (const required of ["account.json", "local.json", "sync.json"]) if (!listed.has(required)) throw new Error("备份内容不完整");
  if ([...listed].some((path) => path.startsWith("dictionaries/") && !/^dictionaries\/[^/]+\.json$/.test(path))) throw new Error("备份词典路径异常");

  const parsed = parseBackupCore(texts.get("account.json") as string);
  const local = JSON.parse(texts.get("local.json") as string) as LocalBackupData;
  const sync = JSON.parse(texts.get("sync.json") as string) as SyncBackupData;
  const dictionaries = [...listed].filter((path) => path.startsWith("dictionaries/"))
    .map((path) => JSON.parse(texts.get(path) as string) as LocalDictData);
  return { local, sync, dictionaries, coreJson: texts.get("account.json") as string, warnings: parsed.warnings, manifest };
}

export async function restoreFullBackup(
  input: Blob | ArrayBuffer,
  applyMain: (json: string) => Promise<{ ok: boolean; error?: string; books?: number; warnings?: string[] }> | { ok: boolean; error?: string; books?: number; warnings?: string[] },
): Promise<{ ok: true; books: number; warnings: string[]; counts: FullBackupResult["manifest"]["counts"] }> {
  const backup = await readFullBackup(input);
  // 主文档先做纯校验；本机各库随后按替换语义恢复，最后提交主账户状态。
  parseBackupCore(backup.coreJson);
  await restoreLocalBackup(backup.local, backup.sync, backup.dictionaries);
  const result = await applyMain(backup.coreJson);
  if (!result.ok) throw new Error(result.error || "主账户数据恢复失败");
  return { ok: true, books: result.books ?? 0, warnings: [...backup.warnings, ...(result.warnings ?? [])], counts: backup.manifest.counts };
}
