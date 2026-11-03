import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

export default defineConfig(async () => {
  const port = Number(process.env.PORT);
  return {
    base: process.env.BASE_PATH || "/",
    plugins: [
      react(),
      tailwindcss(),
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
