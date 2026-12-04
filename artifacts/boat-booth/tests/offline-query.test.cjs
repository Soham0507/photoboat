const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const query = require("@tanstack/react-query");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/local-query-client.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exportsObject = {};
vm.runInNewContext(compiled, {
  exports: exportsObject,
  require(name) {
    assert.equal(name, "@tanstack/react-query");
    return query;
  },
});

test("local scene queries, processing, and result queries run without internet", async () => {
  const wasOnline = query.onlineManager.isOnline();
  const client = exportsObject.createLocalQueryClient();
  query.onlineManager.setOnline(false);
  client.mount();
  try {
    const run = async (operation) => {
      let timer;
      try {
        return await Promise.race([
          operation,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Local work paused while offline")), 1500);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };
    const scenes = await run(client.fetchQuery({
      queryKey: ["scenes"],
      queryFn: async () => ["boat-cruising"],
    }));
    assert.deepEqual(scenes, ["boat-cruising"]);

    let processed = false;
    const mutation = client.getMutationCache().build(client, {
      mutationFn: async () => {
        processed = true;
        return { photoStatus: "ready", photoUrl: "data:image/jpeg;base64,fixture" };
      },
    });
    const result = await run(mutation.execute());
    assert.equal(processed, true);
    assert.equal(mutation.state.isPaused, false);
    assert.equal(result.photoStatus, "ready");
    assert.equal(await run(client.fetchQuery({
      queryKey: ["generation", "1"],
      queryFn: async () => result,
    })), result);

    // An offline regeneration must not wait for an online event either.
    await run(mutation.execute());
    assert.equal(mutation.state.status, "success");
  } finally {
    client.unmount();
    client.clear();
    query.onlineManager.setOnline(wasOnline);
  }
});
