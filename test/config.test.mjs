import { test } from "node:test";
import assert from "node:assert/strict";
import { connectBase } from "../lib/config.mjs";

// 网关开了局域网访问时，gateway.json 的 addr 是**监听**的通配地址；
// 插件宿主的代理会把它送去代理并答 502，所以连网关必须改回环。
// 通配地址本身不可连，改写安全：`[::]:` 收 v4 映射，所以 v4 回环也能到。
test("connectBase 把通配监听地址改写成 v4 回环，端口原样保留", () => {
  assert.equal(connectBase("[::]:3425"), "http://127.0.0.1:3425");
  assert.equal(connectBase("0.0.0.0:3546"), "http://127.0.0.1:3546");
});

// `[::1]` 是具体绑定，不是通配：只监听 ::1 的网关若被改写成 127.0.0.1 会连不上，
// 所以这类地址原样保留（哪怕它可能不在 NO_PROXY 里）。
test("connectBase 对具体地址与带协议的写法原样归一", () => {
  assert.equal(connectBase("127.0.0.1:3425"), "http://127.0.0.1:3425");
  assert.equal(connectBase("[::1]:3425"), "http://[::1]:3425");
  assert.equal(connectBase("192.168.1.8:3425"), "http://192.168.1.8:3425");
  assert.equal(connectBase("http://127.0.0.1:3425"), "http://127.0.0.1:3425");
  assert.equal(connectBase("http://[::]:3425/"), "http://127.0.0.1:3425");
});

test("connectBase 拿到空值或非字符串时返回空串，交给调用方走默认端口", () => {
  assert.equal(connectBase(""), "");
  assert.equal(connectBase("   "), "");
  assert.equal(connectBase(undefined), "");
  assert.equal(connectBase(null), "");
});
