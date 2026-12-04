---
name: MediaPipe browser runtime
description: Avoid colliding WASM runtimes when changing local face detection.
---

Use one MediaPipe face-detection instance and process frames sequentially.
Do not initialize separate short-range and full-range detectors concurrently.

**Why:** The legacy JavaScript solution shares browser-global WASM state;
parallel detector initialization aborted the runtime even though each detector
was a separate JavaScript object.

**How to apply:** Reuse the full-range detector for source photos. Fixed scene
face landmarks avoid unnecessary second-detector inference and reliably target
small faces and the intended person in group scenes.
