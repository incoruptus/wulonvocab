import { createServer } from "node:http";
import { createTokenExchangeHandler } from "./worker.mjs";

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
const handle = createTokenExchangeHandler();

const server = createServer(async (request, response) => {
  const startedAt = Date.now();
  const pathname = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`).pathname;
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);
    const proxy = new Request(url, {
      method: request.method,
      headers: request.headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request,
      duplex: "half",
    });
    const result = await handle(proxy);
    response.statusCode = result.status;
    result.headers.forEach((value, key) => response.setHeader(key, value));
    if (result.status === 204) {
      response.end();
      console.log(`${request.method} ${pathname} -> ${result.status} (${Date.now() - startedAt}ms)`);
      return;
    }
    response.end(Buffer.from(await result.arrayBuffer()));
    console.log(`${request.method} ${pathname} -> ${result.status} (${Date.now() - startedAt}ms)`);
  } catch {
    response.statusCode = 500;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(JSON.stringify({ error: "internal_error", message: "令牌交换服务暂时不可用" }));
    console.log(`${request.method} ${pathname} -> 500 (${Date.now() - startedAt}ms)`);
  }
});

server.listen(port, host, () => {
  console.log(`WulonVocab GitHub token exchange: http://${host}:${port}`);
});
