# Boat Booth

A self-serve photo booth: choose one of six boating scenes, capture a webcam
selfie or upload a photo, and download a locally composited photo.

## Current photo-generation decision

- The user chose the complete update from `Soham0507/photoboat`, including
  offline client-side generation rather than xAI, then clarified that the
  correct result is a face-only crop and swap.
- **Why:** The user clarified: “you have to just crop an swap the human face.”
- **How to apply:** Detect the user's face and use the marked face in the chosen
  scene, align and softly blend only the cropped face, and preserve the scene's
  existing hair, body, pose, and background. Do not cut out or paste the whole
  person. Do not restore paid image generation or promise phone QR downloads
  without a new request.
- MediaPipe face-detection WASM/model files are copied from the package into
  `public/models/face-detection` by the Vite config, so inference has no CDN
  dependency. Detection and compositing happen on-device; guest photos are not
  uploaded or sent to xAI.
  The app page, model, fonts, and scene assets must load before local processing
  can run; this is not an installable offline PWA.
- The Create page warms the model with an initial frame and retains all six
  scene images before showing its offline-processing readiness message. This
  readiness applies to the current open tab, not offline reopening of the site.
- Booth queries and mutations operate on local memory/Canvas. They must run
  even when the browser reports no internet; do not apply online-only request
  defaults to these operations.
- Results and history are in browser memory. Reloading clears them, so guests
  must download their photo before leaving or refreshing.
- Phone QR download is unavailable in this version: a browser-local data URL
  is not accessible from another device.

## Run & operate

- Web workflow: `artifacts/boat-booth: web`
- API workflow: `artifacts/api-server: API Server`
- Frontend check: `pnpm --filter @workspace/boat-booth run typecheck`
- API contract: `lib/api-spec/openapi.yaml`
- Regenerate API helpers: `pnpm --filter @workspace/api-spec run codegen`

## Migration boundaries

- Preserve the imported UI, brand customization bridge, routes, fonts, and assets.
- The imported app already used Vite, not Next.js.
- Legacy xAI generation/download endpoints remain in the shared Express API
  server for compatibility, but the current frontend does not call them.
  `XAI_API_KEY` is not required for the offline frontend.
- Scene lists and generation history remain browser-memory state as in the
  imported source. Reload clears the gallery. No database is needed to run this
  imported version; durable history is outside this migration's scope.
- The imported version supports photos only. Older backup documentation about
  a database-backed video flow describes code not included in this import.
- If hosted photo downloads return in future, QR codes must use a public HTTPS
  origin, never an internal address, private Preview URL, or browser data URL.

## Structure

- `artifacts/boat-booth`: frontend, `/` and `/create`
- `artifacts/api-server`: `/api/healthz`, `/api/generate-photo`, `/api/photos`
- `attached_assets`: original boat scene images
- `.migration-backup`: original imported source retained for reference
