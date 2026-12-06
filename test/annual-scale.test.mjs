import assert from "node:assert/strict";
import { test } from "node:test";
import "../ui/annual-scale.js";

const { selectAnnualScale, tokenBandLabel } = globalThis.UsagePlusAnnualScale;
const readings = (...totals) => totals.map((input) => ({ input, output: 0 }));

test("常规年度及偶发大峰值保持常规色阶，达到最高色的活跃日占四分之一时改用高用量", () => {
  const standard = { tier: "standard", thresholds: [100_000, 500_000, 1_000_000] };
  assert.deepEqual(selectAnnualScale([]), standard);
  assert.deepEqual(selectAnnualScale(readings(50_000, 60_000, 70_000, 90_000, 2_000_000_000)), standard);
  assert.equal(selectAnnualScale(readings(50_000, 60_000, 70_000, 2_000_000_000)).tier, "high");
});

test("自动高用量按有效日 Token 量映射到多个颜色，图例跟随 K、M、B 边界", () => {
  const days = [
    ...readings(10_000_000, 65_000_000, 120_000_000, 400_000_000, 1_800_000_000, 7_000_000_000),
    ...readings(0, 0, 0, 0, 0, 0),
    { input: 0, output: null, cacheRead: 2_000_000_000 },
  ];
  const scale = selectAnnualScale(days);
  assert.deepEqual(scale, { tier: "high", thresholds: [65_000_000, 400_000_000, 7_000_000_000] });
  assert.deepEqual(Array.from({ length: 4 }, (_, index) => tokenBandLabel(scale.thresholds, index, "zh-CN")),
    ["低于 65M", "65M–400M", "400M–7B", "7B 起"]);
  assert.deepEqual(selectAnnualScale(days, "standard").thresholds, [100_000, 500_000, 1_000_000]);
});

test("手动高用量可用于常规年份，相同用量和空年份始终有严格递增的分界", () => {
  assert.deepEqual(selectAnnualScale(readings(0, 20_000), "high"), { tier: "high", thresholds: [200_000, 1_000_000, 2_000_000] });
  assert.deepEqual(selectAnnualScale(readings(180_000_000, 180_000_000)).thresholds, [10_000_000, 50_000_000, 100_000_000]);
  assert.equal(tokenBandLabel(selectAnnualScale().thresholds, 0, "en"), "Under 100K");
});
