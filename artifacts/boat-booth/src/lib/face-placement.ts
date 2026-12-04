/** Offsets are relative to the calibrated target face, not the whole image. */
export interface FaceAdjustments {
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation: number;
}

export const DEFAULT_FACE_ADJUSTMENTS: Readonly<FaceAdjustments> = Object.freeze({
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  rotation: 0,
});

export function normalizeFaceAdjustments(
  adjustments: Partial<FaceAdjustments> = {},
): FaceAdjustments {
  const clamp = (value: number | undefined, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, value))
      : fallback;
  return {
    offsetX: clamp(adjustments.offsetX, 0, -0.5, 0.5),
    offsetY: clamp(adjustments.offsetY, 0, -0.5, 0.5),
    scale: clamp(adjustments.scale, 1, 0.65, 1.5),
    rotation: clamp(adjustments.rotation, 0, -45, 45),
  };
}
