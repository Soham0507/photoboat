# Face lighting regression checks

## Offline execution regressions

Run `pnpm --filter @workspace/boat-booth test` for local query/mutation and
face-placement checks. The offline query test sets the real query library's
online state to false and checks scene queries, processing, result queries,
and repeated processing without an online event. The asset-preparation test
checks that model warmup happens once, scene images are retained, and guest
uploads are not added to the scene cache.

These tests cover processing in a loaded tab, not offline site installation
or startup after a browser/laptop restart.

## Lighting comparisons

Run from the workspace root:

```sh
node artifacts/boat-booth/tests/offline-compositor.test.mjs
pnpm --filter @workspace/boat-booth run typecheck
pnpm --filter @workspace/boat-booth run build
```

The Canvas checks use the installed `chromium` executable (override with
`CHROMIUM_BIN`) and TypeScript, with no additional packages or server required.
They exercise the actual compositor functions in a headless Canvas document;
they do not exercise camera capture, face detection, or the interactive UI.
No network, guest photos, storage, or camera permissions are needed.

For a self-contained, temporary visual comparison:

```sh
node artifacts/boat-booth/tests/offline-compositor.test.mjs \
  --report /tmp/boat-booth-lighting-comparison.html
```

Each row shows **uncorrected | matched | original scene face**, enlarged to
make lighting differences visible. The control uses the same placement and
feather as the matched output, isolating the brightness/color correction.
Inputs are the fixed bundled scene faces with deterministic dim, bright,
warm, and cool transformations. These are controlled regressions, not a
claim that every selfie or extreme lighting condition will look natural.

## Verified results

All six scenes passed in all four lighting conditions (24 comparisons).
The mismatch is Euclidean distance between trimmed cheek means in luminance,
red-minus-luminance, and blue-minus-luminance; lower is better. Rounded results:

| Scene | Dim | Bright | Warm | Cool |
| --- | --- | --- | --- | --- |
| Pontoon sunset | 35.5 → 15.6 | 44.7 → 21.4 | 40.1 → 23.1 | 35.6 → 20.8 |
| Wakesurfing | 62.2 → 29.6 | 55.4 → 22.1 | 41.7 → 25.1 | 47.8 → 27.5 |
| Bass fishing | 23.6 → 11.4 | 27.7 → 8.8 | 34.6 → 20.2 | 38.0 → 22.7 |
| Boat cruising | 58.5 → 27.2 | 58.1 → 23.2 | 42.1 → 25.4 | 46.4 → 26.4 |
| Jet skiing | 65.6 → 33.8 | 50.8 → 19.0 | 37.1 → 20.4 | 49.3 → 28.5 |
| Trophy catch | 69.2 → 36.8 | 55.3 → 23.4 | 39.0 → 22.6 | 48.7 → 27.6 |

Additional assertions cover:

- Bounded brightness/chroma changes on generated dark/light skin-tone,
  underexposed, overexposed, warm, and cool pixel fixtures.
- A fully opaque face center, monotonic feather, and exactly zero alpha
  outside the face ellipse.
- Transparent and tiny patches, fully black/white references, and already
  matched colors.
- Exact preservation of rendered scene pixels outside the transformed face
  ellipse, allowing two pixels for Canvas resampling at its boundary.
- Twelve tilted-face cases (both directions in every scene), exercising
  inverse destination sampling and rotated face-only placement.
- Six adjustment/reset cases, checking that manual translation, scale, and
  rotation still affect only the face patch and that reset exactly restores
  the initial render without accumulating color correction or feathering.

Lighting is computed once against the original calibrated scene face, not
against whatever hair or background the guest may move the patch over.

Pixel preservation is checked before the existing final JPEG encoding;
JPEG is lossy and is not expected to preserve byte-identical background pixels.
Matching deliberately limits corrections rather than forcing the guest's
complexion to equal the original person's. It cannot reconstruct detail
lost to clipping, remove an occlusion, or relight strong directional shadows.
