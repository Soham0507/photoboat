import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

const require = createRequire(import.meta.url);
const faceDetectionPackage = path.dirname(
  require.resolve("@mediapipe/face_detection"),
);
const mediaPipePublicDir = path.resolve(
  import.meta.dirname,
  "public/models/face-detection",
);
const mediaPipeFiles = new Set([
  ".binarypb",
  ".data",
  ".js",
  ".tflite",
  ".wasm",
]);

function localFaceDetectionAssets() {
  const copyAssets = (destination: string) => {
    fs.mkdirSync(destination, { recursive: true });
    for (const file of fs.readdirSync(faceDetectionPackage)) {
      if (!mediaPipeFiles.has(path.extname(file))) continue;
      fs.copyFileSync(
        path.join(faceDetectionPackage, file),
        path.join(destination, file),
      );
    }
  };
  const removeOldModelAssets = (publicRoot: string) => {
    fs.rmSync(path.join(publicRoot, "models/bodypix"), { recursive: true, force: true });
    fs.rmSync(path.join(publicRoot, "models/selfie-segmentation"), { recursive: true, force: true });
  };

  return {
    name: "local-face-detection-assets",
    configureServer() {
      removeOldModelAssets(path.resolve(import.meta.dirname, "public"));
      copyAssets(mediaPipePublicDir);
    },
    closeBundle() {
      const builtPublicDir = path.resolve(import.meta.dirname, "dist/public");
      removeOldModelAssets(builtPublicDir);
      copyAssets(path.join(builtPublicDir, "models/face-detection"));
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
      localFaceDetectionAssets(),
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
