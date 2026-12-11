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

// gateway.json 里是 magpie 网关实际监听的地址，端口不写死。
export async function gatewayBase(dir = magpieConfigDir()) {
  try {
    const j = JSON.parse(await readFile(join(dir, "gateway.json"), "utf8"));
    const addr = String(j?.addr || "").trim();
    if (addr) return `http://${addr}`;
  } catch {
    /* 没有 gateway.json：用默认端口 */
  }
  return "http://127.0.0.1:3425";
}
