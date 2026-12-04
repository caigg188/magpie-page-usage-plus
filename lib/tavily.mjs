// Tavily 自己的额度：GET /usage，用 key 问，回执里有这把 key 用掉多少、
// 它的账号套餐是多少。magpie 的 `magpie search` 显示的就是这个数
// （internal/gateway/search_quota.go 的 readTavilyUsage，这里照同样的规则解析）。
//
// 只在服务端做：key 不离开本机，页面只拿脱敏后的尾巴与用量。
const USAGE_URL = "https://api.tavily.com/usage";
const KEEP_MS = 5 * 60_000; // Tavily 允许 10 分钟 10 次，5 分钟一读很稳

const cache = new Map(); // key -> { at, quota }

const num = (o, f) => {
  const v = o?.[f];
  if (v === undefined) return { n: 0, null: false, ok: false };
  if (v === null) return { n: 0, null: true, ok: true };
  const x = Number(v);
  return Number.isFinite(x) ? { n: Math.trunc(x), null: false, ok: true } : { n: 0, null: false, ok: false };
};

// 把 Tavily 的回执读成「用了多少 / 上限 / 属于谁」，规则与 magpie 一致：
//   ① key 自己有 limit → 用 key 的 limit 与 usage；
//   ② 否则账号有 plan_limit → 用 plan 的 limit 与 plan_usage；
//   ③ plan_limit 为 null → 不限量，used 仍是这把 key 的 usage；
//   都没有就是「读不到」，绝不当成 0。
export function parseTavilyUsage(reply) {
  if (!reply || typeof reply !== "object") return { known: false, err: "回执不是对象" };
  const key = reply.key;
  if (!key) return { known: false, err: "回执里没有 key" };
  const account = reply.account || {};
  const out = { known: false, used: 0, limit: 0, of: "", plan: String(account.current_plan || ""), paygoLeft: 0 };

  const pl = num(account, "paygo_limit");
  if (pl.ok && !pl.null) {
    const pu = num(account, "paygo_usage");
    if (pu.ok && !pu.null) out.paygoLeft = Math.max(0, pl.n - pu.n);
  }

  const ku = num(key, "usage");
  const kl = num(key, "limit");
  const planLimit = num(account, "plan_limit");

  if (kl.ok && !kl.null) {
    if (!ku.ok || ku.null) return { known: false, err: "没有 key 的 usage" };
    out.used = ku.n;
    out.limit = kl.n;
    out.of = "key";
  } else if (planLimit.ok && !planLimit.null) {
    const pu = num(account, "plan_usage");
    if (!pu.ok || pu.null) return { known: false, err: "没有套餐 usage" };
    out.used = pu.n;
    out.limit = planLimit.n;
    out.of = "plan";
  } else if (planLimit.ok && planLimit.null) {
    out.unlimited = true;
    out.used = ku.ok && !ku.null ? ku.n : 0;
  } else {
    return { known: false, err: "没有 limit" };
  }
  out.known = true;
  out.usedUp = !out.unlimited && out.used >= out.limit && (out.of === "key" || out.paygoLeft === 0);
  return out;
}

async function ask(key, timeoutMs) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.quota;
  let quota;
  try {
    const res = await fetch(USAGE_URL, {
      headers: { authorization: `Bearer ${key}`, accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      quota = { known: false, err: `Tavily 返回 ${res.status}` };
    } else {
      quota = parseTavilyUsage(await res.json());
    }
  } catch (err) {
    quota = { known: false, err: String(err?.message || err) };
  }
  // 读失败只留 30 秒，别把一次网络抖动缓存 5 分钟
  cache.set(key, { at: Date.now() - (quota.known ? 0 : KEEP_MS - 30_000), quota });
  return quota;
}

// keys 是原始 key（服务端才有），每条回执带脱敏后的显示名。
export async function tavilyQuotas(keys, { timeoutMs = 8000 } = {}) {
  const list = (keys || []).filter(Boolean);
  return Promise.all(
    list.map(async (key) => {
      const q = await ask(key, timeoutMs);
      return { ...q, key };
    }),
  );
}

export function clearTavilyCache() {
  cache.clear();
}
