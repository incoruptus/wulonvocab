import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ensureAccountKeyFile,
  fetchAccountKeyMaterial,
  parseAccountKeyFile,
  recoverPairCodeFromAccount,
  syncKeyEndpoint,
  unwrapPairCodeFromAccount,
  wrapPairCodeForAccount,
} from "./accountKey";
import { generatePairCode } from "./crypto";

const KEK = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("账号派生同步密钥", () => {
  it("从交换地址推导取钥匙地址", () => {
    expect(syncKeyEndpoint("https://wulonvocab-auth.vercel.app/exchange")).toBe("https://wulonvocab-auth.vercel.app/sync-key");
    expect(syncKeyEndpoint("http://localhost:8787/exchange")).toBe("http://localhost:8787/sync-key");
    expect(syncKeyEndpoint("https://example.com/api/token-exchange/exchange")).toBe("https://example.com/api/token-exchange/sync-key");
    expect(syncKeyEndpoint("https://example.com/exchange?x=1")).toBe("https://example.com/sync-key");
  });

  it("配对码可封装再解封，换错钥匙或篡改都会失败", async () => {
    const pairCode = generatePairCode();
    const file = await wrapPairCodeForAccount(pairCode, KEK);
    expect(parseAccountKeyFile(JSON.stringify(file))).toMatchObject({ schema: 1, keyVersion: 1 });
    expect(await unwrapPairCodeFromAccount(file, KEK)).toBe(pairCode);

    const otherKek = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    expect(await unwrapPairCodeFromAccount(file, otherKek)).toBeNull();

    const tampered = { ...file, ciphertext: `${file.ciphertext.slice(0, -4)}AAAA` };
    expect(await unwrapPairCodeFromAccount(tampered, KEK)).toBeNull();
    expect(parseAccountKeyFile(JSON.stringify({ ...file, schema: 2 }))).toBeNull();
  });

  it("取钥匙要求服务端返回 key 字段", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keyVersion: 1, key: KEK }), { status: 200 })));
    expect(await fetchAccountKeyMaterial({ accessToken: "ghu_test", tokenExchangeUrl: "https://example.com/exchange" }))
      .toEqual({ key: KEK, keyVersion: 1 });

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "未授权" }), { status: 401 })));
    await expect(fetchAccountKeyMaterial({ accessToken: "ghu_test", tokenExchangeUrl: "https://example.com/exchange" }))
      .rejects.toThrow("未授权");
  });

  it("新设备只凭账号即可恢复配对码", async () => {
    const pairCode = generatePairCode();
    const file = await wrapPairCodeForAccount(pairCode, KEK);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/gists?per_page=100")) {
        return new Response(JSON.stringify([
          { id: "g1", updated_at: "2026-12-01T00:00:00Z", files: { "wulonvocab-sync.json": { content: "{}" } } },
        ]), { status: 200 });
      }
      if (url.endsWith("/gists/g1")) {
        return new Response(JSON.stringify({
          id: "g1",
          updated_at: "2026-12-01T00:00:00Z",
          files: {
            "wulonvocab-sync.json": { content: "{}" },
            "wulonvocab-sync-key.json": { content: JSON.stringify(file) },
          },
        }), { status: 200 });
      }
      if (url.endsWith("/sync-key")) {
        return new Response(JSON.stringify({ keyVersion: 1, key: KEK }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const recovered = await recoverPairCodeFromAccount({
      accessToken: "ghu_test",
      tokenExchangeUrl: "https://example.com/exchange",
    });
    expect(recovered).toEqual({ pairCode, gistId: "g1" });
  });

  it("已有设备写入封装，重复调用保持幂等", async () => {
    const pairCode = generatePairCode();
    const file = await wrapPairCodeForAccount(pairCode, KEK);
    let writes = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/gists/g1") && (!init || init.method !== "PATCH")) {
        return new Response(JSON.stringify({
          id: "g1",
          files: {
            "wulonvocab-sync.json": { content: "{}" },
            "wulonvocab-sync-key.json": { content: JSON.stringify(file) },
          },
        }), { status: 200 });
      }
      if (url.endsWith("/gists/g1") && init?.method === "PATCH") {
        writes += 1;
        return new Response(JSON.stringify({ id: "g1" }), { status: 200 });
      }
      if (url.endsWith("/sync-key")) {
        return new Response(JSON.stringify({ keyVersion: 1, key: KEK }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const cfg = { enabled: true, token: "ghu_test", gistId: "g1", pairCode };
    expect(await ensureAccountKeyFile({ cfg, accessToken: "ghu_test", tokenExchangeUrl: "https://example.com/exchange" })).toBe(true);
    expect(writes).toBe(0);
  });
});
