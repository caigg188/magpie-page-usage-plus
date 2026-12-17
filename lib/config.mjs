// magpie 的配置目录与网关地址。
//
// 配置目录与 magpie 自己一致：$XDG_CONFIG_HOME/magpie，否则 ~/.config/magpie。
// `magpie data move` 之后 usage.jsonl 会变成指向新盘的软链，读法不变。
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { readFile } from "node:fs/promises";

export function magpieConfigDir(env = process.env) {
  const xdg = String(env.XDG_CONFIG_HOME || "").trim();
  const base = xdg || join(homedir(), ".config");
  return join(base, "magpie");
}

export function magpieCacheDir(env = process.env) {
  const xdg = String(env.XDG_CACHE_HOME || "").trim();
  return join(isAbsolute(xdg) ? xdg : join(homedir(), ".cache"), "magpie");
}

export function ledgerPath(dir = magpieConfigDir()) {
  return join(dir, "usage.jsonl");
}

export function providersPath(dir = magpieConfigDir()) {
  return join(dir, "providers.json");
}

// gateway.json 的 addr 是**监听**地址，不能直接当**连接**地址用：
// 网关开了局域网访问后它写的是通配地址（`[::]:3425` / `0.0.0.0:3425`），
// 而插件宿主会把 HTTP(S)_PROXY 应用到 fetch，通配地址不在 NO_PROXY 里，
// 请求就被送进代理、代理再答 502（页面提示「用量汇总读不到」）。
// 通配地址一律改写成 127.0.0.1：bun 的 NO_PROXY 对 `[::1]` 要求显式列出 `::1`，
// 而 `127.0.0.1` 几乎总在默认名单里，回写 v4 回环最稳。
// 网关只绑某个具体地址时原样保留。
export function connectBase(addr) {
  const hostPort = String(addr || "").trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0];
  if (!hostPort) return "";
  return `http://${hostPort
    .replace(/^0\.0\.0\.0:/, "127.0.0.1:")
    .replace(/^\[::\]:/, "127.0.0.1:")}`;
}

// gateway.json 里是 magpie 网关实际监听的地址，端口不写死。
export async function gatewayBase(dir = magpieConfigDir()) {
  try {
    const j = JSON.parse(await readFile(join(dir, "gateway.json"), "utf8"));
    const base = connectBase(j?.addr);
    if (base) return base;
  } catch {
    /* 没有 gateway.json：用默认端口 */
  }
  return "http://127.0.0.1:3425";
}
