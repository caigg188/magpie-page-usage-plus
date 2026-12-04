// magpie 的本机账本 ~/.config/magpie/usage.jsonl。
//
// 只用它补一项 API 拿不到的东西：生图（operation=generate_content）。
// 原因：
//   1. 网关的 requests 接口没有 operation 过滤，generate_content 的行落在
//      purpose=unmarked（数万行），翻页不可行；
//   2. 账本里 generate_content 的行没有重复（每行一个 route_id），计数可信；
//   3. 普通对话行在同一 route 上会写多条（重试），所以其它类目一律走 API。
//
// 文件 40 MB 上下，按 mtime + size 缓存解析结果；只保留生图那些行。
import { readFile, stat } from "node:fs/promises";

const cache = new Map(); // path -> { mtimeMs, size, rows }

export async function imageGenerations(file) {
  let st;
  try {
    st = await stat(file);
  } catch {
    return { rows: [], error: "没有找到 magpie 的用量账本" };
  }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return { rows: hit.rows };

  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    return { rows: [], error: `读不了用量账本：${err?.message || err}` };
  }

  const rows = [];
  for (const line of text.split("\n")) {
    // 先做字符串筛，省掉 5 万多行的 JSON.parse
    if (!line || line.indexOf('"generate_content"') < 0) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (o?.operation !== "generate_content") continue;
    rows.push({
      t: o.t,
      model: o.model || "",
      provider: o.provider || "",
      agent: o.agent || "",
      ms: Number(o.ms) || 0,
      status: Number(o.status) || 0,
      err: o.err || "",
      kind: o.model && /video/i.test(o.model) ? "video" : "image",
    });
  }
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, rows });
  return { rows };
}

export function clearLedgerCache() {
  cache.clear();
}
