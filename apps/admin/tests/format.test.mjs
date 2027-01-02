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

test("container table displays memory in consistent binary units", async () => {
  const { readFileSync } = await import("node:fs");
  const { createRequire } = await import("node:module");
  const { runInNewContext } = await import("node:vm");
  const { default: ts } = await import("typescript");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const source = readFileSync(new URL("../app/components/ContainerTable.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const containers = [512, 1024 ** 3, 0, null].map((memory_usage, index) => ({
    id: String(index), name: "synthetic-" + index, image: "demo", status: "running",
    cpu_percent: 0, memory_usage, memory_limit: 1024 ** 3,
  }));
  const require = createRequire(import.meta.url);
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (name) => {
      if (name === "@/app/hooks/useContainers") {
        return { useContainers: () => ({ containers, loading: false, pendingIds: new Set(), actionErrors: new Map(), performAction: () => assert.fail("No container control in tests") }) };
      }
      if (name === "@/app/lib/format.mjs") return { formatBytes };
      return require(name);
    },
  });
  const html = renderToStaticMarkup(createElement(exports.ContainerTable));
  const cells = [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((match) => match[1]);
  assert.ok(cells.includes("512 B"));
  assert.ok(cells.includes("1.0 GiB"));
  assert.ok(cells.includes("0 B"));
  assert.ok(cells.includes("-"));
  assert.ok(!cells.includes("0 MB"));
});
