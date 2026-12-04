import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

const require = createRequire(import.meta.url);
const selfieSegmentationPackage = path.dirname(
  require.resolve("@mediapipe/selfie_segmentation"),
);
const mediaPipePublicDir = path.resolve(
  import.meta.dirname,
  "public/models/selfie-segmentation",
);
const mediaPipeFiles = new Set([
  ".binarypb",
  ".data",
  ".js",
  ".tflite",
  ".wasm",
]);

function localSelfieSegmentationAssets() {
  const copyAssets = (destination: string) => {
    fs.mkdirSync(destination, { recursive: true });
    for (const file of fs.readdirSync(selfieSegmentationPackage)) {
      if (!mediaPipeFiles.has(path.extname(file))) continue;
      fs.copyFileSync(
        path.join(selfieSegmentationPackage, file),
        path.join(destination, file),
      );
    }
  };
  const removeOldBodyPixAssets = (publicRoot: string) => {
    fs.rmSync(path.join(publicRoot, "models/bodypix"), {
      recursive: true,
      force: true,
    });
  };

  return {
    name: "local-selfie-segmentation-assets",
    configureServer() {
      removeOldBodyPixAssets(path.resolve(import.meta.dirname, "public"));
      copyAssets(mediaPipePublicDir);
    },
    closeBundle() {
      const builtPublicDir = path.resolve(import.meta.dirname, "dist/public");
      removeOldBodyPixAssets(builtPublicDir);
      copyAssets(path.join(builtPublicDir, "models/selfie-segmentation"));
    },
  };
}

export default defineConfig(async () => {
  const port = Number(process.env.PORT);
  return {
    base: process.env.BASE_PATH || "/",
    plugins: [
      react(),
      tailwindcss(),
      localSelfieSegmentationAssets(),
      runtimeErrorOverlay(),
      ...(process.env.NODE_ENV !== "production" && process.env.REPL_ID
        ? [
            await import("@replit/vite-plugin-cartographer").then((m) =>
              m.cartographer({ root: path.resolve(import.meta.dirname, "../..") }),
            ),
            await import("@replit/vite-plugin-dev-banner").then((m) => m.devBanner()),
          ]
        : []),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
        "@assets": path.resolve(import.meta.dirname, "../../attached_assets"),
        "@workspace/api-client-react": path.resolve(import.meta.dirname, "src/stub-api-client.tsx"),
      },
      dedupe: ["react", "react-dom"],
    },
    root: import.meta.dirname,
    build: { outDir: "dist/public", emptyOutDir: true },
    server: {
      port, host: "0.0.0.0", strictPort: true, allowedHosts: true,
      fs: { allow: [path.resolve(import.meta.dirname, "../..")] },
    },
    preview: { port, host: "0.0.0.0", allowedHosts: true },
  };
});
