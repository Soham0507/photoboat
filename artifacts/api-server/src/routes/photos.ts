import { Router } from "express";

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
    // Relative same-origin URL works in preview and after publishing. The client
    // expands it to the visitor-facing origin before encoding a phone QR code.
    res.json({ photoUrl, downloadUrl: `/api/photos?src=${encodeURIComponent(photoUrl)}` });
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
    const upstream = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) });
    if (!upstream.ok) {
      res.status(502).send("Upstream fetch failed");
      return;
    }
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/jpeg");
    res.setHeader("Content-Disposition", 'attachment; filename="boat-booth-photo.jpg"');
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    req.log.error({ err }, "Photo download failed");
    res.status(502).send("Photo download could not be completed");
  }
});

export default router;
