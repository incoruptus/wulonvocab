import { createTokenExchangeHandler } from "../worker.mjs";

const handle = createTokenExchangeHandler();

export default async function handler(request, response) {
  const host = request.headers.host ?? "localhost";
  const url = new URL(request.url ?? "/", `https://${host}`);
  const prefix = "/api/token-exchange";
  if (url.pathname.startsWith(prefix)) {
    url.pathname = url.pathname.slice(prefix.length) || "/";
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody
    ? request.body === undefined
      ? request
      : typeof request.body === "string"
        ? request.body
        : JSON.stringify(request.body)
    : undefined;

  try {
    const result = await handle(new Request(url, {
      method: request.method,
      headers: request.headers,
      body,
      ...(body === undefined ? {} : { duplex: "half" }),
    }));
    response.statusCode = result.status;
    result.headers.forEach((value, key) => response.setHeader(key, value));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.statusCode = 500;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(JSON.stringify({ error: "internal_error", message: "令牌交换服务暂时不可用" }));
  }
}
