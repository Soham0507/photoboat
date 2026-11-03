export function photoLinks(sourceUrl: string, publicAppUrl?: string) {
  const downloadPath = `/api/photos?src=${encodeURIComponent(sourceUrl)}`;
  // Display through the same origin: browser image loading never depends on
  // cross-origin image-host permissions, and downloads use the same bytes.
  const photoUrl = `${downloadPath}&inline=1`;
  if (!publicAppUrl) return { photoUrl, downloadUrl: downloadPath };
  const origin = new URL(publicAppUrl);
  if (origin.protocol !== "https:") throw new Error("PUBLIC_APP_URL must use HTTPS");
  return { photoUrl, downloadUrl: new URL(downloadPath, origin.origin).href };
}
