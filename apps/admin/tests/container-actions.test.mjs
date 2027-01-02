import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function transpile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
}

function loadHook() {
  const exports = {}, slots = [], requests = [];
  let index = 0;
  let respond = async () => ({ ok: true, json: async () => [] });
  runInNewContext(transpile("../app/hooks/useContainers.ts"), {
    exports,
    require(name) {
      assert.equal(name, "react");
      return {
        useState(initial) {
          const i = index++;
          if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
          return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
        },
        useRef(initial) {
          const i = index++;
          if (!(i in slots)) slots[i] = { current: initial };
          return slots[i];
        },
        useCallback(fn) { return fn; },
        useEffect() {},
      };
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return respond(url, options);
    },
  });
  return {
    requests, render() { index = 0; return exports.useContainers(); },
    setResponse(fn) { respond = fn; },
  };
}

test("duplicate or conflicting commands on a container are blocked until the request and refresh complete", async () => {
  const h = loadHook();
  let finishPost, finishRefresh;
  h.setResponse((url, options) => options?.method === "POST"
    ? new Promise(resolve => { finishPost = resolve; })
    : new Promise(resolve => { finishRefresh = resolve; }));
  const hook = h.render();
  const first = hook.performAction("alpha", "restart");
  const duplicate = hook.performAction("alpha", "restart");
  const conflict = hook.performAction("alpha", "stop");
  assert.equal(h.requests.length, 1);
  assert.equal(h.render().pendingIds.has("alpha"), true);
  await Promise.all([duplicate, conflict]);
  finishPost({ ok: true });
  // Allow the POST continuation and GET to start.
  await new Promise(setImmediate);
  assert.equal(h.requests.length, 2);
  assert.equal(h.render().pendingIds.has("alpha"), true);
  await h.render().performAction("alpha", "stop");
  assert.equal(h.requests.length, 2);
  finishRefresh({ ok: true, json: async () => [] });
  await first;
  assert.equal(h.render().pendingIds.has("alpha"), false);
});

test("different containers may act independently; failure releases only the failed row", async () => {
  const h = loadHook();
  const completions = {};
  h.setResponse((url, options) => options?.method === "POST"
    ? new Promise(resolve => { completions[url] = resolve; })
    : Promise.resolve({ ok: true, json: async () => [] }));
  const one = h.render().performAction("alpha", "restart");
  const two = h.render().performAction("beta", "start");
  assert.equal(h.requests.length, 2);
  completions["/api/docker/containers/alpha/restart"]({ ok: false, status: 409 });
  await one;
  assert.equal(h.render().pendingIds.has("alpha"), false);
  assert.equal(h.render().pendingIds.has("beta"), true);
  assert.match(h.render().actionErrors.get("alpha"), /HTTP 409/);
  completions["/api/docker/containers/beta/start"]({ ok: true });
  await two;
  assert.equal(h.render().pendingIds.size, 0);
  assert.equal(h.requests.length, 3);
  h.setResponse(async () => { throw new Error("network"); });
  await h.render().performAction("alpha", "restart");
  assert.equal(h.render().pendingIds.size, 0);
  assert.match(h.render().actionErrors.get("alpha"), /could not be confirmed/);
});

test("the busy container row disables all three controls and exposes an accessible failure", () => {
  const exports = {};
  const require = createRequire(import.meta.url);
  const container = { id: "alpha", name: "alpha", image: "demo", status: "running", cpu_percent: 0, memory_usage: 1, memory_limit: 2 };
  runInNewContext(transpile("../app/components/ContainerTable.tsx"), {
    exports,
    require(name) {
      if (name === "@/app/hooks/useContainers") return { useContainers: () => ({
        containers: [container], loading: false, pendingIds: new Set(["alpha"]),
        actionErrors: new Map([["alpha", "Restart failed (HTTP 409)."]]),
      }) };
      if (name === "@/app/lib/format.mjs") return { formatBytes: () => "1 B" };
      return require(name);
    },
  });
  const html = renderToStaticMarkup(createElement(exports.ContainerTable));
  assert.equal((html.match(/disabled=""/g) ?? []).length, 3);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /role="alert"[^>]*>Restart failed \(HTTP 409\)/);
});
