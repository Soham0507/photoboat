import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native TypeScript runner requires the source extension.
import { photoLinks } from "./photo-links.ts";

test("photo preview is same-origin and phone QR links use the public site", () => {
  const source = "https://imgen.x.ai/example.jpg?token=a+b&name=photo";
  const links = photoLinks(source, "https://booth.example.com");
  assert.equal(new URL(links.downloadUrl).origin, "https://booth.example.com");
  assert.equal(new URL(links.downloadUrl).searchParams.get("src"), source);
  assert.ok(links.photoUrl.startsWith("/api/photos?"));
  assert.equal(new URL(links.photoUrl, "https://preview.example.com").searchParams.get("inline"), "1");
});

test("unconfigured sharing remains relative, and non-HTTPS public URLs are rejected", () => {
  assert.ok(photoLinks("https://imgen.x.ai/example.jpg").downloadUrl.startsWith("/api/photos?"));
  assert.throws(() => photoLinks("https://imgen.x.ai/example.jpg", "http://localhost"));
});
