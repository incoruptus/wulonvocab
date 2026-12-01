import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_QUIZ_FORMAT = "wulonvocab-public-quiz-bank";
export const PUBLIC_QUIZ_SCHEMA_VERSION = 2;
export const DEFAULT_SHARD_COUNT = 64;
const KINDS = new Set(["word2def", "def2word", "zh2word", "word2zh"]);
const QUESTION_KEYS = new Set([
  "id", "word", "pos", "kind", "options", "correctIndex", "hideWord", "clue", "source",
  "senseId", "revision", "status", "level", "attribution", "updatedAt", "translation", "definition",
]);
const OPTION_KEYS = new Set(["text", "correct", "role", "note"]);
const ATTRIBUTION_KEYS = new Set(["author", "license", "displayName", "githubLogin", "githubId"]);
const WITHDRAWAL_KEYS = new Set(["id", "revision", "at", "reason"]);
const BANK_KEYS = new Set(["format", "schemaVersion", "releaseId", "previousReleaseId", "updatedAt", "withdrawals", "questions"]);
const MANIFEST_KEYS = new Set(["format", "schemaVersion", "releaseId", "previousReleaseId", "updatedAt", "files", "index", "withdrawals", "questionCount", "wordCount"]);
const FILE_KEYS = new Set(["id", "url", "sha256", "questionCount", "wordCount"]);

const isRecord = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value) => typeof value === "string" ? value.trim() : "";
const isDate = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isRevision = (value) => Number.isInteger(value) && value >= 1;
const isReleaseId = (value) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(text(value));
const isFileId = (value) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(text(value));

export function normalizeQuizWord(value) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeQuizPos(value) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/[^a-z]/g, "");
}

function normalizeSenseText(value) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

function stableHash(value) {
  let first = 2166136261;
  let second = 2246822507;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489909);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

export function quizSenseId(anchor) {
  const key = [normalizeQuizWord(anchor.word), normalizeQuizPos(anchor.pos), normalizeSenseText(anchor.translation), normalizeSenseText(anchor.definition)].join("\u001f");
  return `sense-v1-${stableHash(key)}`;
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function sha256Hex(value) {
  return createHash("sha256").update(String(value), "utf8").digest("hex");
}

function unknownKeys(value, allowed, prefix, errors) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) errors.push(`${prefix}.${key} 不是允许的公共字段`);
  }
}

function normalizeAttribution(value, prefix, errors) {
  if (!isRecord(value)) {
    errors.push(`${prefix} 必须是对象`);
    return null;
  }
  unknownKeys(value, ATTRIBUTION_KEYS, prefix, errors);
  const author = text(value.author);
  const license = value.license;
  const displayName = value.displayName === undefined ? undefined : text(value.displayName);
  const githubLogin = value.githubLogin === undefined ? undefined : text(value.githubLogin);
  const githubId = value.githubId === undefined ? undefined : text(value.githubId);
  if (!author || author.length > 120) errors.push(`${prefix}.author 必须为 1 到 120 字`);
  if (license !== "CC0-1.0" && license !== "CC-BY-4.0") errors.push(`${prefix}.license 不支持`);
  if (displayName !== undefined && displayName.length > 80) errors.push(`${prefix}.displayName 过长`);
  if (githubLogin !== undefined && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(githubLogin)) errors.push(`${prefix}.githubLogin 不是有效 GitHub 登录名`);
  if (githubId !== undefined && !/^\d+$/.test(githubId)) errors.push(`${prefix}.githubId 必须是 GitHub 数字 ID`);
  if (errors.some((error) => error.startsWith(prefix))) return null;
  return {
    author,
    license,
    ...(displayName ? { displayName } : {}),
    ...(githubLogin ? { githubLogin } : {}),
    ...(githubId ? { githubId } : {}),
  };
}

function normalizeWithdrawal(value, prefix, errors) {
  if (!isRecord(value)) {
    errors.push(`${prefix} 必须是对象`);
    return null;
  }
  unknownKeys(value, WITHDRAWAL_KEYS, prefix, errors);
  const id = text(value.id);
  const revision = value.revision;
  const at = value.at;
  const reason = value.reason === undefined ? undefined : text(value.reason);
  if (value.reason !== undefined && typeof value.reason !== "string") errors.push(`${prefix}.reason 必须是字符串`);
  if (!id || id.length > 200) errors.push(`${prefix}.id 无效`);
  if (!isRevision(revision)) errors.push(`${prefix}.revision 必须是正整数`);
  if (!isDate(at)) errors.push(`${prefix}.at 必须是有效时间`);
  if (reason !== undefined && reason.length > 500) errors.push(`${prefix}.reason 过长`);
  if (errors.some((error) => error.startsWith(prefix))) return null;
  return { id, revision, at, ...(reason ? { reason } : {}) };
}

function normalizeQuestion(value, prefix, errors) {
  if (!isRecord(value)) {
    errors.push(`${prefix} 必须是对象`);
    return null;
  }
  unknownKeys(value, QUESTION_KEYS, prefix, errors);
  const before = errors.length;
  const id = text(value.id);
  const word = text(value.word);
  const pos = text(value.pos);
  const kind = value.kind;
  const revision = value.revision;
  const status = value.status;
  const level = text(value.level);
  const updatedAt = value.updatedAt;
  const translation = value.translation === undefined ? undefined : String(value.translation).trim();
  const definition = value.definition === undefined ? undefined : String(value.definition).trim();
  const clue = value.clue === undefined ? undefined : String(value.clue).trim();
  const senseId = text(value.senseId);
  if (value.translation !== undefined && typeof value.translation !== "string") errors.push(`${prefix}.translation 必须是字符串`);
  if (value.definition !== undefined && typeof value.definition !== "string") errors.push(`${prefix}.definition 必须是字符串`);
  if (value.clue !== undefined && typeof value.clue !== "string") errors.push(`${prefix}.clue 必须是字符串`);
  if (!id || id.length > 200) errors.push(`${prefix}.id 无效`);
  if (!word || word.length > 100) errors.push(`${prefix}.word 无效`);
  if (!pos || pos.length > 40) errors.push(`${prefix}.pos 无效`);
  if (!KINDS.has(kind)) errors.push(`${prefix}.kind 不支持`);
  if (!isRevision(revision)) errors.push(`${prefix}.revision 必须是正整数`);
  if (status !== "approved" && status !== "withdrawn") errors.push(`${prefix}.status 不支持`);
  if (!level || level.length > 40) errors.push(`${prefix}.level 无效`);
  if (!isDate(updatedAt)) errors.push(`${prefix}.updatedAt 必须是有效时间`);
  if (translation !== undefined && translation.length > 2000) errors.push(`${prefix}.translation 过长`);
  if (definition !== undefined && definition.length > 2000) errors.push(`${prefix}.definition 过长`);
  if (!normalizeSenseText(translation) && !normalizeSenseText(definition)) errors.push(`${prefix} 必须保留至少一个义项快照`);
  const expectedSenseId = quizSenseId({ word, pos, translation, definition });
  if (senseId !== expectedSenseId) errors.push(`${prefix}.senseId 与义项快照不一致`);
  if (clue !== undefined && clue.length > 1000) errors.push(`${prefix}.clue 过长`);
  if (value.source !== undefined && value.source !== "ai" && value.source !== "shared") errors.push(`${prefix}.source 不支持`);

  const options = [];
  if (!Array.isArray(value.options) || value.options.length !== 4) {
    errors.push(`${prefix}.options 必须恰好四项`);
  } else {
    value.options.forEach((option, index) => {
      const optionPrefix = `${prefix}.options[${index}]`;
      if (!isRecord(option)) {
        errors.push(`${optionPrefix} 必须是对象`);
        return;
      }
      unknownKeys(option, OPTION_KEYS, optionPrefix, errors);
      const optionText = text(option.text);
      const role = option.role;
      const note = option.note === undefined ? undefined : text(option.note);
      if (option.note !== undefined && typeof option.note !== "string") errors.push(`${optionPrefix}.note 必须是字符串`);
      if (!optionText || optionText.length > 300) errors.push(`${optionPrefix}.text 无效`);
      if (typeof option.correct !== "boolean") errors.push(`${optionPrefix}.correct 必须是布尔值`);
      if (role !== "correct" && role !== "confusable" && role !== "contrast") errors.push(`${optionPrefix}.role 不支持`);
      if (role === "confusable" && (!note || note.length > 500)) errors.push(`${optionPrefix}.note 必须说明易混差异`);
      if (note !== undefined && note.length > 500) errors.push(`${optionPrefix}.note 过长`);
      options.push({ text: optionText, correct: option.correct, role, ...(note ? { note } : {}) });
    });
  }
  if (options.length === 4) {
    const normalizedOptions = options.map((option) => normalizeSenseText(option.text));
    if (new Set(normalizedOptions).size !== 4) errors.push(`${prefix}.options 不能有重复文本`);
    const correctCount = options.filter((option) => option.correct).length;
    const confusableCount = options.filter((option) => option.role === "confusable").length;
    if (correctCount !== 1) errors.push(`${prefix}.options 必须恰好一个正确答案`);
    if (confusableCount < 1 || confusableCount > 2) errors.push(`${prefix}.options 必须有一到两个易混项`);
    if (options.some((option) => option.correct && option.role !== "correct")) errors.push(`${prefix} 的正确选项角色不正确`);
    const correctIndex = options.findIndex((option) => option.correct);
    if (value.correctIndex !== correctIndex) errors.push(`${prefix}.correctIndex 与正确选项不一致`);
    const correct = options[correctIndex]?.text ?? "";
    if (kind === "def2word" || kind === "zh2word") {
      if (normalizeSenseText(correct) !== normalizeQuizWord(word)) errors.push(`${prefix} 的正确答案必须是词头`);
    } else if (kind === "word2zh") {
      if (!translation || normalizeSenseText(correct) !== normalizeSenseText(translation)) errors.push(`${prefix} 的正确答案必须匹配中文义项`);
    } else if (kind === "word2def" && normalizeSenseText(correct) === normalizeQuizWord(word)) {
      errors.push(`${prefix} 的英文释义不能只是词头`);
    }
    if (kind === "def2word" && !clue) errors.push(`${prefix}.clue 不能为空`);
    if (kind === "zh2word" && (!translation || normalizeSenseText(clue) !== normalizeSenseText(translation))) errors.push(`${prefix}.clue 必须匹配中文义项`);
  }
  const expectedHideWord = kind === "def2word" || kind === "zh2word";
  if (value.hideWord !== expectedHideWord) errors.push(`${prefix}.hideWord 与子型不一致`);
  const attribution = normalizeAttribution(value.attribution, `${prefix}.attribution`, errors);
  if (errors.length !== before) return null;
  return {
    id,
    word,
    pos,
    kind,
    options,
    correctIndex: value.correctIndex,
    hideWord: value.hideWord,
    ...(clue ? { clue } : {}),
    ...(value.source ? { source: value.source } : {}),
    senseId,
    revision,
    status,
    level,
    attribution,
    updatedAt,
    ...(translation ? { translation } : {}),
    ...(definition ? { definition } : {}),
  };
}

export function normalizePublicQuizBank(value) {
  const errors = [];
  if (!isRecord(value)) return { value: null, errors: ["题库文件必须是对象"] };
  unknownKeys(value, BANK_KEYS, "bank", errors);
  if (value.format !== PUBLIC_QUIZ_FORMAT) errors.push("bank.format 不正确");
  if (value.schemaVersion !== PUBLIC_QUIZ_SCHEMA_VERSION) errors.push("bank.schemaVersion 必须是 2");
  const releaseId = text(value.releaseId);
  const previousReleaseId = value.previousReleaseId === undefined ? undefined : text(value.previousReleaseId);
  const updatedAt = value.updatedAt;
  if (!isReleaseId(releaseId)) errors.push("bank.releaseId 只能包含字母、数字、点、下划线和连字符");
  if (previousReleaseId !== undefined && (!isReleaseId(previousReleaseId) || previousReleaseId === releaseId)) errors.push("bank.previousReleaseId 无效或指向当前版本");
  if (!isDate(updatedAt)) errors.push("bank.updatedAt 必须是有效时间");
  const withdrawals = Array.isArray(value.withdrawals)
    ? value.withdrawals.map((item, index) => normalizeWithdrawal(item, `bank.withdrawals[${index}]`, errors)).filter(Boolean)
    : [];
  if (!Array.isArray(value.withdrawals)) errors.push("bank.withdrawals 必须是数组");
  const questions = Array.isArray(value.questions)
    ? value.questions.map((item, index) => normalizeQuestion(item, `bank.questions[${index}]`, errors)).filter(Boolean)
    : [];
  if (!Array.isArray(value.questions)) errors.push("bank.questions 必须是数组");
  const ids = new Set();
  for (const question of questions) {
    if (ids.has(question.id)) errors.push(`题目 ID 重复：${question.id}`);
    ids.add(question.id);
  }
  if (errors.length) return { value: null, errors };
  return { value: { format: PUBLIC_QUIZ_FORMAT, schemaVersion: 2, releaseId, ...(previousReleaseId ? { previousReleaseId } : {}), updatedAt, withdrawals, questions }, errors: [] };
}

export function mergeWithdrawals(...groups) {
  const byId = new Map();
  for (const group of groups) {
    for (const item of group ?? []) {
      const previous = byId.get(item.id);
      if (!previous || item.revision > previous.revision || (item.revision === previous.revision && String(item.at).localeCompare(String(previous.at)) > 0)) {
        byId.set(item.id, { id: item.id, revision: item.revision, at: item.at, ...(item.reason ? { reason: item.reason } : {}) });
      }
    }
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

export function selectApprovedQuestions(questions, withdrawals) {
  const withdrawn = new Map(withdrawals.map((item) => [item.id, item.revision]));
  const byKey = new Map();
  for (const question of questions) {
    if (question.status !== "approved" || question.revision <= (withdrawn.get(question.id) ?? 0)) continue;
    const key = [normalizeQuizWord(question.word), normalizeQuizPos(question.pos), question.senseId, question.kind].join("\u001f");
    const previous = byKey.get(key);
    if (!previous || question.revision > previous.revision) byKey.set(key, question);
  }
  return [...byKey.values()].sort((left, right) => {
    const a = [normalizeQuizWord(left.word), normalizeQuizPos(left.pos), left.senseId, left.kind, left.id].join("\u001f");
    const b = [normalizeQuizWord(right.word), normalizeQuizPos(right.pos), right.senseId, right.kind, right.id].join("\u001f");
    return a.localeCompare(b);
  });
}

function shardForWord(word, shardCount) {
  const normalized = normalizeQuizWord(word);
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % shardCount;
}

function normalizeBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("baseUrl 必须是有效 HTTPS 地址"); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("baseUrl 必须是匿名 HTTPS 地址，且不能带查询参数或片段");
  return url.toString().replace(/\/$/, "");
}

function releaseBaseUrl(baseUrl, releaseId) {
  return `${normalizeBaseUrl(baseUrl)}/releases/${encodeURIComponent(releaseId)}`;
}

function shardFileName(id) {
  return `shard-${id}.json`;
}

export async function buildPublicQuizRelease(input, options = {}) {
  const normalized = normalizePublicQuizBank(input);
  if (!normalized.value) throw new Error(`公共题库校验失败：\n${normalized.errors.join("\n")}`);
  const bank = normalized.value;
  const releaseId = text(options.releaseId) || bank.releaseId;
  if (!isReleaseId(releaseId)) throw new Error("releaseId 无效");
  const shardCount = options.shardCount ?? DEFAULT_SHARD_COUNT;
  if (!Number.isInteger(shardCount) || shardCount < 1 || shardCount > 256) throw new Error("shardCount 必须是 1 到 256 的整数");
  const updatedAt = options.now ?? new Date().toISOString();
  if (!isDate(updatedAt)) throw new Error("now 必须是有效时间");
  const previousReleaseId = text(options.previousReleaseId) || bank.previousReleaseId;
  if (previousReleaseId && (!isReleaseId(previousReleaseId) || previousReleaseId === releaseId)) throw new Error("previousReleaseId 无效或指向当前版本");
  const extraWithdrawals = options.withdrawals ?? [];
  if (!Array.isArray(extraWithdrawals)) throw new Error("withdrawals 必须是数组");
  const withdrawalErrors = [];
  const normalizedExtraWithdrawals = extraWithdrawals
    .map((item, index) => normalizeWithdrawal(item, `withdrawals[${index}]`, withdrawalErrors))
    .filter(Boolean);
  if (withdrawalErrors.length) throw new Error(`撤回记录校验失败：\n${withdrawalErrors.join("\n")}`);
  const withdrawals = mergeWithdrawals(bank.withdrawals, normalizedExtraWithdrawals);
  const revisionsByKey = new Map();
  for (const question of bank.questions) {
    const key = [normalizeQuizWord(question.word), normalizeQuizPos(question.pos), question.senseId, question.kind].join("\u001f");
    const previous = revisionsByKey.get(key);
    if (previous && previous.revision === question.revision) throw new Error(`同一覆盖键存在同 revision 的多道题：${question.id}`);
    if (!previous || question.revision > previous.revision) revisionsByKey.set(key, question);
  }
  const questions = selectApprovedQuestions(bank.questions, withdrawals);
  const width = Math.max(2, String(shardCount - 1).length);
  const groups = new Map();
  const index = {};
  for (const question of questions) {
    const slot = shardForWord(question.word, shardCount);
    const id = String(slot).padStart(width, "0");
    const list = groups.get(id) ?? [];
    list.push(question);
    groups.set(id, list);
    index[normalizeQuizWord(question.word)] = id;
  }
  const base = releaseBaseUrl(options.baseUrl, releaseId);
  const files = [];
  const outputs = [];
  for (const [id, list] of [...groups.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const value = {
      format: PUBLIC_QUIZ_FORMAT,
      schemaVersion: 2,
      releaseId,
      previousReleaseId,
      updatedAt,
      withdrawals: [],
      questions: list,
    };
    if (!previousReleaseId) delete value.previousReleaseId;
    const fileText = serializeJson(value);
    const url = `${base}/${shardFileName(id)}`;
    const sha256 = sha256Hex(fileText);
    const wordCount = new Set(list.map((question) => normalizeQuizWord(question.word))).size;
    files.push({ id, url, sha256, questionCount: list.length, wordCount });
    outputs.push({ relativePath: `releases/${releaseId}/${shardFileName(id)}`, text: fileText });
  }
  const manifest = {
    format: PUBLIC_QUIZ_FORMAT,
    schemaVersion: 2,
    releaseId,
    ...(previousReleaseId ? { previousReleaseId } : {}),
    updatedAt,
    files,
    index: Object.fromEntries(Object.entries(index).sort(([left], [right]) => left.localeCompare(right))),
    withdrawals,
    questionCount: questions.length,
    wordCount: Object.keys(index).length,
  };
  const manifestText = serializeJson(manifest);
  const manifestUrl = `${base}/manifest.json`;
  const latest = {
    format: PUBLIC_QUIZ_FORMAT,
    schemaVersion: 2,
    releaseId,
    manifestUrl,
    manifestSha256: sha256Hex(manifestText),
    updatedAt,
  };
  outputs.push({ relativePath: `releases/${releaseId}/manifest.json`, text: manifestText });
  outputs.push({ relativePath: "latest.json", text: serializeJson(latest) });
  return { manifest, files, latest, outputs, questionCount: questions.length, wordCount: Object.keys(index).length };
}

function normalizeManifest(value) {
  const errors = [];
  if (!isRecord(value)) return { value: null, errors: ["manifest 必须是对象"] };
  unknownKeys(value, MANIFEST_KEYS, "manifest", errors);
  if (value.format !== PUBLIC_QUIZ_FORMAT || value.schemaVersion !== 2) errors.push("manifest 格式或版本不正确");
  const releaseId = text(value.releaseId);
  const previousReleaseId = value.previousReleaseId === undefined ? undefined : text(value.previousReleaseId);
  if (!isReleaseId(releaseId)) errors.push("manifest.releaseId 无效");
  if (previousReleaseId !== undefined && (!isReleaseId(previousReleaseId) || previousReleaseId === releaseId)) errors.push("manifest.previousReleaseId 无效或指向当前版本");
  if (!isDate(value.updatedAt)) errors.push("manifest.updatedAt 无效");
  const withdrawals = Array.isArray(value.withdrawals)
    ? value.withdrawals.map((item, index) => normalizeWithdrawal(item, `manifest.withdrawals[${index}]`, errors)).filter(Boolean)
    : [];
  if (!Array.isArray(value.withdrawals)) errors.push("manifest.withdrawals 必须是数组");
  const withdrawalIds = new Set();
  for (const withdrawal of withdrawals) {
    if (withdrawalIds.has(withdrawal.id)) errors.push(`manifest.withdrawals 存在重复 ID：${withdrawal.id}`);
    withdrawalIds.add(withdrawal.id);
  }
  const files = [];
  const fileIds = new Set();
  if (!Array.isArray(value.files)) {
    errors.push("manifest.files 必须是数组");
  } else {
    value.files.forEach((file, fileIndex) => {
      const prefix = `manifest.files[${fileIndex}]`;
      if (!isRecord(file)) { errors.push(`${prefix} 必须是对象`); return; }
      unknownKeys(file, FILE_KEYS, prefix, errors);
      const id = text(file.id);
      let https = false;
      try { const url = new URL(file.url); https = url.protocol === "https:" && !url.username && !url.password; } catch { /* invalid */ }
      if (!isFileId(id) || fileIds.has(id)) errors.push(`${prefix}.id 无效或重复`);
      if (!https) errors.push(`${prefix}.url 必须是匿名 HTTPS 地址`);
      if (!/^[a-f0-9]{64}$/.test(file.sha256)) errors.push(`${prefix}.sha256 无效`);
      if (!isCount(file.questionCount) || !isCount(file.wordCount)) errors.push(`${prefix} 的计数无效`);
      if (isFileId(id) && !fileIds.has(id)) fileIds.add(id);
      files.push({ id, url: file.url, sha256: file.sha256, questionCount: file.questionCount, wordCount: file.wordCount });
    });
  }
  const index = {};
  if (!isRecord(value.index)) {
    errors.push("manifest.index 必须是对象");
  } else {
    for (const [word, id] of Object.entries(value.index)) {
      if (word !== normalizeQuizWord(word) || !fileIds.has(id)) errors.push(`manifest.index[${word}] 指向无效文件`);
      index[word] = id;
    }
  }
  if (!isCount(value.questionCount) || !isCount(value.wordCount)) errors.push("manifest 的计数无效");
  if (isCount(value.questionCount) && files.every((file) => isCount(file.questionCount)) && value.questionCount !== files.reduce((sum, file) => sum + file.questionCount, 0)) errors.push("manifest.questionCount 与文件计数不一致");
  if (isCount(value.wordCount) && value.wordCount !== Object.keys(index).length) errors.push("manifest.wordCount 与 index 不一致");
  if (errors.length) return { value: null, errors };
  return { value: { format: PUBLIC_QUIZ_FORMAT, schemaVersion: 2, releaseId, ...(previousReleaseId ? { previousReleaseId } : {}), updatedAt: value.updatedAt, files, index, withdrawals, questionCount: value.questionCount, wordCount: value.wordCount }, errors: [] };
}

export async function verifyPublicQuizRelease(manifestValue, fileValues) {
  const normalized = normalizeManifest(manifestValue);
  if (!normalized.value) return { ok: false, errors: normalized.errors };
  const manifest = normalized.value;
  const errors = [];
  const byId = new Map();
  for (const file of fileValues ?? []) {
    if (!isRecord(file) || byId.has(file.id)) {
      errors.push("待验证文件缺少 ID 或 ID 重复");
      continue;
    }
    byId.set(file.id, file);
  }
  const expectedIds = new Set(manifest.files.map((file) => file.id));
  for (const id of byId.keys()) if (!expectedIds.has(id)) errors.push(`存在清单外的文件：${id}`);
  const withdrawn = new Map(manifest.withdrawals.map((item) => [item.id, item.revision]));
  const questionIds = new Set();
  const coverageKeys = new Set();
  let verifiedQuestions = 0;
  const verifiedWords = new Set();
  for (const file of manifest.files) {
    const supplied = byId.get(file.id);
    if (!supplied) { errors.push(`缺少文件：${file.id}`); continue; }
    const fileText = supplied.text ?? serializeJson(supplied.value);
    if (sha256Hex(fileText) !== file.sha256) errors.push(`${file.id} SHA-256 不匹配`);
    let fileValue = supplied.value;
    if (supplied.text !== undefined) {
      let parsed;
      try { parsed = JSON.parse(supplied.text); } catch { errors.push(`${file.id} 不是有效 JSON`); continue; }
      if (fileValue !== undefined && canonicalJson(fileValue) !== canonicalJson(parsed)) {
        errors.push(`${file.id} 的文本与解析对象不一致`);
        continue;
      }
      fileValue = parsed;
    }
    const bank = normalizePublicQuizBank(fileValue);
    if (!bank.value) { errors.push(...bank.errors.map((error) => `${file.id}：${error}`)); continue; }
    if (bank.value.releaseId !== manifest.releaseId) errors.push(`${file.id} releaseId 不匹配`);
    if (bank.value.withdrawals.length) errors.push(`${file.id} 的撤回记录必须集中在 manifest`);
    const words = new Set();
    for (const question of bank.value.questions) {
      if (question.status !== "approved") errors.push(`${file.id} 包含未审核题目：${question.id}`);
      if (question.revision <= (withdrawn.get(question.id) ?? 0)) errors.push(`${file.id} 包含已撤回题目：${question.id}`);
      if (questionIds.has(question.id)) errors.push(`题目 ID 跨分片重复：${question.id}`);
      questionIds.add(question.id);
      const coverageKey = [normalizeQuizWord(question.word), normalizeQuizPos(question.pos), question.senseId, question.kind].join("\u001f");
      if (coverageKeys.has(coverageKey)) errors.push(`覆盖键重复：${question.id}`);
      coverageKeys.add(coverageKey);
      const word = normalizeQuizWord(question.word);
      if (manifest.index[word] !== file.id) errors.push(`${word} 的 index 未指向 ${file.id}`);
      words.add(word);
      verifiedWords.add(word);
      verifiedQuestions += 1;
    }
    if (bank.value.questions.length !== file.questionCount) errors.push(`${file.id} questionCount 不匹配`);
    if (words.size !== file.wordCount) errors.push(`${file.id} wordCount 不匹配`);
  }
  if (verifiedQuestions !== manifest.questionCount) errors.push("manifest.questionCount 与实际题目数不一致");
  if (verifiedWords.size !== manifest.wordCount) errors.push("manifest.wordCount 与实际词数不一致");
  return { ok: errors.length === 0, errors, manifest, questionCount: verifiedQuestions, wordCount: verifiedWords.size };
}

export function buildLatestPointer(manifest, baseUrl, now = manifest.updatedAt, manifestText = serializeJson(manifest)) {
  if (!isDate(now)) throw new Error("now 必须是有效时间");
  const manifestUrl = `${releaseBaseUrl(baseUrl, manifest.releaseId)}/manifest.json`;
  return {
    format: PUBLIC_QUIZ_FORMAT,
    schemaVersion: 2,
    releaseId: manifest.releaseId,
    manifestUrl,
    manifestSha256: sha256Hex(manifestText),
    updatedAt: now,
  };
}

export const publicQuizV2JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:wulonvocab:public-quiz-bank:v2",
  title: "WulonVocab public quiz bank v2",
  type: "object",
  additionalProperties: false,
  required: ["format", "schemaVersion", "releaseId", "updatedAt", "withdrawals", "questions"],
  properties: {
    format: { const: PUBLIC_QUIZ_FORMAT },
    schemaVersion: { const: 2 },
    releaseId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
    previousReleaseId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
    updatedAt: { type: "string", format: "date-time" },
    withdrawals: { type: "array", items: { $ref: "#/$defs/withdrawal" } },
    questions: { type: "array", items: { $ref: "#/$defs/question" } },
  },
  $defs: {
    attribution: {
      type: "object", additionalProperties: false,
      required: ["author", "license"],
      properties: {
        author: { type: "string", minLength: 1, maxLength: 120 },
        license: { enum: ["CC0-1.0", "CC-BY-4.0"] },
        displayName: { type: "string", maxLength: 80 },
        githubLogin: { type: "string", pattern: "^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$" },
        githubId: { type: "string", pattern: "^\\d+$" },
      },
    },
    option: {
      type: "object", additionalProperties: false,
      required: ["text", "correct", "role"],
      properties: {
        text: { type: "string", minLength: 1, maxLength: 300 },
        correct: { type: "boolean" },
        role: { enum: ["correct", "confusable", "contrast"] },
        note: { type: "string", minLength: 1, maxLength: 500 },
      },
      allOf: [{ if: { properties: { role: { const: "confusable" } }, required: ["role"] }, then: { required: ["note"] } }],
    },
    question: {
      type: "object", additionalProperties: false,
      required: ["id", "word", "pos", "kind", "options", "correctIndex", "hideWord", "senseId", "revision", "status", "level", "attribution", "updatedAt"],
      properties: {
        id: { type: "string", minLength: 1, maxLength: 200 },
        word: { type: "string", minLength: 1, maxLength: 100 },
        pos: { type: "string", minLength: 1, maxLength: 40 },
        kind: { enum: [...KINDS] },
        options: {
          type: "array", minItems: 4, maxItems: 4, items: { $ref: "#/$defs/option" },
          allOf: [
            { contains: { properties: { correct: { const: true } }, required: ["correct"] }, minContains: 1, maxContains: 1 },
            { contains: { properties: { role: { const: "confusable" } }, required: ["role"] }, minContains: 1, maxContains: 2 },
          ],
        },
        correctIndex: { type: "integer", minimum: 0, maximum: 3 },
        hideWord: { type: "boolean" },
        clue: { type: "string", maxLength: 1000 },
        source: { enum: ["ai", "shared"] },
        senseId: { type: "string", pattern: "^sense-v1-[a-f0-9]{16}$" },
        revision: { type: "integer", minimum: 1 },
        status: { enum: ["approved", "withdrawn"] },
        level: { type: "string", minLength: 1, maxLength: 40 },
        attribution: { $ref: "#/$defs/attribution" },
        updatedAt: { type: "string", format: "date-time" },
        translation: { type: "string", maxLength: 2000 },
        definition: { type: "string", maxLength: 2000 },
      },
      anyOf: [{ required: ["translation"], properties: { translation: { minLength: 1 } } }, { required: ["definition"], properties: { definition: { minLength: 1 } } }],
    },
    withdrawal: {
      type: "object", additionalProperties: false,
      required: ["id", "revision", "at"],
      properties: {
        id: { type: "string", minLength: 1, maxLength: 200 },
        revision: { type: "integer", minimum: 1 },
        at: { type: "string", format: "date-time" },
        reason: { type: "string", maxLength: 500 },
      },
    },
    releaseFile: {
      type: "object", additionalProperties: false,
      required: ["id", "url", "sha256", "questionCount", "wordCount"],
      properties: {
        id: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$" },
        url: { type: "string", format: "uri", pattern: "^https://" },
        sha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
        questionCount: { type: "integer", minimum: 0 },
        wordCount: { type: "integer", minimum: 0 },
      },
    },
    manifest: {
      type: "object", additionalProperties: false,
      required: ["format", "schemaVersion", "releaseId", "updatedAt", "files", "index", "withdrawals", "questionCount", "wordCount"],
      properties: {
        format: { const: PUBLIC_QUIZ_FORMAT },
        schemaVersion: { const: 2 },
        releaseId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
        previousReleaseId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$" },
        updatedAt: { type: "string", format: "date-time" },
        files: { type: "array", items: { $ref: "#/$defs/releaseFile" } },
        index: { type: "object", additionalProperties: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$" } },
        withdrawals: { type: "array", items: { $ref: "#/$defs/withdrawal" } },
        questionCount: { type: "integer", minimum: 0 },
        wordCount: { type: "integer", minimum: 0 },
      },
    },
  },
};

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) { args._.push(token); continue; }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) args[key] = true;
    else { args[key] = next; index += 1; }
  }
  return args;
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function writeAtomic(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, value, "utf8");
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function writeRelease(outputDir, release) {
  await mkdir(path.join(outputDir, "releases"), { recursive: true });
  const releaseDir = path.join(outputDir, "releases", release.manifest.releaseId);
  const temporaryRoot = await mkdtemp(path.join(outputDir, ".public-quiz-release-"));
  try {
    for (const output of release.outputs.filter((item) => item.relativePath.startsWith(`releases/${release.manifest.releaseId}/`))) {
      await writeFile(path.join(temporaryRoot, path.basename(output.relativePath)), output.text, "utf8");
    }
    const files = await Promise.all(release.files.map(async (file) => ({ id: file.id, value: await readJson(path.join(temporaryRoot, shardFileName(file.id))) })));
    const manifest = await readJson(path.join(temporaryRoot, "manifest.json"));
    const verified = await verifyPublicQuizRelease(manifest, files);
    if (!verified.ok) throw new Error(`发布产物自检失败：\n${verified.errors.join("\n")}`);
    try {
      await rename(temporaryRoot, releaseDir);
    } catch (error) {
      if (error?.code === "EEXIST" || error?.code === "ENOTEMPTY" || error?.code === "EPERM") throw new Error(`不可变版本已存在：${release.manifest.releaseId}`);
      throw error;
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
  await writeAtomic(path.join(outputDir, "latest.json"), release.outputs.find((item) => item.relativePath === "latest.json").text);
}

async function readReleaseFiles(manifestPath, manifest) {
  const normalized = normalizeManifest(manifest);
  if (!normalized.value) throw new Error(`manifest 校验失败：\n${normalized.errors.join("\n")}`);
  const directory = path.dirname(manifestPath);
  return Promise.all(normalized.value.files.map(async (file) => {
    const filePath = path.join(directory, shardFileName(file.id));
    const fileText = await readFile(filePath, "utf8");
    return { id: file.id, text: fileText, value: JSON.parse(fileText) };
  }));
}

async function runCli(argv) {
  const args = parseArgs(argv);
  const command = args._[0];
  if (command === "schema") {
    const output = args.output ?? "public-quiz/schema/v2.schema.json";
    await writeAtomic(output, serializeJson(publicQuizV2JsonSchema));
    console.log(`已写入 ${output}`);
    return;
  }
  if (command === "build") {
    if (!args.input || !args.output || !args["base-url"]) throw new Error("用法：build --input <bank.json> --output <dir> --base-url <https://...>");
    const input = await readJson(args.input);
    const extraWithdrawals = args.withdrawals ? await readJson(args.withdrawals) : [];
    if (!Array.isArray(extraWithdrawals)) throw new Error("withdrawals 文件必须是撤回记录数组");
    const release = await buildPublicQuizRelease(input, {
      baseUrl: args["base-url"],
      releaseId: args["release-id"],
      previousReleaseId: args["previous-release-id"],
      withdrawals: extraWithdrawals,
      shardCount: args["shard-count"] ? Number(args["shard-count"]) : undefined,
    });
    await writeRelease(path.resolve(args.output), release);
    console.log(JSON.stringify({ releaseId: release.manifest.releaseId, files: release.files.length, questionCount: release.questionCount, wordCount: release.wordCount }, null, 2));
    return;
  }
  if (command === "verify") {
    if (!args.manifest) throw new Error("用法：verify --manifest <releases/<id>/manifest.json>");
    const manifestPath = path.resolve(args.manifest);
    const manifest = await readJson(manifestPath);
    const files = await readReleaseFiles(manifestPath, manifest);
    const result = await verifyPublicQuizRelease(manifest, files);
    if (!result.ok) throw new Error(`版本校验失败：\n${result.errors.join("\n")}`);
    console.log(JSON.stringify({ ok: true, releaseId: result.manifest.releaseId, questionCount: result.questionCount, wordCount: result.wordCount }, null, 2));
    return;
  }
  if (command === "rollback") {
    if (!args.manifest || !args["base-url"]) throw new Error("用法：rollback --manifest <releases/<id>/manifest.json> --base-url <https://...> [--output <latest.json>]");
    const manifestPath = path.resolve(args.manifest);
    const manifestText = await readFile(manifestPath, "utf8");
    const manifest = JSON.parse(manifestText);
    const files = await readReleaseFiles(manifestPath, manifest);
    const verified = await verifyPublicQuizRelease(manifest, files);
    if (!verified.ok) throw new Error(`回滚目标校验失败：\n${verified.errors.join("\n")}`);
    const pointer = buildLatestPointer(verified.manifest, args["base-url"], args.now, manifestText);
    const output = path.resolve(args.output ?? path.join(path.dirname(path.dirname(path.dirname(manifestPath))), "latest.json"));
    await writeAtomic(output, serializeJson(pointer));
    console.log(`已将 latest 指针回滚到 ${verified.manifest.releaseId}`);
    return;
  }
  throw new Error("用法：public-quiz-release.mjs <build|verify|rollback|schema>");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
