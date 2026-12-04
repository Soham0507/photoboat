// Local MediaPipe selfie segmentation and canvas compositing. All model files
// are bundled with the app; guest photos and inference never leave this device.
import { SelfieSegmentation } from "@mediapipe/selfie_segmentation";
import { SCENE_IMAGES } from "@/lib/scenes";

const MODEL_BASE = `${import.meta.env.BASE_URL}models/selfie-segmentation/`;
const OUTPUT_WIDTH = 1200;
const OUTPUT_HEIGHT = 900;

let segmenterPromise: Promise<SelfieSegmentation> | null = null;

function loadSegmenter(): Promise<SelfieSegmentation> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const segmenter = new SelfieSegmentation({
        locateFile: (file) => `${MODEL_BASE}${file}`,
      });
      segmenter.setOptions({ modelSelection: 0, selfieMode: false });
      await segmenter.initialize();
      return segmenter;
    })().catch((error) => {
      segmenterPromise = null;
      throw error;
    });
  }
  return segmenterPromise;
}

/** Load and warm the local segmentation model while a guest chooses a scene. */
export function preloadSegmenter(): void {
  void loadSegmenter().catch(() => {});
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the selected photo or scene."));
    image.src = src;
  });
}

async function getSegmentationMask(image: HTMLImageElement): Promise<CanvasImageSource> {
  const segmenter = await loadSegmenter();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Photo processing took too long. Please try again."));
    }, 45_000);

    segmenter.onResults((results) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(results.segmentationMask);
    });

    segmenter.send({ image }).catch((error: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      reject(error);
    });
  });
}

/**
 * Uses the model's soft foreground confidence (not a binary person/background
 * threshold), so anti-aliased hair and clothing edges blend more naturally.
 */
async function cutoutPerson(image: HTMLImageElement): Promise<HTMLCanvasElement> {
  const [segmentationMask, width, height] = [
    await getSegmentationMask(image),
    image.naturalWidth,
    image.naturalHeight,
  ];
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskContext = maskCanvas.getContext("2d", { willReadFrequently: true });
  if (!maskContext) throw new Error("Photo processing is unavailable in this browser.");
  maskContext.drawImage(segmentationMask, 0, 0, width, height);

  const mask = maskContext.getImageData(0, 0, width, height);
  const { data } = mask;
  let alphaRange = 0;
  let luminanceRange = 0;
  let minAlpha = 255;
  let maxAlpha = 0;
  let minLuminance = 255;
  let maxLuminance = 0;
  for (let i = 0; i < data.length; i += 4) {
    const luminance = Math.round(
      data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114,
    );
    minAlpha = Math.min(minAlpha, data[i + 3]);
    maxAlpha = Math.max(maxAlpha, data[i + 3]);
    minLuminance = Math.min(minLuminance, luminance);
    maxLuminance = Math.max(maxLuminance, luminance);
  }
  alphaRange = maxAlpha - minAlpha;
  luminanceRange = maxLuminance - minLuminance;
  // Depending on browser/GPU, the confidence values may arrive in alpha or
  // grayscale color channels. Detect the channel with actual mask contrast.
  const useAlpha = alphaRange > luminanceRange;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let foregroundPixels = 0;
  const confidence = new Uint8ClampedArray((data.length / 4));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      const offset = pixel * 4;
      const score = useAlpha
        ? data[offset + 3]
        : Math.round(data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114);
      confidence[pixel] = score;
      if (score < 48) continue;
      foregroundPixels += 1;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  const boundsHeight = maxY >= minY ? maxY - minY + 1 : 0;
  const personArea = foregroundPixels / (width * height);
  if (maxX < minX || boundsHeight / height < 0.2 || personArea < 0.025) {
    throw new Error("Couldn't get a clear view of you. Face the camera and step closer so your head and shoulders fill the frame.");
  }

  const smoothMask = maskContext.createImageData(width, height);
  for (let pixel = 0; pixel < confidence.length; pixel += 1) {
    const offset = pixel * 4;
    smoothMask.data[offset] = 255;
    smoothMask.data[offset + 1] = 255;
    smoothMask.data[offset + 2] = 255;
    smoothMask.data[offset + 3] = confidence[pixel];
  }
  maskContext.putImageData(smoothMask, 0, 0);

  // The model's native mask is soft already; a very small feather hides
  // resampling jaggies without erasing fine hair/clothing detail.
  const bboxSize = Math.max(maxX - minX, boundsHeight, 1);
  const edgeFeather = Math.min(3, Math.max(1, Math.round(bboxSize * 0.002)));
  const featheredMask = document.createElement("canvas");
  featheredMask.width = width;
  featheredMask.height = height;
  const featherContext = featheredMask.getContext("2d");
  if (!featherContext) throw new Error("Photo processing is unavailable in this browser.");
  featherContext.filter = `blur(${edgeFeather}px)`;
  featherContext.drawImage(maskCanvas, 0, 0);

  const photoCanvas = document.createElement("canvas");
  photoCanvas.width = width;
  photoCanvas.height = height;
  const photoContext = photoCanvas.getContext("2d");
  if (!photoContext) throw new Error("Photo processing is unavailable in this browser.");
  photoContext.drawImage(image, 0, 0);
  photoContext.globalCompositeOperation = "destination-in";
  photoContext.drawImage(featheredMask, 0, 0);

  // Retain some shoulder room around the person while cropping background.
  const pad = Math.round(bboxSize * 0.06);
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropRight = Math.min(width, maxX + pad + 1);
  const cropBottom = Math.min(height, maxY + pad + 1);
  const cutout = document.createElement("canvas");
  cutout.width = cropRight - cropX;
  cutout.height = cropBottom - cropY;
  const cutoutContext = cutout.getContext("2d");
  if (!cutoutContext) throw new Error("Photo processing is unavailable in this browser.");
  cutoutContext.imageSmoothingEnabled = true;
  cutoutContext.imageSmoothingQuality = "high";
  cutoutContext.drawImage(
    photoCanvas, cropX, cropY, cutout.width, cutout.height,
    0, 0, cutout.width, cutout.height,
  );
  return cutout;
}

function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  width: number,
  height: number,
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  context.drawImage(
    image,
    (image.naturalWidth - sourceWidth) / 2,
    (image.naturalHeight - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    0,
    0,
    width,
    height,
  );
}

/** Locally segments a person and places them into the selected boating scene. */
export async function generateOfflinePhoto(photoDataUrl: string, sceneId: string): Promise<string> {
  const sceneUrl = SCENE_IMAGES[sceneId];
  if (!sceneUrl) throw new Error("Choose a valid scene before generating your photo.");
  const [photo, sceneImage] = await Promise.all([loadImage(photoDataUrl), loadImage(sceneUrl)]);
  const cutout = await cutoutPerson(photo);

  const output = document.createElement("canvas");
  output.width = OUTPUT_WIDTH;
  output.height = OUTPUT_HEIGHT;
  const context = output.getContext("2d");
  if (!context) throw new Error("Photo processing is unavailable in this browser.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  drawCover(context, sceneImage, OUTPUT_WIDTH, OUTPUT_HEIGHT);

  const scale = Math.min(2.2, (OUTPUT_HEIGHT * 0.92) / cutout.height);
  const drawWidth = cutout.width * scale;
  const drawHeight = cutout.height * scale;
  context.drawImage(
    cutout,
    (OUTPUT_WIDTH - drawWidth) / 2,
    OUTPUT_HEIGHT - drawHeight,
    drawWidth,
    drawHeight,
  );
  return output.toDataURL("image/jpeg", 0.92);
}
