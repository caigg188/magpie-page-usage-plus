// Color bands are based only on reported days with positive input + output.
(() => {
  const STANDARD = [100_000, 500_000, 1_000_000];
  const units = [[1_000_000_000, "B"], [1_000_000, "M"], [1_000, "K"]];
  const numbers = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const count = (value) => Number.isSafeInteger(value) && value >= 0;

  function tokenScaleValue(value) {
    const unit = units.find(([size]) => value >= size);
    return unit ? numbers.format(value / unit[0]) + unit[1] : numbers.format(value);
  }

  function roundBoundary(value) {
    if (value < 100) return value;
    const step = 10 ** (Math.floor(Math.log10(value)) - 1);
    return Math.floor(value / step) * step;
  }

  function selectAnnualScale(readings = [], mode = "auto") {
    const positive = readings
      .filter(({ input, output }) => count(input) && count(output) && input + output > 0)
      .map(({ input, output }) => input + output)
      .sort((a, b) => a - b);
    const saturated = positive.filter((value) => value >= STANDARD.at(-1)).length;
    const high = mode === "high" || (mode === "auto" && saturated > 0 && saturated * 4 >= positive.length);
    if (!high) return { tier: "standard", thresholds: STANDARD };

    const percentile = (share) => positive[Math.ceil(positive.length * share) - 1] ?? 0;
    const thresholds = [.25, .55, .85].map((share) => roundBoundary(percentile(share)));
    if (thresholds[0] >= STANDARD[0] && thresholds[0] < thresholds[1] &&
        thresholds[1] < thresholds[2] && thresholds[2] > STANDARD.at(-1)) {
      return { tier: "high", thresholds };
    }

    // Sparse or tied samples can collapse percentile boundaries. Use a
    // readable 1/2/5 multiple of the upper range to keep four distinct bands.
    const upper = Math.max(2_000_000, percentile(.9));
    const power = 10 ** Math.floor(Math.log10(upper));
    const top = power * ([5, 2, 1].find((multiple) => multiple * power <= upper) ?? .5);
    return { tier: "high", thresholds: [top / 10, top / 2, top] };
  }

  function tokenBandLabel(thresholds, index, locale) {
    const zh = String(locale).toLowerCase().startsWith("zh");
    const lower = thresholds[index - 1];
    const upper = thresholds[index];
    if (lower === undefined) return (zh ? "低于 " : "Under ") + tokenScaleValue(upper);
    if (upper === undefined) return tokenScaleValue(lower) + (zh ? " 起" : "+");
    return tokenScaleValue(lower) + "–" + tokenScaleValue(upper);
  }

  globalThis.UsagePlusAnnualScale = { selectAnnualScale, tokenBandLabel, tokenScaleValue };
})();
