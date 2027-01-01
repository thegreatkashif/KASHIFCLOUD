import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function mountBrowser() {
  const source = readFileSync(new URL("../app/hooks/useStorage.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const slots = [];
  const requests = [];
  let index = 0;
  let effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const exports = {};
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useCallback(callback, deps) {
      const i = index++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, callback };
      return slots[i].callback;
    },
    useEffect(callback, deps) {
      const i = index++;
      if (!same(slots[i]?.deps, deps)) effects.push(() => {
        slots[i]?.cleanup?.();
        slots[i] = { deps, cleanup: callback() };
      });
    },
  };
  runInNewContext(outputText, {
    exports,
    require: name => { assert.equal(name, "react"); return react; },
    AbortController,
    fetch: (url, options) => new Promise(resolve => requests.push({ url, options, resolve })),
  });
  function render(root, path) {
    index = 0;
    effects = [];
    const result = exports.useStorageBrowser(root, path);
    effects.forEach(effect => effect());
    return result;
  }
  return { render, requests };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const reply = (request, data) => request.resolve({ ok: true, json: async () => data });

test("switching folders hides old entries and ignores late responses", async () => {
  const h = mountBrowser();
  h.render("local", "alpha");
  h.render("local", "beta");
  reply(h.requests[1], [{ name: "beta.txt" }]);
  await tick();
  assert.equal(h.render("local", "beta").entries[0].name, "beta.txt");
  reply(h.requests[0], [{ name: "alpha.txt" }]);
  await tick();
  assert.equal(h.render("local", "beta").entries[0].name, "beta.txt");
  const switched = h.render("local", "gamma");
  assert.equal(switched.entries.length, 0);
  assert.equal(switched.loading, true);
});

test("failed listings are not reported as empty folders", async () => {
  const h = mountBrowser();
  h.render("local", "");
  h.requests[0].resolve({ ok: false, status: 503 });
  await tick();
  const failed = h.render("local", "");
  assert.equal(failed.loading, false);
  assert.equal(failed.entries.length, 0);
  assert.match(failed.error, /503/);
  failed.refresh();
  assert.equal(h.render("local", "").loading, true);
  reply(h.requests[1], []);
  await tick();
  const empty = h.render("local", "");
  assert.equal(empty.loading, false);
  assert.equal(empty.error, null);
  assert.equal(empty.entries.length, 0);
});

test("storage UI shows a listing error and retry rather than an empty folder", async () => {
  const { createRequire } = await import("node:module");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const source = readFileSync(new URL("../app/components/StorageBrowser.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const require = createRequire(import.meta.url);
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "@/app/hooks/useStorage") return {
        useStorageRoots: () => [],
        useStorageBrowser: () => ({
          entries: [], loading: false, error: "Could not load folder (HTTP 503).",
          refresh() {},
        }),
      };
      if (name === "@/app/lib/format.mjs") return { formatBytes: () => "-" };
      return require(name);
    },
  });
  const html = renderToStaticMarkup(createElement(exports.StorageBrowser));
  assert.match(html, /role="alert"/);
  assert.match(html, /Could not load folder \(HTTP 503\)/);
  assert.match(html, /Retry/);
  assert.doesNotMatch(html, /Empty folder/);
});
