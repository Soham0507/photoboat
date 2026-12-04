// Swap only a face into the selected scene. Face detection, cropping, and
// blending happen locally in the browser; guest photos are never uploaded.
import { FaceDetection, type Detection, type Results } from "@mediapipe/face_detection";
import { SCENE_IMAGES, SCENE_FACE_TARGETS } from "@/lib/scenes";
import { normalizeFaceAdjustments, type FaceAdjustments } from "./face-placement";

export { DEFAULT_FACE_ADJUSTMENTS, type FaceAdjustments } from "./face-placement";

export interface PreparedFacePhoto {
  /** Repaint from the untouched scene and face crop, never a prior JPEG. */
  render(adjustments?: Partial<FaceAdjustments>): string;
}

const MODEL_BASE = `${import.meta.env.BASE_URL}models/face-detection/`;
const OUTPUT_WIDTH = 1200;
const OUTPUT_HEIGHT = 900;
const MIN_SOURCE_FACE_SIZE = 28;

type DetectionModel = "short" | "full";
type FaceDetectionInstance = InstanceType<typeof FaceDetection>;
type Face = Detection;

const detectors = new Map<DetectionModel, Promise<FaceDetectionInstance>>();
const sceneImages = new Map<string, Promise<HTMLImageElement>>();

function loadDetector(model: DetectionModel): Promise<FaceDetectionInstance> {
  let detector = detectors.get(model);
  if (!detector) {
    detector = (async () => {
      const instance = new FaceDetection({
        locateFile: (file) => `${MODEL_BASE}${file}`,
      });
      instance.setOptions({ model, minDetectionConfidence: 0.5 });
      await instance.initialize();
      // MediaPipe applies some model options lazily on the first frame.
      // Complete that step while preparing, not after the guest disconnects.
      const warmup = document.createElement("canvas");
      warmup.width = 32;
      warmup.height = 32;
      instance.onResults(() => {});
      await instance.send({ image: warmup });
      return instance;
    })().catch((error) => {
      detectors.delete(model);
      throw error;
    });
    detectors.set(model, detector);
  }
  return detector;
}

/** Keep fixed assets in this tab; never cache guest uploads or output photos. */
function loadSceneImage(sceneId: string): Promise<HTMLImageElement> {
  const sceneUrl = SCENE_IMAGES[sceneId];
  if (!sceneUrl) return Promise.reject(new Error("Choose a valid boating scene."));
  let image = sceneImages.get(sceneId);
  if (!image) {
    image = loadImage(sceneUrl).catch((error) => {
      sceneImages.delete(sceneId);
      throw error;
    });
    sceneImages.set(sceneId, image);
  }
  return image;
}

/** Resolves only after every scene and the initialized local model are ready. */
export async function prepareOfflineAssets(): Promise<void> {
  await Promise.all([
    loadDetector("full"),
    ...Object.keys(SCENE_IMAGES).map(loadSceneImage),
  ]);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the selected photo or scene."));
    image.src = src;
  });
}

async function detectFaces(
  image: HTMLImageElement,
  model: DetectionModel,
): Promise<Results["detections"]> {
  const detector = await loadDetector(model);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Face detection took too long. Please try again."));
    }, 30_000);
    detector.onResults((results) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(results.detections);
    });
    detector.send({ image }).catch((error: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      reject(error);
    });
  });
}

function largestFace(
  faces: Results["detections"],
  image: HTMLImageElement,
  minSize: number,
): Face | null {
  return faces
    .filter((face) => (
      face.boundingBox.width * image.naturalWidth >= minSize
      && face.boundingBox.height * image.naturalHeight >= minSize
    ))
    .sort((a, b) => (
      b.boundingBox.width * b.boundingBox.height
      - a.boundingBox.width * a.boundingBox.height
    ))[0] ?? null;
}

function faceBounds(face: Face, image: HTMLImageElement) {
  const box = face.boundingBox;
  return {
    x: (box.xCenter - box.width / 2) * image.naturalWidth,
    y: (box.yCenter - box.height / 2) * image.naturalHeight,
    width: box.width * image.naturalWidth,
    height: box.height * image.naturalHeight,
  };
}

function eyeAngle(face: Face, image: HTMLImageElement): number {
  const [firstEye, secondEye] = face.landmarks;
  if (!firstEye || !secondEye) return 0;
  return Math.atan2(
    (secondEye.y - firstEye.y) * image.naturalHeight,
    (secondEye.x - firstEye.x) * image.naturalWidth,
  );
}

function eyeCenter(face: Face, image: HTMLImageElement) {
  const [firstEye, secondEye] = face.landmarks;
  const bounds = faceBounds(face, image);
  if (!firstEye || !secondEye) {
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height * 0.42 };
  }
  return {
    x: ((firstEye.x + secondEye.x) / 2) * image.naturalWidth,
    y: ((firstEye.y + secondEye.y) / 2) * image.naturalHeight,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const luminance = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Measure cheeks, not hair, sunglasses, eyes, or mouth. Trim extreme lighting
 * outliers and ignore transparent pixels (including an out-of-frame selfie).
 * No skin-color threshold: the same sampling works for different skin tones.
 */
function faceTone(image: ImageData) {
  const samples: { luma: number; red: number; blue: number }[] = [];
  let informative = 0;
  const stride = Math.max(1, Math.floor(Math.sqrt(image.width * image.height / 4096)));
  for (let y = 0; y < image.height; y += stride) {
    const ny = (y + 0.5 - image.height / 2) / (image.height * 0.48);
    if (ny < 0.02 || ny > 0.52) continue;
    for (let x = 0; x < image.width; x += stride) {
      const nx = Math.abs((x + 0.5 - image.width / 2) / (image.width * 0.47));
      if (nx < 0.25 || nx > 0.78 || nx * nx + ny * ny > 0.72) continue;
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] < 250) continue;
      const luma = luminance(image.data[i], image.data[i + 1], image.data[i + 2]);
      // Keep clipped pixels in the exposure estimate: excluding highlights
      // biases an overexposed face darker and can incorrectly brighten it.
      if (luma >= 12 && luma <= 245) informative++;
      samples.push({ luma, red: image.data[i] - luma, blue: image.data[i + 2] - luma });
    }
  }
  if (samples.length < 8 || informative < samples.length * 0.2) return null;
  samples.sort((a, b) => a.luma - b.luma);
  const trim = Math.floor(samples.length * 0.15);
  const middle = samples.slice(trim, samples.length - trim);
  return middle.reduce((tone, sample) => ({
    luma: tone.luma + sample.luma / middle.length,
    red: tone.red + sample.red / middle.length,
    blue: tone.blue + sample.blue / middle.length,
  }), { luma: 0, red: 0, blue: 0 });
}

/** Only the source patch is changed; the scene pixels are read-only. */
function matchFaceLighting(patch: ImageData, reference: ImageData): void {
  const sourceTone = faceTone(patch);
  const targetTone = faceTone(reference);
  // Bounded exposure/chroma corrections retain the guest's skin tone and
  // facial detail instead of copying the original person's complexion.
  const exposure = sourceTone && targetTone
    ? clamp(targetTone.luma / sourceTone.luma, 0.65, 1.55) : 1;
  const redShift = sourceTone && targetTone
    ? clamp((targetTone.red - sourceTone.red) * 0.55, -12, 12) : 0;
  const blueShift = sourceTone && targetTone
    ? clamp((targetTone.blue - sourceTone.blue) * 0.55, -12, 12) : 0;
  for (let y = 0; y < patch.height; y++) {
    const ny = (y + 0.5 - patch.height / 2) / (patch.height * 0.48);
    for (let x = 0; x < patch.width; x++) {
      const i = (y * patch.width + x) * 4;
      const nx = (x + 0.5 - patch.width / 2) / (patch.width * 0.47);
      const radius = Math.hypot(nx, ny);
      // Compact smoothstep feather: unlike a blurred mask, alpha is exactly
      // zero outside the face ellipse, including on very small scene faces.
      const edge = clamp((1 - radius) / 0.28, 0, 1);
      patch.data[i + 3] = Math.round(patch.data[i + 3] * edge * edge * (3 - 2 * edge));
      if (!patch.data[i + 3]) continue;
      const r = patch.data[i];
      const g = patch.data[i + 1];
      const b = patch.data[i + 2];
      const luma = luminance(r, g, b);
      const adjusted = luma + clamp(luma * (exposure - 1), -42, 42) * 0.8;
      // Preserve luminance when shifting red/blue chroma.
      patch.data[i] = clamp(adjusted + (r - luma) + redShift, 0, 255);
      patch.data[i + 1] = clamp(
        adjusted + (g - luma) - (0.2126 * redShift + 0.0722 * blueShift) / 0.7152, 0, 255,
      );
      patch.data[i + 2] = clamp(adjusted + (b - luma) + blueShift, 0, 255);
    }
  }
}

function makeFacePatch(
  source: HTMLImageElement,
  sourceFace: Face,
  scene: HTMLImageElement,
  sceneFace: Face,
): PreparedFacePhoto {
  const sourceBounds = faceBounds(sourceFace, source);
  const sceneBounds = faceBounds(sceneFace, scene);
  const sourceEyes = eyeCenter(sourceFace, source);
  const sceneEyes = eyeCenter(sceneFace, scene);
  const coverScale = Math.max(OUTPUT_WIDTH / scene.naturalWidth, OUTPUT_HEIGHT / scene.naturalHeight);
  const sceneOffsetX = (OUTPUT_WIDTH - scene.naturalWidth * coverScale) / 2;
  const sceneOffsetY = (OUTPUT_HEIGHT - scene.naturalHeight * coverScale) / 2;

  // Crop only the face, not the head, neck, or torso. Use the eye center as
  // the anchor so a slightly tilted selfie is aligned to the scene's face.
  const sourceCrop = {
    x: sourceEyes.x - sourceBounds.width * 0.5,
    y: sourceEyes.y - sourceBounds.height * 0.4,
    width: sourceBounds.width,
    height: sourceBounds.height * 1.05,
  };
  const targetWidth = sceneBounds.width * coverScale;
  const targetHeight = sceneBounds.height * coverScale * 1.05;
  const patch = document.createElement("canvas");
  patch.width = Math.max(1, Math.round(targetWidth));
  patch.height = Math.max(1, Math.round(targetHeight));
  const patchContext = patch.getContext("2d");
  if (!patchContext) throw new Error("Face swapping is unavailable in this browser.");
  patchContext.imageSmoothingEnabled = true;
  patchContext.imageSmoothingQuality = "high";
  patchContext.drawImage(
    source,
    sourceCrop.x,
    sourceCrop.y,
    sourceCrop.width,
    sourceCrop.height,
    0,
    0,
    patch.width,
    patch.height,
  );

  // Align the user's eye line to the target's eye line and replace only that
  // face-sized patch; the target hair, pose, clothing, and scene are retained.
  const x = sceneEyes.x * coverScale + sceneOffsetX;
  const y = sceneEyes.y * coverScale + sceneOffsetY;
  const rotation = eyeAngle(sceneFace, scene) - eyeAngle(sourceFace, source);

  const sceneCanvas = document.createElement("canvas");
  sceneCanvas.width = OUTPUT_WIDTH;
  sceneCanvas.height = OUTPUT_HEIGHT;
  const sceneContext = sceneCanvas.getContext("2d");
  if (!sceneContext) throw new Error("Face swapping is unavailable in this browser.");
  sceneContext.drawImage(scene, sceneOffsetX, sceneOffsetY, scene.naturalWidth * coverScale, scene.naturalHeight * coverScale);
  // Sample the calibrated face footprint, including cover crop and automatic
  // rotation, before painting anything. Keep this lighting reference stable
  // while guests adjust placement, so moving toward hair/water cannot change
  // their complexion. Correct the untouched source patch only once.
  const reference = document.createElement("canvas");
  reference.width = patch.width;
  reference.height = patch.height;
  const referenceContext = reference.getContext("2d");
  if (!referenceContext) throw new Error("Face swapping is unavailable in this browser.");
  const eyeOffsetY = sceneBounds.height * coverScale * 0.4;
  referenceContext.translate(patch.width / 2, eyeOffsetY);
  referenceContext.rotate(-rotation);
  referenceContext.translate(-x, -y);
  referenceContext.drawImage(sceneCanvas, 0, 0);
  const pixels = patchContext.getImageData(0, 0, patch.width, patch.height);
  matchFaceLighting(pixels, referenceContext.getImageData(0, 0, patch.width, patch.height));
  patchContext.putImageData(pixels, 0, 0);

  return {
    render(adjustments = {}) {
      const placement = normalizeFaceAdjustments(adjustments);
      const output = document.createElement("canvas");
      output.width = OUTPUT_WIDTH;
      output.height = OUTPUT_HEIGHT;
      const context = output.getContext("2d");
      if (!context) throw new Error("Face swapping is unavailable in this browser.");
      context.drawImage(scene, sceneOffsetX, sceneOffsetY, scene.naturalWidth * coverScale, scene.naturalHeight * coverScale);
      context.save();
      context.translate(
        x + placement.offsetX * targetWidth,
        y + placement.offsetY * targetHeight,
      );
      context.rotate(rotation + placement.rotation * Math.PI / 180);
      context.scale(placement.scale, placement.scale);
      // Only the face patch moves. Hair, clothing, body and scene stay fixed.
      // The eye center sits 0.4 face-heights down from the crop's top.
      context.drawImage(patch, -patch.width / 2, -eyeOffsetY);
      context.restore();
      return output.toDataURL("image/jpeg", 0.92);
    },
  };
}

/**
 * Crops the user's largest visible face and blends it over the marked face
 * in the selected scene. No body segmentation or full-person overlay occurs.
 */
export async function prepareOfflinePhoto(photoDataUrl: string, sceneId: string): Promise<PreparedFacePhoto> {
  const sceneUrl = SCENE_IMAGES[sceneId];
  const target = SCENE_FACE_TARGETS[sceneId];
  if (!sceneUrl || !target) throw new Error("Choose a valid scene before generating your photo.");
  const [photo, scene] = await Promise.all([loadImage(photoDataUrl), loadSceneImage(sceneId)]);
  const sourceDetections = await detectFaces(photo, "full");
  const sourceFace = largestFace(sourceDetections, photo, MIN_SOURCE_FACE_SIZE);
  if (!sourceFace) {
    throw new Error("We couldn't find a clear face in your photo. Face the camera and try again.");
  }
  const [x, y, width, height] = target.bounds;
  const sceneFace: Face = {
    boundingBox: {
      xCenter: (x + width / 2) / scene.naturalWidth,
      yCenter: (y + height / 2) / scene.naturalHeight,
      width: width / scene.naturalWidth,
      height: height / scene.naturalHeight,
      rotation: 0,
      rectId: 0,
    },
    landmarks: target.eyes.map(([eyeX, eyeY]) => ({
      x: eyeX / scene.naturalWidth, y: eyeY / scene.naturalHeight, z: 0,
    })),
  };
  return makeFacePatch(photo, sourceFace, scene, sceneFace);
}

/** Compatibility wrapper for callers that only need automatic placement. */
export async function generateOfflinePhoto(photoDataUrl: string, sceneId: string): Promise<string> {
  return (await prepareOfflinePhoto(photoDataUrl, sceneId)).render();
}
