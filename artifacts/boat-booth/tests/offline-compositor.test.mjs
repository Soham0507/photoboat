// Deterministic Canvas regression tests. Uses only the six bundled scene
// images and generated pixel fixtures; no camera, guest photos, or network.
// Run: node artifacts/boat-booth/tests/offline-compositor.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const lib = resolve(root, "artifacts/boat-booth/src/lib");
const scenesSource = readFileSync(resolve(lib, "scenes.ts"), "utf8");
const assets = Object.fromEntries(
  [...scenesSource.matchAll(/import (\w+) from "@assets\/([^"]+)";/g)].map(([, name, file]) => [
    name, `data:image/${file.endsWith(".png") ? "png" : "jpeg"};base64,${readFileSync(resolve(root, "attached_assets", file)).toString("base64")}`,
  ]),
);
let source = readFileSync(resolve(lib, "offline-compositor.ts"), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace(/^export \{.*\} from .*;$/gm, "")
  // Inspect lossless Canvas pixels before the unchanged JPEG output boundary.
  .replace('return output.toDataURL("image/jpeg", 0.92);', "return output;")
  .replace("import.meta.env.BASE_URL", '"/"');
// A comparison control retains identical geometry/alpha but restores the
// uncorrected RGB values. The production module needs no testing exports.
source = source.replace(
  "matchFaceLighting(pixels, referenceContext.getImageData(0, 0, patch.width, patch.height));",
  `const originalRGB = new Uint8ClampedArray(pixels.data);
   matchFaceLighting(pixels, referenceContext.getImageData(0, 0, patch.width, patch.height));
   if (window.uncorrected) for (let i = 0; i < pixels.data.length; i++) {
     if (i % 4 !== 3) pixels.data[i] = originalRGB[i];
   }`,
);
const sceneCode = scenesSource.replace(/^import .*;$/gm, "").replace(/\bexport /g, "");
const placementCode = readFileSync(resolve(lib, "face-placement.ts"), "utf8").replace(/\bexport /g, "");
const js = ts.transpileModule(
  `${Object.entries(assets).map(([name, url]) => `const ${name} = ${JSON.stringify(url)};`).join("\n")}
   ${sceneCode}\n${placementCode}\n${source.replace(/\bexport /g, "")}`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
).outputText.replace(/export \{\};?/g, "");

const harness = String.raw`
const results = [];
const check = (ok, message) => { if (!ok) throw new Error(message); };
const renderFace = (...args) => makeFacePatch(...args).render();
function solid(width, height, rgb, alpha = 255) {
  const image = new ImageData(width, height);
  for (let i = 0; i < image.data.length; i += 4) image.data.set([...rgb, alpha], i);
  return image;
}
function distance(a, b) {
  return Math.hypot(a.luma - b.luma, a.red - b.red, a.blue - b.blue);
}
function crop(canvas, x, y, w, h) {
  return canvas.getContext("2d").getImageData(x, y, w, h);
}
function verifyFaceOnly(canvas, baseline, cx, cy, width, height, eyeOffset, rotation) {
  const pixels = crop(canvas, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
  let changed = 0;
  for (let y = 0; y < OUTPUT_HEIGHT; y++) for (let x = 0; x < OUTPUT_WIDTH; x++) {
    const i = (y * OUTPUT_WIDTH + x) * 4;
    if (pixels.data[i] === baseline.data[i] && pixels.data[i + 1] === baseline.data[i + 1]
      && pixels.data[i + 2] === baseline.data[i + 2]) continue;
    changed++;
    // Inverse-map to patch coordinates. Two pixels allow Canvas bilinear
    // resampling at rotated/subpixel boundaries, not a blur outside the face.
    const dx = x + .5 - cx, dy = y + .5 - cy;
    const localX = Math.cos(rotation) * dx + Math.sin(rotation) * dy;
    const localY = -Math.sin(rotation) * dx + Math.cos(rotation) * dy + eyeOffset - height / 2;
    check(Math.hypot(localX / (width * .47 + 2), localY / (height * .48 + 2)) <= 1,
      "Changed hair/body/background outside the transformed face ellipse");
  }
  check(changed > 0, "No face patch rendered");
  return changed;
}
function unitTests() {
  for (const [name, rgb] of [
    ["underexposed", [70, 52, 44]], ["overexposed", [230, 192, 160]],
    ["cool", [122, 126, 155]], ["warm", [180, 108, 65]],
    ["dark skin", [58, 38, 30]], ["light skin", [218, 181, 157]],
  ]) {
    const pixels = solid(96, 112, rgb);
    const reference = solid(96, 112, [150, 118, 96]);
    const before = faceTone(pixels);
    const target = faceTone(reference);
    matchFaceLighting(pixels, reference);
    const after = faceTone(pixels);
    check(distance(after, target) < distance(before, target), name + ": tone did not improve");
    check(Math.abs(after.luma - before.luma) <= 34.5, name + ": exposure limit exceeded");
    check(Math.abs(after.red - before.red) <= 13, name + ": red limit exceeded");
    check(Math.abs(after.blue - before.blue) <= 13, name + ": blue limit exceeded");
    check(pixels.data[(56 * 96 + 48) * 4 + 3] === 255, name + ": center lost opacity");
    check(pixels.data[3] === 0, name + ": corner leaked");
    const alphas = [];
    for (let x = 48; x < 96; x++) alphas.push(pixels.data[(56 * 96 + x) * 4 + 3]);
    check(alphas.some(a => a > 0 && a < 255), name + ": no feather");
    check(alphas.every((a, i) => !i || a <= alphas[i - 1]), name + ": non-monotonic edge");
    for (let y = 0; y < pixels.height; y++) for (let x = 0; x < pixels.width; x++) {
      const radius = Math.hypot((x + .5 - 48) / (96 * .47), (y + .5 - 56) / (112 * .48));
      if (radius >= 1) check(pixels.data[(y * 96 + x) * 4 + 3] === 0, name + ": outside ellipse leaked");
    }
    results.push({ fixture: name, before: distance(before, target), after: distance(after, target) });
  }
  for (const size of [1, 2, 8, 16]) {
    const pixels = solid(size, size, [110, 80, 60], 0);
    matchFaceLighting(pixels, solid(size, size, [0, 0, 0]));
    check(pixels.data.every((v, i) => i % 4 !== 3 || v === 0), "Transparent source became opaque");
  }
  for (const rgb of [[0, 0, 0], [255, 255, 255]]) {
    const pixels = solid(32, 32, [110, 80, 60]);
    matchFaceLighting(pixels, solid(32, 32, rgb));
    check(pixels.data[16 * 32 * 4 + 16 * 4] === 110, "Invalid reference changed RGB");
  }
  const identical = solid(96, 112, [120, 85, 70]);
  matchFaceLighting(identical, solid(96, 112, [120, 85, 70]));
  check(identical.data[(56 * 96 + 48) * 4] === 120, "Already matched tone drifted");
}
async function sceneTests() {
  const gallery = document.querySelector("#gallery");
  let improved = 0;
  for (const [id, url] of Object.entries(SCENE_IMAGES)) {
    const scene = await loadImage(url);
    const target = SCENE_FACE_TARGETS[id];
    const [bx, by, bw, bh] = target.bounds;
    const face = {
      boundingBox: {
        xCenter: (bx + bw / 2) / scene.naturalWidth,
        yCenter: (by + bh / 2) / scene.naturalHeight,
        width: bw / scene.naturalWidth, height: bh / scene.naturalHeight,
      },
      landmarks: target.eyes.map(([x, y]) => ({ x: x / scene.naturalWidth, y: y / scene.naturalHeight })),
    };
    const scale = Math.max(OUTPUT_WIDTH / scene.naturalWidth, OUTPUT_HEIGHT / scene.naturalHeight);
    const ox = (OUTPUT_WIDTH - scene.naturalWidth * scale) / 2;
    const oy = (OUTPUT_HEIGHT - scene.naturalHeight * scale) / 2;
    const baseline = document.createElement("canvas");
    baseline.width = OUTPUT_WIDTH; baseline.height = OUTPUT_HEIGHT;
    baseline.getContext("2d").drawImage(scene, ox, oy, scene.naturalWidth * scale, scene.naturalHeight * scale);
    const basePixels = crop(baseline, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    const eyes = eyeCenter(face, scene);
    const pw = Math.round(bw * scale), ph = Math.round(bh * scale * 1.05);
    const px = Math.floor(eyes.x * scale + ox - pw / 2);
    const py = Math.floor(eyes.y * scale + oy - bh * scale * .4);
    for (const [lighting, gain, tint] of [
      ["dim", .55, [0, 0, 0]], ["bright", 1.4, [8, 8, 8]],
      ["warm", 1, [32, -6, -28]], ["cool", .85, [-18, 0, 30]],
    ]) {
      const input = document.createElement("canvas");
      input.width = scene.naturalWidth; input.height = scene.naturalHeight;
      const ctx = input.getContext("2d");
      ctx.drawImage(scene, 0, 0);
      const pixels = ctx.getImageData(0, 0, input.width, input.height);
      for (let i = 0; i < pixels.data.length; i += 4) for (let c = 0; c < 3; c++) {
        pixels.data[i + c] = pixels.data[i + c] * gain + tint[c];
      }
      ctx.putImageData(pixels, 0, 0);
      const photo = await loadImage(input.toDataURL());
      window.uncorrected = true;
      const beforeCanvas = renderFace(photo, face, scene, face);
      window.uncorrected = false;
      const afterCanvas = renderFace(photo, face, scene, face);
      const changed = verifyFaceOnly(afterCanvas, basePixels, eyes.x * scale + ox, eyes.y * scale + oy,
        pw, ph, bh * scale * .4, 0);
      const targetTone = faceTone(crop(baseline, px, py, pw, ph));
      const beforeTone = faceTone(crop(beforeCanvas, px, py, pw, ph));
      const afterTone = faceTone(crop(afterCanvas, px, py, pw, ph));
      check(targetTone && beforeTone && afterTone, id + ": missing cheek samples");
      const before = distance(beforeTone, targetTone), after = distance(afterTone, targetTone);
      check(after < before, id + " " + lighting + ": tone mismatch increased " + before + " -> " + after);
      improved++;
      results.push({ scene: id, lighting, before, after, changed });
      const row = document.createElement("section");
      row.innerHTML = "<h3>" + id + " / " + lighting + "</h3><p>Uncorrected | Matched | Original scene face</p>";
      for (const canvas of [beforeCanvas, afterCanvas, baseline]) {
        const zoom = document.createElement("canvas"); zoom.width = 180; zoom.height = 180;
        zoom.getContext("2d").drawImage(canvas, px - pw * .4, py - ph * .3, pw * 1.8, ph * 1.6, 0, 0, 180, 180);
        const image = new Image(); image.src = zoom.toDataURL(); image.width = 180; image.height = 180;
        row.append(image);
      }
      gallery.append(row);
    }
    for (const tilt of [-.27, .27]) {
      const tilted = { ...face, landmarks: face.landmarks.map((point, i) => ({
        ...point, y: point.y + (i ? tilt : -tilt) * face.boundingBox.height,
      })) };
      const rotation = eyeAngle(face, scene) - eyeAngle(tilted, scene);
      verifyFaceOnly(renderFace(scene, tilted, scene, face), basePixels,
        eyes.x * scale + ox, eyes.y * scale + oy, pw, ph, bh * scale * .4, rotation);
    }
    const prepared = makeFacePatch(scene, face, scene, face);
    const initial = crop(prepared.render(), 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    const placement = { offsetX: .15, offsetY: -.1, scale: 1.2, rotation: 12 };
    verifyFaceOnly(prepared.render(placement), basePixels,
      eyes.x * scale + ox + placement.offsetX * bw * scale,
      eyes.y * scale + oy + placement.offsetY * bh * scale * 1.05,
      pw * placement.scale, ph * placement.scale, bh * scale * .4 * placement.scale,
      placement.rotation * Math.PI / 180);
    const reset = crop(prepared.render(), 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    check(reset.data.every((value, i) => value === initial.data[i]),
      id + ": adjusting and resetting accumulated tone/feather changes");
  }
  check(improved === 24, "Not all six scenes / four lighting conditions compared");
}
(async () => {
  try {
    unitTests();
    await sceneTests();
    document.querySelector("#result").textContent = JSON.stringify({ ok: true, results });
  } catch (error) {
    document.querySelector("#result").textContent = JSON.stringify({ ok: false, error: error.stack, results });
  }
})();
`;
const temp = mkdtempSync(resolve(tmpdir(), "boat-booth-lighting-"));
try {
  const html = resolve(temp, "comparison.html");
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><title>Fixed lighting comparisons</title>
    <style>body{font:14px sans-serif}section{display:inline-block;margin:10px}canvas{margin:4px;border:1px solid #bbb}</style>
    <h1>Bundled scene faces under simulated lighting — no guest photos</h1>
    <pre id="result">pending</pre><div id="gallery"></div><script>${js}\n${harness}</script>`);
  const dom = execFileSync(process.env.CHROMIUM_BIN || "chromium", [
    "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--virtual-time-budget=30000", "--dump-dom", `file://${html}`,
  ], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const payload = dom.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1]
    .replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
  assert.ok(payload && payload !== "pending", "Canvas tests did not finish");
  const report = JSON.parse(payload);
  console.table(report.results);
  assert.equal(report.ok, true, report.error);
  // Optional self-contained visual evidence. Never contains guest data.
  const reportArg = process.argv.indexOf("--report");
  if (reportArg !== -1) {
    const output = resolve(process.argv[reportArg + 1]);
    writeFileSync(output, dom.replace(/<script>[\s\S]*?<\/script>/g, ""));
    console.log(`Comparison report: ${output}`);
  }
  console.log("PASS: bounded corrections, skin-tone fixtures, compact feather, transparent/clipped/tiny inputs, 24 lighting comparisons, 12 rotated face-only checks, and 6 placement/reset checks.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
