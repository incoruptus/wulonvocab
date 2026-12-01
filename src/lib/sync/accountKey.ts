/**
 * 账号派生同步密钥（2026-12 决策）
 * ------------------------------------------------------------
 * - Vercel 用主密钥按 GitHub 数字 ID 派生 KEK；
 * - Gist 存配对码封装文件，任何登录同账号的新设备可自动解封；
 * - 密文格式不变，配对码仍是底层数据密钥与兜底；
 * - 链接持有者没有账号拿不到 KEK，封装文件对他只是密文。
 */

import { isPairCodeWellFormed } from "./crypto";
import { GIST_FILE_ACCOUNT_KEY, gistFindByAccount, gistReadFile, gistWriteFile } from "./transports/gist";
import type { SyncGistConfig } from "./types";

const AAD = "wulonvocab-sync-key-v1";
const TIMEOUT_MS = 15_000;
const ACCOUNT_KEY_VERSION = 1;

export interface AccountKeyFile {
  schema: 1;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  createdAt: number;
}

export function syncKeyEndpoint(tokenExchangeUrl: string): string {
  const url = new URL(tokenExchangeUrl);
  url.pathname = url.pathname.replace(/\/exchange\/?$/, "/sync-key");
  if (!url.pathname.endsWith("/sync-key")) {
    url.pathname = `${url.pathname.replace(/\/$/, "")}/sync-key`;
  }
  url.search = "";
  url.hash = "";
  return url.toString();
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/g, "");
  try {
    const binary = atob(normalized);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function importKek(material: string): Promise<CryptoKey> {
  const bytes = decodeBase64Url(material);
  if (!bytes || bytes.length < 32) throw new Error("账号密钥格式无效");
  return crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function fetchAccountKeyMaterial(input: {
  accessToken: string;
  tokenExchangeUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{ key: string; keyVersion: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(syncKeyEndpoint(input.tokenExchangeUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const value = await response.json().catch(() => null) as { key?: unknown; keyVersion?: unknown; message?: unknown } | null;
  if (!response.ok || !value || typeof value.key !== "string") {
    const message = value && typeof value.message === "string" ? value.message : "账号密钥获取失败，请稍后重试";
    throw new Error(message);
  }
  const version = Number(value.keyVersion);
  return { key: value.key, keyVersion: Number.isFinite(version) && version > 0 ? version : ACCOUNT_KEY_VERSION };
}

export async function wrapPairCodeForAccount(
  pairCode: string,
  keyMaterial: string,
  keyVersion = ACCOUNT_KEY_VERSION,
): Promise<AccountKeyFile> {
  if (!isPairCodeWellFormed(pairCode)) throw new Error("配对码格式无效，无法写入账号密钥");
  const kek = await importKek(keyMaterial);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(AAD) },
    kek,
    new TextEncoder().encode(pairCode),
  );
  return {
    schema: 1,
    keyVersion,
    iv: encodeBase64(iv),
    ciphertext: encodeBase64(new Uint8Array(ciphertext)),
    createdAt: Date.now(),
  };
}

export function parseAccountKeyFile(raw: string): AccountKeyFile | null {
  try {
    const value = JSON.parse(raw) as Partial<AccountKeyFile> | null;
    if (!value || value.schema !== 1) return null;
    if (typeof value.iv !== "string" || typeof value.ciphertext !== "string") return null;
    const version = Number(value.keyVersion);
    return {
      schema: 1,
      keyVersion: Number.isFinite(version) && version > 0 ? version : ACCOUNT_KEY_VERSION,
      iv: value.iv,
      ciphertext: value.ciphertext,
      createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
    };
  } catch {
    return null;
  }
}

export async function unwrapPairCodeFromAccount(file: AccountKeyFile, keyMaterial: string): Promise<string | null> {
  try {
    const kek = await importKek(keyMaterial);
    const iv = decodeBase64Url(file.iv);
    const ciphertext = decodeBase64Url(file.ciphertext);
    if (!iv || !ciphertext) return null;
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(AAD) },
      kek,
      ciphertext,
    );
    const pairCode = new TextDecoder().decode(plaintext);
    return isPairCodeWellFormed(pairCode) ? pairCode : null;
  } catch {
    return null;
  }
}

/**
 * 新设备自动恢复：列出账号下的同步 Gist，读取密钥封装文件并解出配对码。
 * 没有封装文件或解封失败返回 null，调用方回退到手工配对码。
 */
export async function recoverPairCodeFromAccount(input: {
  accessToken: string;
  tokenExchangeUrl: string;
  excludeGistIds?: string[];
  fetchImpl?: typeof fetch;
}): Promise<{ pairCode: string; gistId: string } | null> {
  if (!input.tokenExchangeUrl) return null;
  const base: SyncGistConfig = {
    enabled: true,
    token: input.accessToken,
    gistId: null,
    pairCode: "",
    excludeGistIds: input.excludeGistIds ?? [],
  };
  const candidates = await gistFindByAccount(base);
  if (!candidates.length) return null;
  let material: { key: string; keyVersion: number } | null = null;
  for (const candidate of candidates.slice(0, 3)) {
    const raw = await gistReadFile({ ...base, gistId: candidate.id }, GIST_FILE_ACCOUNT_KEY).catch(() => null);
    if (!raw) continue;
    const file = parseAccountKeyFile(raw);
    if (!file) continue;
    material ??= await fetchAccountKeyMaterial({
      accessToken: input.accessToken,
      tokenExchangeUrl: input.tokenExchangeUrl,
      fetchImpl: input.fetchImpl,
    });
    if (!material) return null;
    const pairCode = await unwrapPairCodeFromAccount(file, material.key);
    if (pairCode) return { pairCode, gistId: candidate.id };
  }
  return null;
}

/**
 * 已有设备把配对码封装写入 Gist。失败不阻塞同步，返回是否写入或已是最新。
 */
export async function ensureAccountKeyFile(input: {
  cfg: SyncGistConfig;
  accessToken: string;
  tokenExchangeUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const { cfg } = input;
  if (!cfg.gistId || !cfg.pairCode || !input.tokenExchangeUrl) return false;
  const existing = await gistReadFile(cfg, GIST_FILE_ACCOUNT_KEY).catch(() => null);
  if (existing) {
    const file = parseAccountKeyFile(existing);
    if (file) {
      const material = await fetchAccountKeyMaterial({
        accessToken: input.accessToken,
        tokenExchangeUrl: input.tokenExchangeUrl,
        fetchImpl: input.fetchImpl,
      }).catch(() => null);
      if (material && await unwrapPairCodeFromAccount(file, material.key) === cfg.pairCode) return true;
    }
  }
  const material = await fetchAccountKeyMaterial({
    accessToken: input.accessToken,
    tokenExchangeUrl: input.tokenExchangeUrl,
    fetchImpl: input.fetchImpl,
  });
  const file = await wrapPairCodeForAccount(cfg.pairCode, material.key, material.keyVersion);
  await gistWriteFile(cfg, GIST_FILE_ACCOUNT_KEY, JSON.stringify(file));
  return true;
}
