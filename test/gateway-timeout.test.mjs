import { test } from "node:test";
import assert from "node:assert/strict";
import { periodTimeout } from "../lib/gateway.mjs";

// 网关现算汇总，耗时随窗口跨度和账本大小增长；写死 15s 会让 7 天、30 天页签必超时。
// 上限按窗口跨度分档，跨度越大给得越宽，并且必须显著高于实测值（7d 14.9s、30d 16.7s）。
test("periodTimeout 按窗口跨度分档", () => {
  assert.equal(periodTimeout("today"), 20000);
  assert.equal(periodTimeout("7d"), 45000);
  assert.equal(periodTimeout("30d"), 120000);
});

test("periodTimeout 认得年度区间与环比区间，单日区间按最短档", () => {
  assert.equal(periodTimeout("2026-12-01..2026-12-17"), 120000);
  assert.equal(periodTimeout("2026-11-18..2026-12-17"), 120000);
  assert.equal(periodTimeout("2026-10-19..2026-12-17"), 180000); // 60 天，年度读取的上限
  assert.equal(periodTimeout("2026-12-17..2026-12-17"), 20000);
  assert.equal(periodTimeout("2026-01-01..2026-02-28"), 180000);
});

test("periodTimeout 对未知或畸形 period 不放大超时", () => {
  assert.equal(periodTimeout(""), 20000);
  assert.equal(periodTimeout(undefined), 20000);
  assert.equal(periodTimeout("garbage"), 20000);
  assert.equal(periodTimeout("2026-12-17..not-a-date"), 20000);
});
