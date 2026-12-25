import test from "node:test";
import assert from "node:assert/strict";
import { formatBytes, formatTemperature } from "../app/lib/format.mjs";

for (const [bytes, expected] of [
  [0, "0 B"], [42, "42 B"], [1023, "1023 B"],
  [1024, "1.0 KiB"], [1536, "1.5 KiB"], [1024 ** 2, "1.0 MiB"],
  [1024 ** 3, "1.0 GiB"], [2 * 1024 ** 4, "2.0 TiB"],
  [null, "-"], [undefined, "-"], [-1, "-"], [NaN, "-"], [Infinity, "-"],
]) {
  test(`formats bytes ${bytes}`, () => assert.equal(formatBytes(bytes), expected));
}

for (const [celsius, expected] of [
  [0, "0 °C"], [-5, "-5 °C"], [42.4, "42 °C"],
  [null, undefined], [undefined, undefined], [NaN, undefined], [Infinity, undefined],
]) {
  test(`formats temperature ${celsius}`, () => assert.equal(formatTemperature(celsius), expected));
}
