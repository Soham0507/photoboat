import { Router } from "express";
// @ts-ignore Native Node test runner resolves TypeScript sources by extension.
import { photoLinks } from "../lib/photo-links.ts";

const router = Router();

router.post("/generate-photo", async (req, res) => {
  const { photoBase64, sceneDescription } = req.body || {};
  if (typeof photoBase64 !== "string" || !/^data:image\/(?:jpeg|png|webp);base64,/.test(photoBase64)) {
    res.status(400).json({ error: "Missing or invalid photoBase64." });
    return;
  }
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "Photo generation is not configured. Connect xAI in workspace Integrations before generating photos." });
    return;
  }
  try {
    const upstream = await fetch("https://api.x.ai/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "grok-imagine-image",
        prompt: `Photorealistically place the person from the attached photo into this scene: ${typeof sceneDescription === "string" ? sceneDescription : "a beautiful day out on the water"}. Preserve their face, identity, and body pose exactly. Natural lighting, high quality, cinematic.`,
        image: { type: "image_url", image_url: photoBase64 },
        n: 1,
        response_format: "url",
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!upstream.ok) {
      req.log.warn({ status: upstream.status }, "xAI image generation failed");
      res.status(502).json({ error: `xAI image generation failed (${upstream.status}). Please try again later.` });
      return;
    }
    const result = await upstream.json() as { data?: Array<{ url?: string }> };
    const photoUrl = result?.data?.[0]?.url;
    if (typeof photoUrl !== "string") {
      res.status(502).json({ error: "xAI response had no image URL." });
      return;
    }
    res.json(photoLinks(photoUrl, process.env.PUBLIC_APP_URL));
  } catch (err) {
    req.log.error({ err }, "Photo generation request failed");
    res.status(502).json({ error: "Photo generation could not be completed. Please try again." });
  }
});

router.get("/photos", async (req, res) => {
  const src = req.query.src;
  if (typeof src !== "string") {
    res.status(400).send("Missing src");
    return;
  }
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    res.status(400).send("Invalid src");
    return;
  }
  if (url.protocol !== "https:" || url.hostname !== "imgen.x.ai" || url.port || url.username || url.password) {
    res.status(400).send("Invalid source host");
    return;
  }
  try {
    // Follow image-host redirects without turning this into an arbitrary URL
    // proxy. Every hop must remain on the approved HTTPS image host.
    let upstream: Response | undefined;
    for (let hop = 0; hop < 4; hop += 1) {
      upstream = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30000) });
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
      const location = upstream.headers.get("location");
      if (!location) throw new Error("Image redirect has no location");
      url = new URL(location, url);
      if (url.protocol !== "https:" || url.hostname !== "imgen.x.ai" || url.port || url.username || url.password) {
        throw new Error("Image redirect is not on the approved host");
      }
    }
    if (!upstream) throw new Error("Image host did not respond");
    if (!upstream.ok) {
      res.status(502).send("Upstream fetch failed");
      return;
    }
    const contentType = upstream.headers.get("content-type") || "";
    if (!/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(contentType)) {
      res.status(502).send("The generated photo is not available as an image");
      return;
    }
    res.setHeader("Content-Type", contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `${req.query.inline === "1" ? "inline" : "attachment"}; filename="boat-booth-photo.jpg"`);
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    req.log.error({ err }, "Photo download failed");
    res.status(502).send("Photo download could not be completed");
  }
});

export default router;
