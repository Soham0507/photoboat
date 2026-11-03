# Boat Booth

A self-serve photo booth: choose a boating scene, capture a webcam selfie,
generate a personalized photo with xAI, then download it or scan its QR code.

## Run & operate

- Web workflow: `artifacts/boat-booth: web`
- API workflow: `artifacts/api-server: API Server`
- Frontend check: `pnpm --filter @workspace/boat-booth run typecheck`
- API contract: `lib/api-spec/openapi.yaml`
- Regenerate API helpers: `pnpm --filter @workspace/api-spec run codegen`

## Migration boundaries

- Preserve the imported UI, brand customization bridge, routes, fonts, and assets.
- The imported app already used Vite, not Next.js.
- Photo generation/download endpoints now run on the shared Express API server,
  not Vercel functions or a development-only Vite middleware.
- Connect xAI through workspace Integrations to supply `XAI_API_KEY` server-side.
  Without it, the app displays an explicit configuration error on generation.
- Scene lists and generation history remain browser-memory state as in the
  imported source. Reload clears the gallery. No database is needed to run this
  imported version; durable history is outside this migration's scope.
- The imported version supports photos only. Older backup documentation about
  a database-backed video flow describes code not included in this import.
- QR codes must use the visitor-facing origin, never an internal container/LAN IP.
- `PUBLIC_APP_URL` is the published HTTPS origin used for guest QR downloads,
  including when the booth is being tested in the private development Preview.
  Update it when the project's published primary domain changes.

## Structure

- `artifacts/boat-booth`: frontend, `/` and `/create`
- `artifacts/api-server`: `/api/healthz`, `/api/generate-photo`, `/api/photos`
- `attached_assets`: original boat scene images
- `.migration-backup`: original imported source retained for reference
