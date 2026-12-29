import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const sample = {
  cpu: { percent: 0, per_core: [0, 12.5], temp_celsius: null },
  memory: { total: 1024, used: 0, percent: 0 },
  disk: { total: 2048, used: 512, percent: 25 },
  network: { bytes_sent: 0, bytes_recv: 100 },
};

async function mountHook() {
  const source = readFileSync(new URL("../app/hooks/useSystemStats.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  let stats = null;
  let socket;
  let cleanup;
  let stateIndex = 0;
  const exports = {};
  const require = createRequire(import.meta.url);
  runInNewContext(outputText, {
    exports,
    require: (name) => name === "react" ? {
      useState: (initial) => [initial, stateIndex++ === 0 ? (value) => { stats = value; } : () => {}],
      useRef: (initial) => ({ current: initial }),
      useEffect: (effect) => { cleanup = effect(); },
    } : require(name),
    fetch: async () => ({ ok: true, json: async () => ({ token: "synthetic" }) }),
    window: { location: { hostname: "localhost" } },
    WebSocket: class {
      constructor() { socket = this; }
      close() {}
    },
  });
  exports.useSystemStats();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(socket, "Synthetic socket opened");
  return { emit: data => socket.onmessage({ data }), stats: () => stats, cleanup };
}

test("malformed frames do not replace a valid monitoring snapshot", async () => {
  const hook = await mountHook();
  try {
    hook.emit(JSON.stringify(sample));
    assert.deepEqual(JSON.parse(JSON.stringify(hook.stats())), sample);
    for (const frame of [
      "{", "null", "[]", "{}", '{"cpu":{"percent":"unavailable"}}',
      JSON.stringify({ ...sample, memory: { ...sample.memory, percent: null } }),
      JSON.stringify({ ...sample, disk: { ...sample.disk, used: -1 } }),
      JSON.stringify({ ...sample, cpu: { ...sample.cpu, per_core: [null] } }),
      JSON.stringify({ ...sample, network: { bytes_recv: 0 } }),
      123,
    ]) {
      assert.doesNotThrow(() => hook.emit(frame));
      assert.deepEqual(JSON.parse(JSON.stringify(hook.stats())), sample);
    }
    const next = { ...sample, cpu: { percent: 50.5, per_core: [10, 91], temp_celsius: -5 } };
    hook.emit(JSON.stringify(next));
    assert.deepEqual(JSON.parse(JSON.stringify(hook.stats())), next);
  } finally {
    hook.cleanup();
  }
});

test("invalid first frame leaves the dashboard waiting for valid data", async () => {
  const hook = await mountHook();
  try {
    hook.emit("{}");
    assert.equal(hook.stats(), null);
  } finally {
    hook.cleanup();
  }
});
