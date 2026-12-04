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

function loadDetector(model: DetectionModel): Promise<FaceDetectionInstance> {
  let detector = detectors.get(model);
  if (!detector) {
    detector = (async () => {
      const instance = new FaceDetection({
        locateFile: (file) => `${MODEL_BASE}${file}`,
      });
      instance.setOptions({ model, minDetectionConfidence: 0.5 });
      await instance.initialize();
      return instance;
    })().catch((error) => {
      detectors.delete(model);
      throw error;
    });
    detectors.set(model, detector);
  }
  return detector;
}

/** Load the local face detector before the guest reaches the capture step. */
export function preloadFaceDetector(): void {
  void loadDetector("full").catch(() => {});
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

  const mask = document.createElement("canvas");
  mask.width = patch.width;
  mask.height = patch.height;
  const maskContext = mask.getContext("2d");
  if (!maskContext) throw new Error("Face swapping is unavailable in this browser.");
  maskContext.fillStyle = "#fff";
  maskContext.beginPath();
  maskContext.ellipse(
    patch.width / 2,
    patch.height / 2,
    patch.width * 0.47,
    patch.height * 0.48,
    0,
    0,
    Math.PI * 2,
  );
  maskContext.fill();

  const feather = document.createElement("canvas");
  feather.width = patch.width;
  feather.height = patch.height;
  const featherContext = feather.getContext("2d");
  if (!featherContext) throw new Error("Face swapping is unavailable in this browser.");
  featherContext.filter = `blur(${Math.max(1, Math.round(patch.width * 0.035))}px)`;
  featherContext.drawImage(mask, 0, 0);
  patchContext.globalCompositeOperation = "destination-in";
  patchContext.drawImage(feather, 0, 0);
  patchContext.globalCompositeOperation = "source-over";

  // Align the user's eye line to the target's eye line and replace only that
  // face-sized patch; the target hair, pose, clothing, and scene are retained.
  const x = sceneEyes.x * coverScale + sceneOffsetX;
  const y = sceneEyes.y * coverScale + sceneOffsetY;
  const rotation = eyeAngle(sceneFace, scene) - eyeAngle(sourceFace, source);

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
      context.drawImage(patch, -patch.width / 2, -sceneBounds.height * coverScale * 0.4);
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
  const [photo, scene] = await Promise.all([loadImage(photoDataUrl), loadImage(sceneUrl)]);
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
