import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { request } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
// @ts-ignore Node's native TypeScript test runner requires the source extension.
import photosRouter from "./photos.ts";

test("migrated photo endpoints reject bad input and unsafe download sources", async () => {
  const app = express();
  app.use(express.json({ limit: "15mb" }));
  app.use("/api", photosRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;
  const originalFetch = globalThis.fetch;
  const call = (path: string, body?: object) =>
    new Promise<{ status: number; body: string; headers: IncomingHttpHeaders }>((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1", port, path,
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : {},
      }, (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => resolve({ status: res.statusCode!, body: data, headers: res.headers }));
      });
      req.on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  try {
    const invalid = await call("/api/generate-photo", {});
    assert.equal(invalid.status, 400);
    assert.match(invalid.body, /photoBase64/);
    const missing = await call("/api/photos");
    assert.equal(missing.status, 400);
    for (const src of [
      "invalid-url", "https://example.com/photo.jpg", "http://imgen.x.ai/photo.jpg",
      "https://imgen.x.ai:444/photo.jpg", "https://user:pass@imgen.x.ai/photo.jpg",
    ]) {
      const response = await call(`/api/photos?src=${encodeURIComponent(src)}`);
      assert.equal(response.status, 400, src);
    }
    globalThis.fetch = async () => new Response(new Uint8Array([255, 216, 255, 217]), {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    });
    const image = await call(`/api/photos?src=${encodeURIComponent("https://imgen.x.ai/photo.jpg")}&inline=1`);
    assert.equal(image.status, 200);
    assert.equal(image.headers["content-type"], "image/jpeg");
    assert.match(String(image.headers["content-disposition"]), /^inline;/);
    const download = await call(`/api/photos?src=${encodeURIComponent("https://imgen.x.ai/photo.jpg")}`);
    assert.equal(download.status, 200);
    assert.match(String(download.headers["content-disposition"]), /^attachment;/);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
