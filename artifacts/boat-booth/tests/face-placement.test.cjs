const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadTs(file, imports = {}, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib", file), "utf8")
    .replaceAll("import.meta.env.BASE_URL", '"/"');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require(name) {
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return exports;
}

const placement = loadTs("face-placement.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("reset defaults are immutable and partial edits keep remaining defaults", () => {
  assert.equal(Object.isFrozen(placement.DEFAULT_FACE_ADJUSTMENTS), true);
  assert.deepEqual(plain(placement.normalizeFaceAdjustments({ rotation: 20 })), {
    offsetX: 0, offsetY: 0, scale: 1, rotation: 20,
  });
});

test("out-of-range and non-finite adjustments cannot break the canvas transform", () => {
  assert.deepEqual(plain(placement.normalizeFaceAdjustments({
    offsetX: -2, offsetY: 2, scale: 99, rotation: -100,
  })), { offsetX: -0.5, offsetY: 0.5, scale: 1.5, rotation: -45 });
  assert.deepEqual(plain(placement.normalizeFaceAdjustments({
    offsetX: NaN, offsetY: Infinity, scale: -Infinity, rotation: NaN,
  })), plain(placement.DEFAULT_FACE_ADJUSTMENTS));
});

function compositorFixture(detections = [{
  boundingBox: { xCenter: 0.5, yCenter: 0.5, width: 0.2, height: 0.3 },
  landmarks: [{ x: 0.45, y: 0.45 }, { x: 0.55, y: 0.45 }],
}]) {
  let detectionCount = 0;
  let warmupCount = 0;
  const images = [];
  class FakeImage {
    naturalWidth = 1200;
    naturalHeight = 900;
    set src(value) {
      this.original = value;
      images.push(this);
      queueMicrotask(() => this.onload());
    }
  }
  class Detector {
    setOptions() {}
    async initialize() {}
    onResults(callback) { this.callback = callback; }
    async send({ image }) {
      if (image instanceof FakeImage) {
        detectionCount++;
      } else {
        assert.equal(image.width, 32);
        assert.equal(image.height, 32);
        warmupCount++;
      }
      this.callback({ detections });
    }
  }
  const api = loadTs("offline-compositor.ts", {
    "@mediapipe/face_detection": { FaceDetection: Detector },
    "@/lib/scenes": {
      SCENE_IMAGES: { scene: "/scene.jpg" },
      SCENE_FACE_TARGETS: { scene: { bounds: [400, 200, 100, 120], eyes: [[425, 245], [475, 245]] } },
    },
    "./face-placement": placement,
  }, {
    Image: FakeImage,
    window: { setTimeout, clearTimeout },
    document: {
      createElement(name) {
        assert.equal(name, "canvas");
        const operations = [];
        const context = new Proxy({}, {
          get(_target, method) {
            return (...args) => operations.push([method, ...args.map((arg) => (
              arg instanceof FakeImage ? arg.original : typeof arg === "object" ? "face-patch" : arg
            ))]);
          },
        });
        return {
          width: 0, height: 0,
          getContext: () => context,
          toDataURL: () => JSON.stringify(operations),
        };
      },
    },
  });
  return { api, images, detectionCount: () => detectionCount, warmupCount: () => warmupCount };
}

test("offline preparation warms the model and retains scenes but not guest photos", async () => {
  const fixture = compositorFixture();
  await fixture.api.prepareOfflineAssets();
  await fixture.api.prepareOfflineAssets();
  assert.equal(fixture.warmupCount(), 1);
  assert.equal(fixture.detectionCount(), 0);
  assert.deepEqual(fixture.images.map((image) => image.original), ["/scene.jpg"]);

  await fixture.api.prepareOfflinePhoto("data:guest-one", "scene");
  await fixture.api.prepareOfflinePhoto("data:guest-two", "scene");
  assert.equal(fixture.warmupCount(), 1);
  assert.equal(fixture.detectionCount(), 2);
  assert.deepEqual(fixture.images.map((image) => image.original),
    ["/scene.jpg", "data:guest-one", "data:guest-two"]);
});

test("preview moves, scales and rotates only the face, without repeating detection", async () => {
  const fixture = compositorFixture();
  const prepared = await fixture.api.prepareOfflinePhoto("data:original-photo", "scene");
  const automatic = prepared.render();
  const edited = prepared.render({ offsetX: 0.25, offsetY: -0.25, scale: 1.2, rotation: 30 });
  const operations = JSON.parse(edited);
  assert.deepEqual(operations[0], ["drawImage", "/scene.jpg", 0, 0, 1200, 900]);
  const translation = operations.find(([op]) => op === "translate");
  assert.equal(translation[1], 475);
  assert.ok(Math.abs(translation[2] - 213.5) < 1e-10);
  assert.deepEqual(operations.find(([op]) => op === "scale"), ["scale", 1.2, 1.2]);
  assert.ok(Math.abs(operations.find(([op]) => op === "rotate")[1] - Math.PI / 6) < 1e-12);
  assert.equal(operations.filter(([op]) => op === "drawImage").length, 2);
  assert.notEqual(edited, automatic);
  assert.equal(prepared.render(placement.DEFAULT_FACE_ADJUSTMENTS), automatic);
  assert.equal(fixture.detectionCount(), 1);
  assert.deepEqual(fixture.images.map((image) => image.original), ["data:original-photo", "/scene.jpg"]);
});

test("missing scene or face fails explicitly rather than producing an unusable preview", async () => {
  const fixture = compositorFixture([]);
  await assert.rejects(fixture.api.prepareOfflinePhoto("data:original", "invalid"), /valid scene/);
  await assert.rejects(fixture.api.prepareOfflinePhoto("data:original", "scene"), /clear face/);
});
