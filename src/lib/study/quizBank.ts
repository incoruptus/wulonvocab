import type { Entry } from "../types";
import type { ChatConfig } from "../lookup/ai";
import type { ChoiceQuizKind } from "./types";
import {
  firstDefinition,
  firstTranslation,
  buildQuizQuestion,
  choiceKindsForStage,
  placeCorrectOption,
  validateQuizQuestion,
  type QuizQuestion,
} from "./quiz";
import {
  publicQuizCacheKey,
  publishPublicQuizBankStatus,
  readPublicQuizCache,
  writePublicQuizCache,
} from "./publicQuizBankCache";
import { loadAiWordQuiz } from "./quizAi";
import { isQuestionReported } from "./quizReports";
import { mergePersonalQuizContributionData, normalizePersonalQuizContribution, type QuizContribution, type QuizContributionReport } from "./quizContribution";
import { quizSenseMatches } from "./quizSense";
import { normalizePublicQuizBankUrl } from "./quizBankUrl";
import {
  buildPublicQuizQuestionV2,
  isPublicQuizBankFileV2,
  isPublicQuizManifestV2,
  isPublicQuizWithdrawn,
  normalizePublicQuizQuestionV2,
  publicQuizSenseMatchesV2,
  publicQuizWithdrawalIndex,
  sha256Hex,
  type PublicQuizAttribution,
  type PublicQuizBankFileV2,
  type PublicQuizManifestV2,
  type PublicQuizQuestionV2,
  type PublicQuizWithdrawal,
} from "./publicQuizContract";
import { normalizeQuizWord, quizSenseAnchorMatches, quizSenseAnchorOf } from "./quizIdentity";

export interface PersonalQuizQuestion extends QuizQuestion {
  id: string;
  updatedAt: number;
  /** 编辑时保存的义项快照；词条义项变化后阻止静默复用 */
  translation?: string;
  definition?: string;
  /** 逐题公开状态与个人内容修订；旧数据缺省为仅自己、revision 1。 */
  contribution?: QuizContribution;
  /** 举报、纠错与撤回记录；随个人题进入同步与备份。 */
  reports?: QuizContributionReport[];
}

export function isPersonalQuizQuestion(value: unknown): value is PersonalQuizQuestion {
  if (!value || typeof value !== "object") return false;
  const question = value as Partial<PersonalQuizQuestion>;
  return typeof question.id === "string" && Boolean(question.id)
    && typeof question.word === "string" && Boolean(question.word.trim())
    && typeof question.updatedAt === "number" && Number.isFinite(question.updatedAt)
    && (question.kind === "word2def" || question.kind === "word2zh" || question.kind === "zh2word" || question.kind === "def2word")
    && Array.isArray(question.options);
}

export interface PublicQuizBankFileV1 {
  format: "wulonvocab-public-quiz-bank";
  schemaVersion: 1;
  updatedAt: string;
  questions: unknown[];
}

export type PublicQuizBankFile = PublicQuizBankFileV1 | PublicQuizBankFileV2;

interface BankManifestV1 {
  schemaVersion: 1;
  updatedAt: string;
  shards: Array<{ id: string; url: string }>;
  /** 单文件公共题库：适合小题库直接发布为一个 Gist 文件。 */
  questions?: unknown[];
}

type BankManifest = BankManifestV1 | PublicQuizManifestV2 | PublicQuizBankFileV2;

interface BankShardV1 {
  schemaVersion: 1;
  updatedAt: string;
  questions: unknown[];
}

type BankShard = BankShardV1 | PublicQuizBankFileV2;

/** 同一清单或分片短暂失败后，本轮不同子型不重复等待网络超时。 */
const bankFailures = new Map<string, number>();
const BANK_FAILURE_COOLDOWN_MS = 30_000;
const PUBLIC_BANK_TIMEOUT_MS = 30_000;
const bankRequests = new Map<string, Promise<{ value: unknown | null; fromNetwork: boolean; sha256?: string }>>();

function isBankManifest(value: unknown): value is BankManifest {
  if (!value || typeof value !== "object") return false;
  const manifest = value as Partial<BankManifestV1> & Partial<PublicQuizManifestV2>;
  if (manifest.schemaVersion === 2) return isPublicQuizManifestV2(value) || isPublicQuizBankFileV2(value);
  return manifest.schemaVersion === 1 && (Array.isArray(manifest.shards) || Array.isArray(manifest.questions));
}

function isBankShard(value: unknown): value is BankShard {
  if (!value || typeof value !== "object") return false;
  const shard = value as Partial<BankShardV1> & Partial<PublicQuizBankFileV2>;
  if (shard.schemaVersion === 2) return isPublicQuizBankFileV2(value);
  return shard.schemaVersion === 1 && Array.isArray(shard.questions);
}

interface PublicFetchOptions {
  signal?: AbortSignal;
  force?: boolean;
  cacheKey?: string;
}

/** 匿名条件读取；ETag 与内容一起存本机，304 时继续复用旧缓存。 */
function fetchPublicJson<T>(
  url: string,
  opts: PublicFetchOptions = {},
  validate?: (value: T) => boolean,
): Promise<{ value: T | null; fromNetwork: boolean; sha256?: string }> {
  const requestKey = publicQuizCacheKey({ fetch: url });
  const existing = bankRequests.get(requestKey);
  if (existing) return existing as Promise<{ value: T | null; fromNetwork: boolean; sha256?: string }>;
  if (!opts.force && Date.now() < (bankFailures.get(url) ?? 0)) {
    return Promise.resolve({ value: null, fromNetwork: false });
  }

  const task = (async () => {
    const cacheKey = opts.cacheKey ?? publicQuizCacheKey({ bank: "manifest", url });
    const cached = await readPublicQuizCache<T>(cacheKey);
    const timeout = AbortSignal.timeout(PUBLIC_BANK_TIMEOUT_MS);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    try {
      const response = await fetch(url, {
        credentials: "omit",
        cache: "no-cache",
        referrerPolicy: "no-referrer",
        signal,
        headers: cached?.etag ? { "If-None-Match": cached.etag } : undefined,
      });
      if (response.status === 304 && cached) {
        await writePublicQuizCache(cacheKey, cached.value, cached.etag ?? response.headers.get("etag") ?? undefined, cached.sha256);
        return { value: cached.value, fromNetwork: false, sha256: cached.sha256 };
      }
      if (!response.ok) {
        if (!opts.signal?.aborted) bankFailures.set(url, Date.now() + BANK_FAILURE_COOLDOWN_MS);
        return { value: null, fromNetwork: false };
      }
      const text = await response.text();
      if (text.length > 2_000_000) {
        bankFailures.set(url, Date.now() + BANK_FAILURE_COOLDOWN_MS);
        return { value: null, fromNetwork: false };
      }
      const value = JSON.parse(text) as T;
      if (validate && !validate(value)) {
        bankFailures.set(url, Date.now() + BANK_FAILURE_COOLDOWN_MS);
        return { value: null, fromNetwork: false };
      }
      const sha256 = await sha256Hex(text);
      await writePublicQuizCache(cacheKey, value, response.headers.get("etag") ?? undefined, sha256);
      return { value, fromNetwork: true, sha256 };
    } catch {
      if (!opts.signal?.aborted) bankFailures.set(url, Date.now() + BANK_FAILURE_COOLDOWN_MS);
      return { value: null, fromNetwork: false };
    }
  })();
  bankRequests.set(requestKey, task);
  void task.finally(() => {
    if (bankRequests.get(requestKey) === task) bankRequests.delete(requestKey);
  });
  return task;
}

function bankCounts(value: unknown): { questionCount?: number; wordCount?: number; updatedAt?: string } {
  if (!value || typeof value !== "object") return {};
  const bank = value as { updatedAt?: unknown; questions?: unknown; questionCount?: unknown; wordCount?: unknown };
  if (!Array.isArray(bank.questions)) return {
    updatedAt: typeof bank.updatedAt === "string" ? bank.updatedAt : undefined,
    questionCount: typeof bank.questionCount === "number" ? bank.questionCount : undefined,
    wordCount: typeof bank.wordCount === "number" ? bank.wordCount : undefined,
  };
  const approved = bank.questions.filter((item) => {
    if (!item || typeof item !== "object") return false;
    const question = item as Record<string, unknown>;
    return question.status === "approved" && typeof question.id === "string" && typeof question.word === "string";
  });
  return {
    updatedAt: typeof bank.updatedAt === "string" ? bank.updatedAt : undefined,
    questionCount: approved.length,
    wordCount: new Set(approved.map((question) => String((question as Record<string, unknown>).word).trim().toLowerCase())).size,
  };
}

/** 会话开始或手动刷新时预热官方/自定义公共源，不阻塞当前卡片。 */
export async function prefetchPublicQuizBank(
  manifestUrl: string,
  opts: PublicFetchOptions = {},
): Promise<boolean> {
  const url = normalizePublicQuizBankUrl(manifestUrl);
  if (!url) return false;
  const cacheKey = publicQuizCacheKey({ bank: "manifest", url });
  const cached = await readPublicQuizCache<BankManifest>(cacheKey);
  if (cached && !cached.stale && !opts.force) {
    publishPublicQuizBankStatus({
      url,
      state: "cached",
      checkedAt: cached.at,
      ...bankCounts(cached.value),
    });
    return true;
  }
  if (opts.force) bankFailures.delete(url);
  publishPublicQuizBankStatus({ url, state: "loading", checkedAt: cached?.at ?? null });
  const result = await fetchPublicJson<BankManifest>(url, opts, isBankManifest);
  if (opts.signal?.aborted) return false;
  if (!result.value) {
    publishPublicQuizBankStatus({
      url,
      state: cached ? "cached" : "error",
      checkedAt: cached?.at ?? null,
      ...(cached ? bankCounts(cached.value) : {}),
      error: cached ? "更新失败，继续使用本机缓存" : "公共题库暂时不可用",
    });
    return Boolean(cached);
  }
  const value = result.value;
  publishPublicQuizBankStatus({
    url,
    state: result.fromNetwork ? "ready" : "cached",
    checkedAt: Date.now(),
    ...bankCounts(value),
  });
  return true;
}

export interface PublicQuizCoverageSnapshot {
  state: "ready" | "cached" | "partial" | "error" | "off";
  schemaVersion?: 1 | 2;
  releaseId?: string;
  updatedAt?: string;
  checkedAt: number;
  questions: unknown[];
  withdrawals: PublicQuizWithdrawal[];
  integrity: "verified" | "unverified";
  error?: string;
}

/** 覆盖页显式读取：只获取当前词库涉及的分片，缓存失败时保留已有结果。 */
export async function loadPublicQuizCoverage(
  manifestUrl: string,
  words: string[],
  opts: PublicFetchOptions = {},
): Promise<PublicQuizCoverageSnapshot> {
  const url = normalizePublicQuizBankUrl(manifestUrl);
  const checkedAt = Date.now();
  if (!url) return { state: "error", checkedAt, questions: [], withdrawals: [], integrity: "unverified", error: "公共题库地址无效" };
  const manifestKey = publicQuizCacheKey({ bank: "manifest", url });
  const cached = await readPublicQuizCache<BankManifest>(manifestKey);
  let manifest = cached?.value ?? null;
  let fromCache = Boolean(cached);
  let staleError: string | undefined;
  if (!manifest || opts.force) {
    if (opts.force) bankFailures.delete(url);
    const result = await fetchPublicJson<BankManifest>(url, { ...opts, cacheKey: manifestKey }, isBankManifest);
    if (result.value) {
      manifest = result.value;
      fromCache = !result.fromNetwork;
    } else if (manifest) {
      // 强制刷新失败但本机有缓存：保留结果，同时把失败原因交给界面提示。
      staleError = "更新失败，继续使用本机缓存";
    }
  }
  if (!manifest || !isBankManifest(manifest)) {
    return {
      state: "error",
      checkedAt,
      questions: [],
      withdrawals: [],
      integrity: "unverified",
      error: cached ? "更新失败，继续使用本机缓存" : "公共题库暂时不可用",
    };
  }
  const withdrawals = [...("withdrawals" in manifest ? manifest.withdrawals : [])];
  const base = {
    schemaVersion: manifest.schemaVersion,
    ...(manifest.schemaVersion === 2 ? { releaseId: manifest.releaseId } : {}),
    updatedAt: manifest.updatedAt,
    checkedAt,
    withdrawals,
    ...(staleError ? { error: staleError } : {}),
  };
  if ("questions" in manifest && Array.isArray(manifest.questions)) {
    return { ...base, state: fromCache ? "cached" : "ready", questions: manifest.questions, integrity: manifest.schemaVersion === 2 ? "verified" : "unverified" };
  }

  const normalizedWords = [...new Set(words.map(normalizeQuizWord).filter(Boolean))];
  const files: Array<{ url: string; sha256?: string; releaseId?: string }> = [];
  if (manifest.schemaVersion === 2) {
    if (!("files" in manifest) || !isPublicQuizManifestV2(manifest)) {
      return { ...base, state: "error", questions: [], integrity: "unverified", error: "v2 分片清单缺少词索引，无法计算覆盖" };
    }
    const ids = new Set(normalizedWords.map((word) => manifest.index[word]).filter((id): id is string => Boolean(id)));
    for (const id of ids) {
      const file = manifest.files.find((item) => item.id === id);
      if (!file) return { ...base, state: "error", questions: [], integrity: "unverified", error: "v2 分片清单索引指向缺失文件，无法计算覆盖" };
      files.push({ url: file.url, sha256: file.sha256, releaseId: manifest.releaseId });
    }
  } else {
    const ids = new Set(normalizedWords.map(shardForWord));
    for (const id of ids) {
      const shard = manifest.shards.find((item) => item.id === id);
      const shardUrl = shard ? httpsUrl(shard.url, url) : null;
      if (shardUrl) files.push({ url: shardUrl });
    }
  }

  const questions: unknown[] = [];
  let missing = 0;
  let verified = manifest.schemaVersion === 2;
  for (let offset = 0; offset < files.length; offset += 6) {
    const batch = await Promise.all(files.slice(offset, offset + 6).map(async (file) => {
      const key = publicQuizCacheKey({ bank: "shard", url: file.url });
      const cachedShard = await readPublicQuizCache<BankShard>(key);
      let data = cachedShard?.value ?? null;
      const cacheValid = data && isBankShard(data)
        && (!file.releaseId || data.schemaVersion !== 2 || data.releaseId === file.releaseId)
        && (!file.sha256 || !cachedShard?.sha256 || cachedShard.sha256 === file.sha256);
      let fileVerified = Boolean(cacheValid && (!file.sha256 || cachedShard?.sha256 === file.sha256));
      if (!cacheValid) data = null;
      if (!data) {
        const result = await fetchPublicJson<BankShard>(file.url, { ...opts, cacheKey: key }, isBankShard);
        if (file.sha256 && result.sha256 && result.sha256 !== file.sha256) return { ok: false, verified: false };
        data = result.value;
        fileVerified = !file.sha256 || result.sha256 === file.sha256;
        if (data && result.fromNetwork) fromCache = false;
      }
      if (!data || !isBankShard(data)) return { ok: false, verified: false };
      if (file.releaseId && data.schemaVersion === 2 && data.releaseId !== file.releaseId) return { ok: false, verified: false };
      return { ok: true, verified: fileVerified, data };
    }));
    for (const result of batch) {
      if (!result.ok || !result.data) {
        missing += 1;
        verified = false;
        continue;
      }
      questions.push(...result.data.questions);
      if ("withdrawals" in result.data) withdrawals.push(...result.data.withdrawals);
      if (!result.verified) verified = false;
    }
  }
  return {
    ...base,
    state: missing ? "partial" : fromCache ? "cached" : "ready",
    questions,
    integrity: verified ? "verified" : "unverified",
    ...(missing ? { error: `${missing} 个分片暂不可用，缺口结论可能不完整` } : {}),
  };
}

export interface SharedQuizQuestion extends QuizQuestion {
  sharedId: string;
  version: number;
  revision?: number;
  senseId?: string;
  level: string;
  attribution: { author: string; license: "CC0-1.0" | "CC-BY-4.0" };
  updatedAt: string;
}

function httpsUrl(value: string, base?: string): string | null {
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function shardForWord(word: string): string {
  const normalized = word.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function expectationFor(entry: Entry, kind: ChoiceQuizKind) {
  const translation = firstTranslation(entry);
  const definition = firstDefinition(entry);
  return {
    word: entry.headword.trim(),
    pos: translation?.pos || definition?.pos || "",
    kind,
    translation: translation?.text,
    definition: definition?.text,
  };
}

async function sharedQuestionFromRaw(
  raw: Record<string, unknown>,
  expected: ReturnType<typeof expectationFor>,
  schemaVersion: 1 | 2,
  withdrawn: ReadonlyMap<string, number>,
  forceCorrectIndex?: number,
): Promise<SharedQuizQuestion | null> {
  if (raw.status !== "approved" || typeof raw.id !== "string") return null;
  let normalizedV2: PublicQuizQuestionV2 | null = null;
  if (schemaVersion === 2) {
    normalizedV2 = normalizePublicQuizQuestionV2(raw);
    if (!normalizedV2 || !publicQuizSenseMatchesV2(normalizedV2, { ...expected, word: expected.word })) return null;
  }
  const revision = normalizedV2?.revision ?? (typeof raw.version === "number" ? raw.version : 1);
  if (isPublicQuizWithdrawn(withdrawn, raw.id, revision)) return null; else if ((typeof raw.translation === "string" && raw.translation.trim())
    || (typeof raw.definition === "string" && raw.definition.trim())) {
    if (!quizSenseAnchorMatches({
      word: expected.word,
      pos: expected.pos,
      translation: typeof raw.translation === "string" ? raw.translation : undefined,
      definition: typeof raw.definition === "string" ? raw.definition : undefined,
    }, expected)) return null;
  }
  const question = validateQuizQuestion({ ...raw, source: "shared", sharedId: raw.id }, expected);
  if (!question || question.kind !== expected.kind || await isQuestionReported(question)) return null;
  const placed = placeCorrectOption(question, forceCorrectIndex ?? question.correctIndex);
  return {
    ...placed,
    sharedId: raw.id,
    version: revision,
    ...(normalizedV2 ? { revision: normalizedV2.revision, senseId: normalizedV2.senseId } : {}),
    level: normalizedV2?.level ?? (typeof raw.level === "string" ? raw.level : "B1"),
    attribution: normalizedV2?.attribution ?? (
      raw.attribution && typeof raw.attribution === "object"
        ? raw.attribution as SharedQuizQuestion["attribution"]
        : { author: "社区", license: "CC0-1.0" }
    ),
    updatedAt: normalizedV2?.updatedAt ?? (typeof raw.updatedAt === "string" ? raw.updatedAt : ""),
  };
}

/** 匿名读取公共 Gist 清单与按词分片；所有题目再过同一本地校验器。 */
export async function loadSharedWordQuiz(
  entry: Entry,
  kind: ChoiceQuizKind,
  manifestUrl: string,
  opts: { forceCorrectIndex?: number; waitForNetwork?: boolean; signal?: AbortSignal } = {},
): Promise<{ question: SharedQuizQuestion; fromCache: boolean } | null> {
  const url = normalizePublicQuizBankUrl(manifestUrl);
  if (!url) return null;
  const expected = expectationFor(entry, kind);
  const manifestKey = publicQuizCacheKey({ bank: "manifest", url });
  const cached = await readPublicQuizCache<BankManifest>(manifestKey);
  let manifest = cached?.value ?? null;
  let fromCache = Boolean(cached);
  if (!manifest && opts.waitForNetwork !== false) {
    const result = await fetchPublicJson<BankManifest>(url, { signal: opts.signal }, isBankManifest);
    manifest = result.value;
    fromCache = !result.fromNetwork && Boolean(manifest);
  }
  if (!manifest || !isBankManifest(manifest)) return null;
  const schemaVersion = manifest.schemaVersion;
  const withdrawn = publicQuizWithdrawalIndex("withdrawals" in manifest ? manifest.withdrawals : undefined);

  if ("questions" in manifest && Array.isArray(manifest.questions)) {
    const rawQuestions: unknown[] = manifest.questions;
    const matches = rawQuestions
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .filter((item) => item.status === "approved" && typeof item.id === "string")
      .filter((item) => typeof item.word === "string" && normalizeQuizWord(item.word) === normalizeQuizWord(expected.word))
      .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    for (const raw of matches) {
      const question = await sharedQuestionFromRaw(raw, expected, schemaVersion, withdrawn, opts.forceCorrectIndex);
      if (question) return { question, fromCache };
    }
    return null;
  }

  let shardUrl: string | null = null;
  let expectedSha256: string | undefined;
  let expectedReleaseId: string | undefined;
  if (manifest.schemaVersion === 2) {
    if (!("files" in manifest) || !isPublicQuizManifestV2(manifest)) return null;
    const fileId = manifest.index?.[normalizeQuizWord(expected.word)];
    const file = manifest.files.find((item) => item.id === fileId);
    shardUrl = file?.url ?? null;
    expectedSha256 = file?.sha256;
    expectedReleaseId = manifest.releaseId;
  } else {
    const shardId = shardForWord(expected.word);
    const shard = manifest.shards.find((item) => item.id === shardId);
    shardUrl = shard ? httpsUrl(shard.url, url) : null;
  }
  if (!shardUrl) return null;
  const shardKey = publicQuizCacheKey({ bank: "shard", url: shardUrl });
  const cachedShard = await readPublicQuizCache<BankShard>(shardKey);
  let data = cachedShard?.value ?? null;
  if (cachedShard) fromCache = true;
  const cacheMatchesRelease = !expectedReleaseId || !data || !("releaseId" in data) || data.releaseId === expectedReleaseId;
  const cacheMatchesChecksum = !expectedSha256 || !cachedShard?.sha256 || cachedShard.sha256 === expectedSha256;
  if (data && (!cacheMatchesRelease || !cacheMatchesChecksum)) data = null;
  if (!data && opts.waitForNetwork === false) {
    void fetchPublicJson<BankShard>(shardUrl, { signal: opts.signal, cacheKey: shardKey }, isBankShard);
    return null;
  }
  if (!data) {
    const result = await fetchPublicJson<BankShard>(shardUrl, { signal: opts.signal, cacheKey: shardKey }, isBankShard);
    if (expectedSha256 && result.sha256 && result.sha256 !== expectedSha256) return null;
    data = result.value;
    if (data && !result.fromNetwork) fromCache = true;
  }
  if (!data || !isBankShard(data) || !Array.isArray(data.questions)) return null;
  if (expectedReleaseId && data.schemaVersion === 2 && data.releaseId !== expectedReleaseId) return null;
  const rawQuestions: unknown[] = data.questions;
  const matches = rawQuestions
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .filter((item) => item.status === "approved" && typeof item.id === "string")
    .filter((item) => typeof item.word === "string" && normalizeQuizWord(item.word) === normalizeQuizWord(expected.word))
    .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
  for (const raw of matches) {
    const question = await sharedQuestionFromRaw(raw, expected, data.schemaVersion, withdrawn, opts.forceCorrectIndex);
    if (question) return { question, fromCache };
  }
  return null;
}

/** 个人题库只接收调用方选定的用户级题库数据；与公共题一样经过同一唯一答案与选项校验。 */
export function loadPersonalWordQuiz(
  entry: Entry,
  kinds: ChoiceQuizKind[],
  questions: PersonalQuizQuestion[] | undefined,
  opts: { forceCorrectIndex?: number } = {},
): QuizQuestion | null {
  if (!questions?.length) return null;
  const expectedKinds = choiceKindsForStage(entry, kinds);
  const matches = questions
    .filter(isPersonalQuizQuestion)
    .filter((question) => question.word.trim().toLowerCase() === entry.headword.trim().toLowerCase())
    .filter((question) => quizSenseMatches(question, entry))
    .filter((question) => expectedKinds.includes(question.kind))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  for (const item of matches) {
    const expected = expectationFor(entry, item.kind);
    const validated = validateQuizQuestion(item, expected);
    if (!validated) continue;
    return placeCorrectOption({ ...validated, source: "entry" }, opts.forceCorrectIndex ?? validated.correctIndex);
  }
  return null;
}

/** 题目供给：所选题库层 → 内置编辑题 → 已有 AI 候选 → 词条字段 → 显式授权的实时 AI。 */
export async function loadWordQuizQuestion(
  entry: Entry,
  pool: Entry[],
  kinds: ChoiceQuizKind[],
  opts: {
    aiConfig?: ChatConfig;
    aiEnabled?: boolean;
    bankUrl?: string;
    bankSource?: "public" | "personal" | "both";
    personalQuestions?: PersonalQuizQuestion[];
    /** 内置编辑题，只在所选题库层没有可用题时启用。 */
    fallbackQuestions?: PersonalQuizQuestion[];
    forceCorrectIndex?: number;
    /** 正常学习传 false：公共缓存未命中时先出本地题，后台预热下一张。 */
    waitForPublicBank?: boolean;
    /** 正常学习传 false：不在卡片路径同步调用实时 AI。 */
    allowLiveAi?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<QuizQuestion | null> {
  const sharedKinds = choiceKindsForStage(entry, kinds.length ? kinds : (["word2zh", "zh2word", "def2word", "word2def"] as ChoiceQuizKind[]));
  if (!sharedKinds.length) return null;
  if (opts.bankSource === "personal" || opts.bankSource === "both") {
    for (const kind of sharedKinds) {
      const personal = loadPersonalWordQuiz(entry, [kind], opts.personalQuestions, opts);
      if (personal) return personal;
    }
  }
  if (opts.bankUrl && opts.bankSource !== "personal") {
    for (const kind of sharedKinds) {
      const shared = await loadSharedWordQuiz(entry, kind, opts.bankUrl, {
        forceCorrectIndex: opts.forceCorrectIndex,
        waitForNetwork: opts.waitForPublicBank,
        signal: opts.signal,
      });
      if (shared) return shared.question;
    }
  }
  if (opts.fallbackQuestions) {
    for (const kind of sharedKinds) {
      const fallback = loadPersonalWordQuiz(entry, [kind], opts.fallbackQuestions, opts);
      if (fallback) return fallback;
    }
  }
  if (opts.aiEnabled && opts.aiConfig && sharedKinds.length) {
    try {
      const cached = await loadAiWordQuiz(entry, pool, sharedKinds[0], opts.aiConfig, {
        forceCorrectIndex: opts.forceCorrectIndex,
        allowNetwork: false,
        signal: opts.signal,
      });
      if (cached) return cached.question;
    } catch {
      /* AI 候选读取失败不阻塞本地题 */
    }
  }
  const entryQuestion = buildQuizQuestion(entry, pool, { kinds: sharedKinds, forceCorrectIndex: opts.forceCorrectIndex });
  if (entryQuestion) return entryQuestion;
  if (opts.aiEnabled && opts.aiConfig && sharedKinds.length && opts.allowLiveAi !== false) {
    try {
      const generated = await loadAiWordQuiz(entry, pool, sharedKinds[0], opts.aiConfig, {
        forceCorrectIndex: opts.forceCorrectIndex,
        allowNetwork: true,
        signal: opts.signal,
      });
      if (generated) return generated.question;
    } catch {
      /* AI 失败静默降级 */
    }
  }
  return null;
}

export function buildQuizContribution(
  question: QuizQuestion,
  input: { author: string; license: "CC0-1.0" | "CC-BY-4.0"; level?: string },
): string {
  const payload = {
    format: "wulonvocab-word-quiz-contribution",
    version: 1,
    question: {
      word: question.word,
      pos: question.pos,
      kind: question.kind,
      clue: question.clue ?? "",
      options: question.options,
      difficulty: question.options.filter((option) => option.role === "confusable").length === 2 ? "normal" : "easy",
      timeLimit: 15,
      level: input.level || "B1",
      attribution: { author: input.author.trim() || "匿名", license: input.license },
      status: "pending",
    },
  };
  return JSON.stringify(payload, null, 2);
}

/** 个人题库按稳定 ID 合并；同题取较新版本，删除墓碑在同步层过滤。 */
export function mergePersonalQuizQuestions(a: PersonalQuizQuestion[], b: PersonalQuizQuestion[]): PersonalQuizQuestion[] {
  const byId = new Map<string, PersonalQuizQuestion>();
  for (const raw of [...a, ...b]) {
    if (!isPersonalQuizQuestion(raw)) continue;
    const question = normalizePersonalQuizContribution(raw);
    const previous = byId.get(question.id);
    byId.set(question.id, previous ? mergePersonalQuizContributionData(previous, question) : question);
  }
  return [...byId.values()].sort((x, y) => y.updatedAt - x.updatedAt || x.id.localeCompare(y.id)).slice(0, 5000);
}

/** 将个人题打包成可匿名读取的单文件公共题库，不改变个人题的 ID 与内容。 */
export function buildPublicQuizBankFile(
  questions: PersonalQuizQuestion[],
  attribution: PublicQuizAttribution = { author: "社区", license: "CC0-1.0" },
  opts: { previousReleaseId?: string; entries?: Entry[] } = {},
): PublicQuizBankFileV2 {
  const updatedAt = new Date().toISOString();
  const entryByWord = new Map((opts.entries ?? []).map((entry) => [normalizeQuizWord(entry.headword), entry]));
  return {
    format: "wulonvocab-public-quiz-bank",
    schemaVersion: 2,
    releaseId: `release-${crypto.randomUUID()}`,
    ...(opts.previousReleaseId ? { previousReleaseId: opts.previousReleaseId } : {}),
    updatedAt,
    withdrawals: [],
    questions: questions
      .filter((question) => normalizePersonalQuizContribution(question).contribution?.status !== "stopped")
      .map((question) => {
      const entry = entryByWord.get(normalizeQuizWord(question.word));
      const correctText = question.options.find((option) => option.correct)?.text;
      const anchor = entry ? quizSenseAnchorOf(entry) : {
        word: question.word,
        pos: question.pos,
        translation: question.translation || (question.kind === "zh2word" ? question.clue : question.kind === "word2zh" ? correctText : undefined),
        definition: question.definition || (question.kind === "def2word" ? question.clue : question.kind === "word2def" ? correctText : undefined),
      };
      return buildPublicQuizQuestionV2(question, anchor, { ...attribution, author: attribution.author.trim() || "匿名" });
    }),
  };
}

export function buildQuizReport(question: QuizQuestion, reason: string): string {
  return JSON.stringify({
    format: "wulonvocab-word-quiz-report",
    version: 1,
    questionId: question.sharedId ?? null,
    word: question.word,
    kind: question.kind,
    reason: reason.trim(),
  }, null, 2);
}
