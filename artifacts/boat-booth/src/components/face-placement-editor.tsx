import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, RotateCcw, SlidersHorizontal, AlertTriangle } from "lucide-react";
import {
  DEFAULT_FACE_ADJUSTMENTS,
  type FaceAdjustments,
  type PreparedFacePhoto,
} from "@/lib/offline-compositor";

type Props = {
  facePreview: PreparedFacePhoto;
  /** url = adjusted full-res render, or null when untouched (use original). */
  onPreviewChange: (url: string | null) => void;
  /** true while the current adjustments failed to render (download must be blocked). */
  onErrorChange: (hasError: boolean) => void;
};

type SliderDef = {
  key: keyof FaceAdjustments;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  accent: string;
};

const pct = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;

const SLIDERS: SliderDef[] = [
  { key: "offsetX", label: "horizontal", min: -0.5, max: 0.5, step: 0.01, format: pct, accent: "#3FC6FF" },
  { key: "offsetY", label: "vertical", min: -0.5, max: 0.5, step: 0.01, format: pct, accent: "#FF7AD9" },
  { key: "scale", label: "size", min: 0.65, max: 1.5, step: 0.01, format: (v) => `${Math.round(v * 100)}%`, accent: "#FFD23F" },
  { key: "rotation", label: "angle", min: -45, max: 45, step: 1, format: (v) => `${v > 0 ? "+" : ""}${Math.round(v)}°`, accent: "#FF6B4A" },
];

const isDefault = (a: FaceAdjustments) =>
  (Object.keys(DEFAULT_FACE_ADJUSTMENTS) as (keyof FaceAdjustments)[]).every(
    (k) => Math.abs(a[k] - DEFAULT_FACE_ADJUSTMENTS[k]) < 1e-6,
  );

export function FacePlacementEditor({ facePreview, onPreviewChange, onErrorChange }: Props) {
  const [open, setOpen] = useState(false);
  const [adj, setAdj] = useState<FaceAdjustments>({ ...DEFAULT_FACE_ADJUSTMENTS });
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const previewRef = useRef(onPreviewChange);
  previewRef.current = onPreviewChange;
  const errorRef = useRef(onErrorChange);
  errorRef.current = onErrorChange;
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    if (isDefault(adj)) {
      setRendering(false);
      setError(null);
      errorRef.current(false);
      previewRef.current(null);
      return;
    }
    // Block download immediately: the previous render no longer matches the sliders.
    setRendering(true);
    errorRef.current(true);
    const timer = window.setTimeout(() => {
      if (id !== requestId.current) return;
      try {
        const url = facePreview.render(adj);
        if (id !== requestId.current) return;
        setError(null);
        previewRef.current(url);
        errorRef.current(false);
      } catch (err) {
        if (id !== requestId.current) return;
        setError(err instanceof Error ? err.message : "That placement could not be rendered.");
        errorRef.current(true);
      } finally {
        if (id === requestId.current) setRendering(false);
      }
    }, 70);
    return () => window.clearTimeout(timer);
  }, [adj, facePreview, retryTick]);

  const adjusted = !isDefault(adj);
  const resetAll = () => setAdj({ ...DEFAULT_FACE_ADJUSTMENTS });

  return (
    <div
      className="rounded-[24px] bg-white"
      style={{ border: "3px solid #061A2E", boxShadow: "6px 6px 0 #3FC6FF" }}
      data-testid="panel-face-placement"
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="face-placement-controls"
        className="w-full flex items-center justify-between gap-3 text-left"
        style={{ padding: "16px 20px", background: "none", border: "none" }}
        data-testid="button-toggle-face-placement"
      >
        <span className="inline-flex items-center gap-2 font-extrabold lowercase" style={{ fontSize: 17 }}>
          <SlidersHorizontal className="w-5 h-5" style={{ color: "#FF6B4A" }} />
          fine-tune face placement
          {adjusted && (
            <span
              className="bb-mono rounded-full"
              style={{ fontSize: 11, padding: "3px 9px", background: "var(--bb-lime)", border: "2px solid #061A2E", transform: "rotate(-3deg)" }}
              data-testid="status-face-adjusted"
            >
              adjusted
            </span>
          )}
        </span>
        <ChevronDown className="w-5 h-5 transition-transform duration-200" style={{ transform: open ? "rotate(180deg)" : "none" }} />
      </button>

      {open && (
        <div id="face-placement-controls" className="flex flex-col gap-4 animate-in fade-in slide-in-from-top-2" style={{ padding: "0 20px 20px" }}>
          <p className="bb-mono m-0" style={{ fontSize: 12, color: "#3A5670" }}>
            optional. nudge your face into place, the preview updates live.
          </p>
          {SLIDERS.map((s) => {
            const value = adj[s.key];
            const fill = ((value - s.min) / (s.max - s.min)) * 100;
            const changed = Math.abs(value - DEFAULT_FACE_ADJUSTMENTS[s.key]) > 1e-6;
            const inputId = `face-${s.key}`;
            return (
              <div key={s.key} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor={inputId} className="font-extrabold lowercase" style={{ fontSize: 14 }}>
                    {s.label}
                  </label>
                  <span
                    className="bb-mono rounded-full transition-colors"
                    style={{ fontSize: 12, padding: "2px 8px", background: changed ? s.accent : "#F2FBFF", border: "2px solid #061A2E" }}
                    data-testid={`text-face-${s.key}`}
                  >
                    {s.format(value)}
                  </span>
                </div>
                <input
                  id={inputId}
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={value}
                  aria-valuetext={s.format(value)}
                  onChange={(e) => setAdj((a) => ({ ...a, [s.key]: Number(e.target.value) }))}
                  className="bb-range w-full"
                  style={{ "--fill": `${fill}%`, "--accent": s.accent } as CSSProperties}
                  data-testid={`input-face-${s.key}`}
                />
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={resetAll}
              disabled={!adjusted}
              className="bb-press bb-mono inline-flex items-center gap-2 rounded-full disabled:opacity-40 disabled:pointer-events-none"
              style={{ padding: "8px 16px", background: "#FFFFFF", border: "2px solid #061A2E", boxShadow: "3px 3px 0 #061A2E", fontSize: 13 }}
              data-testid="button-reset-face-placement"
            >
              <RotateCcw className="w-4 h-4" /> reset to auto
            </button>
            <span className="bb-mono" role="status" aria-live="polite" style={{ fontSize: 12, color: "#3A5670" }} data-testid="status-face-render">
              {rendering ? "updating preview..." : adjusted && !error ? "preview ready" : !adjusted ? "auto alignment" : ""}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-2xl"
              style={{ padding: 14, background: "#FFE1D6", border: "2px solid #061A2E" }}
              data-testid="status-face-render-error"
            >
              <p className="m-0 flex items-start gap-2" style={{ fontSize: 14 }}>
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "#E0482A" }} />
                Couldn't render that placement. Download is paused until it works.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="bb-press bb-mono rounded-full"
                  style={{ padding: "6px 14px", background: "var(--bb-lime)", border: "2px solid #061A2E", fontSize: 12 }}
                  data-testid="button-retry-face-render"
                >
                  retry
                </button>
                <button
                  type="button"
                  onClick={resetAll}
                  className="bb-press bb-mono rounded-full"
                  style={{ padding: "6px 14px", background: "#FFFFFF", border: "2px solid #061A2E", fontSize: 12 }}
                  data-testid="button-reset-after-error"
                >
                  reset to auto
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      <style>{`
        .bb-range { -webkit-appearance: none; appearance: none; height: 12px; border-radius: 999px; border: 2px solid #061A2E;
          background: linear-gradient(90deg, var(--accent) 0 var(--fill), #F2FBFF var(--fill) 100%); cursor: pointer; }
        .bb-range:focus-visible { outline: 3px solid #061A2E; outline-offset: 3px; }
        .bb-range::-webkit-slider-thumb { -webkit-appearance: none; width: 24px; height: 24px; border-radius: 50%; background: #fff;
          border: 3px solid #061A2E; box-shadow: 2px 2px 0 #061A2E; transition: transform .12s ease; }
        .bb-range:active::-webkit-slider-thumb { transform: scale(1.18); }
        .bb-range::-moz-range-thumb { width: 20px; height: 20px; border-radius: 50%; background: #fff; border: 3px solid #061A2E; box-shadow: 2px 2px 0 #061A2E; }
      `}</style>
    </div>
  );
}
