import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function loadHook() {
  const source = readFileSync(new URL("../app/hooks/useJobs.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const slots = [];
  const requests = [];
  let index = 0;
  const exports = {};
  let respond = async () => ({ ok: true, json: async () => [] });
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = value; }];
    },
    useCallback(callback) { return callback; },
    useEffect() {},
  };
  runInNewContext(outputText, {
    exports,
    require: name => { assert.equal(name, "react"); return react; },
    fetch: async (url, options) => { requests.push({ url, options }); return respond(url, options); },
  });
  function render() { index = 0; return exports.useJobs(); }
  return { requests, render, setResponse(fn) { respond = fn; } };
}

const payload = { name: "daily", job_type: "backup", cron_expression: "0 3 * * *", config: {} };

test("job mutations report unsuccessful HTTP responses and do not refresh as if successful", async () => {
  const h = loadHook();
  for (const [action, expectError] of [
    [hook => hook.createJob(payload), "Create job"],
    [hook => hook.toggleJob(9, true), "Enable job"],
    [hook => hook.toggleJob(9, false), "Disable job"],
    [hook => hook.deleteJob(9), "Delete job"],
    [hook => hook.runJob(9), "Run job"],
  ]) {
    h.requests.length = 0;
    h.setResponse(async () => ({ ok: false, status: 422 }));
    assert.equal(await action(h.render()), false);
    assert.equal(h.render().actionError, expectError + " failed (HTTP 422).");
    assert.equal(h.requests.length, 1);
  }
});

test("network errors are visible and later successful actions clear errors and refresh", async () => {
  const h = loadHook();
  h.setResponse(async () => { throw new Error("network"); });
  assert.equal(await h.render().createJob(payload), false);
  assert.match(h.render().actionError, /could not be confirmed/);
  h.setResponse(async () => ({ ok: true, json: async () => [] }));
  assert.equal(await h.render().createJob(payload), true);
  assert.equal(h.render().actionError, null);
  assert.equal(h.requests.length, 3);
  assert.equal(h.requests[1].options.method, "POST");
  assert.equal(h.requests[2].url, "/api/jobs");
  assert.equal(h.requests[2].options, undefined);
});

test("jobs panel renders an accessible mutation error", () => {
  const source = readFileSync(new URL("../app/components/JobsPanel.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const require = createRequire(import.meta.url);
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "@/app/hooks/useJobs") return {
        useJobs: () => ({ jobs: [], loading: false, actionError: "Create job failed (HTTP 422)." }),
      };
      return require(name);
    },
  });
  const html = renderToStaticMarkup(createElement(exports.JobsPanel));
  assert.match(html, /role="alert"/);
  assert.match(html, /Create job failed \(HTTP 422\)/);
});

test("unsuccessful creation leaves the entered job name and form open for correction", async () => {
  const source = readFileSync(new URL("../app/components/JobsPanel.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const require = createRequire(import.meta.url);
  const exports = {};
  const slots = [];
  let index = 0;
  let successful = false;
  let received;
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "react") return {
        useState(initial) {
          const i = index++;
          if (!(i in slots)) slots[i] = initial;
          return [slots[i], value => { slots[i] = value; }];
        },
      };
      if (name === "@/app/hooks/useJobs") return {
        useJobs: () => ({
          jobs: [], loading: false,
          createJob: async payload => { received = payload; return successful; },
        }),
      };
      return require(name);
    },
  });
  function render() { index = 0; return exports.JobsPanel(); }
  function find(node, predicate) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) { const result = find(child, predicate); if (result) return result; }
      return;
    }
    if (predicate(node)) return node;
    return find(node.props?.children, predicate);
  }
  const button = (tree, label) => find(tree, n => n.type === "button" && n.props.children === label);
  const input = tree => find(tree, n => n.type === "input" && n.props.placeholder === "Job name");
  button(render(), "New Job").props.onClick();
  input(render()).props.onChange({ target: { value: "Daily backup" } });
  await button(render(), "Create Job").props.onClick();
  assert.equal(received.name, "Daily backup");
  assert.equal(input(render()).props.value, "Daily backup");
  successful = true;
  await button(render(), "Create Job").props.onClick();
  assert.equal(input(render()), undefined);
  button(render(), "New Job").props.onClick();
  assert.equal(input(render()).props.value, "");
});
