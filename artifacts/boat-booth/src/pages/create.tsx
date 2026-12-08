import React, { useState, useEffect, useCallback } from "react";
import { PhotoCapture } from "@/components/photo-capture";
import { useLocation } from "wouter";
import {
  useListScenes,
  useCreateGeneration,
  useGetGeneration,
  getGetGenerationQueryKey,
  Scene,
} from "@workspace/api-client-react";
import QRCode from "qrcode";
import { BlinkingDotsScene } from "@/components/BlinkingDotsScene";
import { Camera, ChevronLeft, RefreshCcw, Download, ArrowRight, Loader2, QrCode } from "lucide-react";
import { SCENE_IMAGES } from "@/lib/scenes";
import { prepareOfflineAssets } from "@/lib/offline-compositor";
import { FacePlacementEditor } from "@/components/face-placement-editor";

const SCENE_META: Record<string, { tag: string; tagBg: string; shadow: string }> = {
  "pontoon-sunset": { tag: "most picked", tagBg: "var(--bb-lime)", shadow: "#FF6B4A" },
  "wakesurfing": { tag: "high energy", tagBg: "#FFD23F", shadow: "#3FC6FF" },
  "bass-fishing": { tag: "chill mode", tagBg: "#FF7AD9", shadow: "var(--bb-lime)" },
  "boat-cruising": { tag: "smooth sailing", tagBg: "#8EDCFF", shadow: "#FF7AD9" },
  "jet-skiing": { tag: "full throttle", tagBg: "#FF6B4A", shadow: "#3FC6FF" },
  "trophy-catch": { tag: "the big one", tagBg: "var(--bb-lime)", shadow: "#8B5CFF" },
};
const FALLBACK_META = { tag: "pick me", tagBg: "#FFD23F", shadow: "#3FC6FF" };

type Step = "scene" | "capture" | "processing" | "result";

export default function Create() {
  const [, setLocation] = useLocation();
  const [step, setStep] = useState<Step>("scene");
  const [selectedScene, setSelectedScene] = useState<Scene | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [generationId, setGenerationId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [offlineAssets, setOfflineAssets] = useState<"loading" | "ready" | "failed">("loading");

  // Adjusted full-res render from the placement editor (null = auto alignment).
  const [adjustedUrl, setAdjustedUrl] = useState<string | null>(null);
  const [adjustBlocked, setAdjustBlocked] = useState(false);

  const { data: scenes, isLoading: loadingScenes } = useListScenes();
  const createGeneration = useCreateGeneration();

  useEffect(() => {
    let active = true;
    void prepareOfflineAssets().then(
      () => { if (active) setOfflineAssets("ready"); },
      () => { if (active) setOfflineAssets("failed"); },
    );
    return () => { active = false; };
  }, []);

  const { data: generation } = useGetGeneration(generationId || "", {
    query: {
      queryKey: getGetGenerationQueryKey(generationId || ""),
      enabled: !!generationId,
      refetchInterval: (query) => {
        if (!query.state.data) return 3000;
        return query.state.data.photoStatus === "pending" ? 3000 : false;
      },
    },
  });

  // Flow handlers
  const handleSceneSelect = (scene: Scene) => {
    setSelectedScene(scene);
    setStep("capture");
  };

  const handleCapture = (base64: string) => {
    setPhotoBase64(base64);
  };

  const handleSubmit = async () => {
    if (!selectedScene || !photoBase64 || createGeneration.isPending) return;
    setGenerationId(null);
    setSubmitError(null);
    setDownloadError(null);
    setStep("processing");
    try {
      const res = await createGeneration.mutateAsync({
        data: { sceneId: selectedScene.id, photoBase64 },
      });
      setGenerationId(res.id);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not start your photo. Please try again.");
    }
  };

  useEffect(() => {
    if (step === "processing" && generation?.photoStatus === "ready") {
      setStep("result");
    }
  }, [generation?.photoStatus, step]);

  // Fresh generation -> discard any previous placement edits.
  useEffect(() => {
    setAdjustedUrl(null);
    setAdjustBlocked(false);
  }, [generationId]);

  const reset = () => {
    setLocation("/");
  };

  const downloadFile = useCallback(async (url: string, baseName: string) => {
    setDownloadError(null);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed: ${res.status}`);
      const blob = await res.blob();
      const ext = (blob.type.split("/")[1] || "bin").replace("jpeg", "jpg");
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `${baseName}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      setDownloadError("Your photo could not be downloaded. Please try again before leaving this screen.");
    }
  }, []);

  return (
    <div
      className="bb-root min-h-[100dvh] w-full overflow-hidden relative"
      style={{ "--bb-lime": "#C8F53A", color: "#061A2E", background: "#F2FBFF" } as React.CSSProperties}
    >
      {/* Header */}
      <header className="absolute top-0 w-full p-6 z-50 flex items-center justify-between">
        <button
          onClick={reset}
          className="bb-press bb-mono inline-flex items-center gap-2 rounded-full"
          style={{ padding: "10px 20px", background: "#FFFFFF", border: "2px solid #061A2E", boxShadow: "3px 3px 0 #061A2E", fontSize: 14 }}
        >
          <ChevronLeft className="w-4 h-4" /> start over
        </button>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-6 pt-28 pb-16 max-w-7xl mx-auto w-full relative">
        <p
          role="status"
          aria-live="polite"
          className="bb-mono mb-5 max-w-2xl text-center text-sm"
          style={{ color: offlineAssets === "failed" ? "#9F2020" : "#3A5670" }}
        >
          {offlineAssets === "ready"
            ? "ready to process photos offline in this open tab."
            : offlineAssets === "loading"
              ? "preparing the local model and all six scenes for offline processing…"
              : "offline files could not load. use a local installation, or reconnect and reload before going offline."}
        </p>
        {step === "scene" && (
          <div className="w-full animate-in fade-in slide-in-from-bottom-8">
            <div className="text-center mb-12">
              <h2 className="m-0 font-extrabold lowercase" style={{ fontSize: "clamp(36px, 6vw, 72px)", lineHeight: 0.95, letterSpacing: "-0.04em" }}>
                choose your{" "}
                <span className="inline-block rounded-[0.2em]" style={{ padding: "0 0.15em", background: "var(--bb-lime)", transform: "rotate(-2deg)" }}>
                  experience
                </span>
              </h2>
              <p className="bb-mono mt-4" style={{ fontSize: 15, color: "#3A5670" }}>
                select the vibe you want to capture today.
              </p>
            </div>

            {loadingScenes ? (
              <div className="flex justify-center p-20">
                <Loader2 className="w-12 h-12 animate-spin" style={{ color: "#FF6B4A" }} />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                {scenes?.map((scene) => {
                  const meta = SCENE_META[scene.id] ?? FALLBACK_META;
                  return (
                    <button
                      key={scene.id}
                      onClick={() => handleSceneSelect(scene)}
                      className="bb-tilt group text-left flex flex-col overflow-hidden rounded-[28px] bg-white"
                      style={{ border: "3px solid #061A2E", boxShadow: `8px 8px 0 ${meta.shadow}` }}
                    >
                      <div className="relative w-full overflow-hidden" style={{ height: "clamp(180px, 45vw, 300px)" }}>
                        <img
                          src={SCENE_IMAGES[scene.id]}
                          alt={scene.name}
                          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/5 to-transparent" />
                        <span
                          className="bb-mono absolute rounded-full"
                          style={{ left: 16, top: 16, fontSize: 12, padding: "6px 12px", background: meta.tagBg, border: "2px solid #061A2E", transform: "rotate(-4deg)" }}
                        >
                          {meta.tag}
                        </span>
                      </div>
                      <div className="flex flex-col gap-2" style={{ padding: "clamp(14px, 4vw, 22px) clamp(16px, 4.5vw, 24px) clamp(16px, 4.5vw, 26px)" }}>
                        <h3 className="m-0 font-extrabold lowercase" style={{ fontSize: "clamp(20px, 5vw, 28px)", letterSpacing: "-0.03em" }}>
                          {scene.name}
                        </h3>
                        <p className="m-0" style={{ fontSize: "clamp(14px, 3.5vw, 16px)", color: "#3A5670" }}>
                          {scene.tagline}
                        </p>
                        {scene.description && (
                          <p className="m-0" style={{ fontSize: 13, color: "#7F98AF" }}>
                            {scene.description}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {step === "capture" && (
          <div className="w-full max-w-4xl mx-auto animate-in fade-in zoom-in-95">
            <div className="text-center mb-8">
              <h2 className="m-0 font-extrabold lowercase" style={{ fontSize: "clamp(32px, 5vw, 56px)", lineHeight: 0.95, letterSpacing: "-0.04em" }}>
                strike a pose
              </h2>
              <p className="bb-mono mt-3" style={{ fontSize: 15, color: "#3A5670" }}>
                look at the camera and smile.
              </p>
            </div>

            <div className="rounded-[28px] bg-white p-4" style={{ border: "3px solid #061A2E", boxShadow: "8px 8px 0 #3FC6FF" }}>
              <PhotoCapture photoBase64={photoBase64} onCapture={handleCapture} />
            </div>

            {photoBase64 && (
              <div className="mt-8 flex flex-wrap justify-center gap-4">
                <button
                  onClick={() => setPhotoBase64(null)}
                  className="bb-press inline-flex items-center gap-2 rounded-full font-extrabold"
                  style={{ padding: "16px 28px", background: "#FFFFFF", color: "#061A2E", fontSize: 17, border: "3px solid #061A2E", boxShadow: "5px 5px 0 #061A2E" }}
                >
                  <RefreshCcw className="w-5 h-5" /> retake
                </button>
                <button
                  onClick={handleSubmit}
                  className="bb-press inline-flex items-center gap-2 rounded-full font-extrabold"
                  style={{ padding: "16px 32px", background: "var(--bb-lime)", color: "#061A2E", fontSize: 17, border: "3px solid #061A2E", boxShadow: "5px 5px 0 #FF6B4A" }}
                >
                  looks good! <ArrowRight className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        )}

        {step === "processing" && (generation?.photoStatus === "failed" || submitError) && (
          <div role="alert" className="flex flex-col items-center justify-center text-center animate-in fade-in duration-500 gap-6 max-w-lg">
            <div
              className="flex items-center justify-center rounded-full"
              style={{ width: 80, height: 80, background: "#FFE1D6", border: "3px solid #061A2E" }}
            >
              <Camera className="w-10 h-10" style={{ color: "#E0482A" }} />
            </div>
            <h2 className="m-0 font-extrabold lowercase" style={{ fontSize: 36, letterSpacing: "-0.03em" }}>
              something went wrong
            </h2>
            <p className="m-0 break-words" style={{ fontSize: 17, color: "#3A5670" }}>
              {submitError || generation?.error || "We couldn't generate your photo."}
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <button
                onClick={() => setStep("capture")}
                className="bb-press inline-flex items-center gap-2 rounded-full font-extrabold"
                style={{ padding: "14px 26px", background: "#FFFFFF", color: "#061A2E", fontSize: 16, border: "3px solid #061A2E", boxShadow: "4px 4px 0 #061A2E" }}
              >
                <RefreshCcw className="w-4 h-4" /> retake photo
              </button>
              <button
                onClick={handleSubmit}
                className="bb-press rounded-full font-extrabold"
                style={{ padding: "14px 26px", background: "var(--bb-lime)", color: "#061A2E", fontSize: 16, border: "3px solid #061A2E", boxShadow: "4px 4px 0 #FF6B4A" }}
              >
                try again
              </button>
            </div>
          </div>
        )}

        {step === "processing" && generation?.photoStatus !== "failed" && !submitError && (
          <div className="w-full max-w-xl mx-auto flex flex-col items-center text-center animate-in fade-in duration-500 gap-8">
            <div
              className="relative w-full aspect-[4/3] rounded-[28px] overflow-hidden"
              style={{ border: "3px solid #061A2E", boxShadow: "8px 8px 0 var(--bb-lime)", color: "#061A2E" }}
            >
              <BlinkingDotsScene />
            </div>
            <div>
              <h2 className="m-0 font-extrabold lowercase" style={{ fontSize: 36, letterSpacing: "-0.03em" }}>
                creating magic&hellip;
              </h2>
              <p className="bb-mono mt-2 max-w-md" style={{ fontSize: 14, color: "#3A5670" }}>
                matching your face to the person in the scene.
              </p>
            </div>
          </div>
        )}

        {step === "result" && generation?.photoUrl && (
          <div className="w-full max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div
                className="relative aspect-[4/3] overflow-hidden rounded-[28px]"
                style={{ border: "3px solid #061A2E", boxShadow: "10px 10px 0 #FF6B4A" }}
              >
                <img
                  src={adjustedUrl ?? generation.photoUrl}
                  alt="Your creation"
                  className="w-full h-full object-cover transition-opacity duration-150"
                  style={{ opacity: adjustBlocked ? 0.75 : 1 }}
                  data-testid="img-result-preview"
                />
              </div>
              <div className="flex flex-col gap-8">
                <div>
                  <h2 className="m-0 font-extrabold lowercase" style={{ fontSize: "clamp(36px, 5vw, 64px)", lineHeight: 0.95, letterSpacing: "-0.04em" }}>
                    wow, look at you!
                  </h2>
                  <p className="m-0 mt-3" style={{ fontSize: 20, color: "#3A5670" }}>
                    your {generation.sceneName} experience looks incredible.
                  </p>
                  <p className="bb-mono mt-3" style={{ fontSize: 13, color: "#3A5670" }}>
                    Download before leaving or refreshing. Your photo stays on this device.
                  </p>
                </div>

                <div className="flex flex-wrap items-start gap-6">
                  {generation.downloadUrl && !adjustedUrl && !adjustBlocked ? (
                    <div
                      className="flex items-center gap-3 sm:gap-4 rounded-[28px] bg-white"
                      style={{ padding: "clamp(12px, 3vw, 20px)", border: "3px solid #061A2E", boxShadow: "6px 6px 0 #3FC6FF" }}
                    >
                      <PhotoQrCode url={generation.downloadUrl} />
                      <div className="max-w-[150px] sm:max-w-[180px]">
                        <p className="m-0 font-extrabold flex items-center gap-2" style={{ fontSize: "clamp(13px, 3.3vw, 16px)" }}>
                          <QrCode className="w-5 h-5 shrink-0" style={{ color: "#FF6B4A" }} /> scan to download
                        </p>
                        <p className="bb-mono m-0 mt-1.5" style={{ fontSize: "clamp(10px, 2.8vw, 12px)", color: "#3A5670" }}>
                          Point your phone's camera at the code to save your photo.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        if (adjustBlocked) return;
                        const url = adjustedUrl ?? generation.photoUrl;
                        if (url) downloadFile(url, "boat-booth-photo");
                      }}
                      disabled={adjustBlocked}
                      data-testid="button-download-photo"
                      className="bb-press inline-flex items-center gap-2 rounded-full font-extrabold disabled:opacity-50 disabled:pointer-events-none"
                      style={{ padding: "16px 28px", background: "#FFFFFF", color: "#061A2E", fontSize: 17, border: "3px solid #061A2E", boxShadow: "5px 5px 0 #061A2E" }}
                    >
                      <Download className="w-5 h-5" /> download photo
                    </button>
                  )}
                  <button onClick={reset} className="bb-mono self-center" style={{ fontSize: 14, color: "#061A2E", background: "none", border: "none" }}>
                    i&apos;m done, next guest &#8594;
                  </button>
                </div>
                {generation.facePreview && (
                  <FacePlacementEditor
                    key={generation.id}
                    facePreview={generation.facePreview}
                    onPreviewChange={setAdjustedUrl}
                    onErrorChange={setAdjustBlocked}
                  />
                )}
                {downloadError && <p role="alert" className="text-red-700">{downloadError}</p>}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// Renders a QR code for a given download URL, generated client-side via the
// `qrcode` package. Only used when a generation has a `downloadUrl` — the
// offline compositor doesn't set one (no backend to host the photo at a
// short URL), so guests get the "Download Photo" button instead; this stays
// ready for a future backend that can host photos for phone QR scanning.
function PhotoQrCode({ url }: { url: string }) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setQrDataUrl(null);
    QRCode.toDataURL(url, {
      width: 220,
      margin: 1,
      color: { dark: "#061A2E", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch((err) => console.error("QR generation failed:", err));
    return () => {
      cancelled = true;
    };
  }, [url]);

  const qrSize = "clamp(100px, 26vw, 140px)";

  if (!qrDataUrl) {
    return <div className="shrink-0 rounded-2xl animate-pulse" style={{ width: qrSize, height: qrSize, background: "#F2FBFF", border: "2px solid #061A2E" }} />;
  }

  return (
    <img
      src={qrDataUrl}
      alt="Scan to download your photo"
      className="shrink-0 rounded-2xl"
      style={{ width: qrSize, height: qrSize, border: "2px solid #061A2E" }}
    />
  );
}
