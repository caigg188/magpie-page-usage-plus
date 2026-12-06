import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createHandler } from "../lib/server.mjs";

const dir = fileURLToPath(new URL("./fixtures/no-config/", import.meta.url));
const nativeFetch = globalThis.fetch;

async function serve(t, options) {
  const server = createServer(createHandler({ dir, ...options }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("首屏只等摘要，类目计数只要一行，搜索和 MCP 明细仍按需分页", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    assert.equal(url.origin, "http://127.0.0.1:3425");
    const period = url.searchParams.get("period");
    const limit = url.searchParams.get("limit");
    const offset = url.searchParams.get("offset");
    const purpose = url.searchParams.get("purpose");
    calls.push([period, purpose, limit, offset]);
    if (url.pathname === "/v1/magpie/usage") {
      return Response.json({
        calls: 502,
        models: [{ model: "test-model", calls: 502 }],
        series: [
          { label: "Dec 5", time: "2026-12-05T00:00:00+08:00", calls: 502, input: 420, output: 81, cache_read: 10000, cache_unknown_calls: 2 },
          { label: "Dec 6", input: 0, output: 0, cache_read: 0, cache_unknown_calls: 0 },
          { label: "Dec 7", input: "12", output: null, cache_read: false },
        ],
      });
    }
    assert.equal(url.pathname, "/v1/magpie/usage/requests");
    const length = Math.min(Number(limit), 501 - Number(offset));
    return Response.json({ total: 501, rows: Array.from({ length }, () => ({ host: "test", req: "lookup" })) });
  });
  const base = await serve(t);
  const get = async (query) => {
    const response = await nativeFetch(`${base}/api/data?${query}`);
    assert.equal(response.status, 200);
    return response.json();
  };

  const overview = await get("period=7d&section=overview");
  assert.equal(overview.totals.calls, 502);
  assert.equal(overview.models[0].name, "test-model");
  assert.equal(overview.counts, undefined);
  assert.equal(overview.series[0].time, "2026-12-05T00:00:00+08:00");
  assert.deepEqual(overview.series.map(({ input, output, cacheRead, cacheUnknownCalls }) => [input, output, cacheRead, cacheUnknownCalls]), [
    [420, 81, 10000, 2],
    [0, 0, 0, 0],
    [null, null, null, null],
  ]);
  assert.deepEqual(calls.splice(0), [["7d", null, null, null]]);

  const counts = await get("period=7d&section=counts");
  assert.deepEqual(counts.counts, { search: 501, mcp: 501 });
  assert.deepEqual(calls.splice(0).sort(), [["7d", "kind:mcp", "1", "0"], ["7d", "kind:web_search", "1", "0"]]);

  const search = await get("period=7d&section=search");
  assert.equal(search.search.native.total, 501);
  assert.equal(search.search.tavily, undefined);
  assert.deepEqual(calls.splice(0), [["7d", "kind:web_search", "500", "0"], ["7d", "kind:web_search", "500", "500"]]);

  const mcp = await get("period=30d&section=mcp");
  assert.equal(mcp.mcp.total, 501);
  assert.deepEqual(calls.splice(0), [["30d", "kind:mcp", "500", "0"], ["30d", "kind:mcp", "500", "500"]]);
  assert.deepEqual(await get("period=30d&section=mcp"), mcp);
  assert.deepEqual(calls, []);
});

test("余额接口需要本地页面的令牌，且只读取 Magpie 快照", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    assert.equal(url.origin, "http://127.0.0.1:3425");
    calls.push(url.pathname + url.search);
    return Response.json({ data: [] });
  });
  const base = await serve(t);
  const path = `${base}/api/balances`;
  const origin = { Origin: "null" };
  const denied = await nativeFetch(path, { headers: origin });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(calls, []);

  const html = await nativeFetch(base, { headers: origin });
  assert.equal(html.headers.get("access-control-allow-origin"), null);
  assert.equal(html.headers.get("cache-control"), "no-store");
  const token = (await html.text()).match(/name="usage-plus-balance-token" content="([^"]+)"/)?.[1];
  assert.ok(token);
  const beforeGet = await nativeFetch(path, { method: "OPTIONS", headers: origin });
  assert.equal(beforeGet.status, 204);
  assert.equal(beforeGet.headers.get("access-control-allow-headers"), "Authorization");

  const headers = { ...origin, Authorization: `Bearer ${token}` };
  const otherSite = await nativeFetch(path, { headers: { ...headers, Origin: "https://example.test" } });
  assert.equal(otherSite.status, 403);
  const wrongHost = await new Promise((resolve, reject) => {
    request(base, { headers: { Host: "example.test" } }, (res) => {
      res.setEncoding("utf8");
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve(body));
    }).on("error", reject).end();
  });
  assert.doesNotMatch(wrongHost, /usage-plus-balance-token/);

  const authorized = await nativeFetch(path, { headers });
  assert.equal(authorized.status, 200);
  assert.deepEqual((await authorized.json()).items, []);
  assert.deepEqual(calls.sort(), ["/v1/magpie/accounts", "/v1/magpie/quotas?kept=1"]);
});

test("页头使用安装包版本，桌面 GitHub 链接只允许持令牌的 POST", async (t) => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const calls = [];
  const base = await serve(t, { openProject: (...args) => { calls.push(args); } });
  const html = await (await nativeFetch(base)).text();
  assert.equal(html.match(/name="usage-plus-version" content="([^"]+)"/)?.[1], manifest.version);
  assert.equal(html.match(/name="usage-plus-repository" content="([^"]+)"/)?.[1], new URL(manifest.homepage).origin + new URL(manifest.homepage).pathname);
  const token = html.match(/name="usage-plus-balance-token" content="([^"]+)"/)?.[1];
  assert.ok(token);
  const path = `${base}/api/repository?url=https://example.test`;
  const headers = { Authorization: `Bearer ${token}`, Origin: "null" };
  assert.equal((await nativeFetch(path, { headers })).status, 405);
  assert.equal((await nativeFetch(path, { method: "POST" })).status, 403);
  assert.equal((await nativeFetch(path, { method: "POST", headers: { ...headers, Origin: "https://example.test" } })).status, 403);
  assert.deepEqual(calls, []);
  const preflight = await nativeFetch(path, { method: "OPTIONS", headers: { Origin: "null" } });
  assert.equal(preflight.headers.get("access-control-allow-methods"), "POST");
  const res = await nativeFetch(path, { method: "POST", headers });
  assert.equal(res.status, 204);
  assert.deepEqual(calls, [[]]);
});
