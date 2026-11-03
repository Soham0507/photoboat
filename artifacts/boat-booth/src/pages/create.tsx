import React, { useState, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import {
  useListScenes,
  useCreateGeneration,
  useGetGeneration,
  getGetGenerationQueryKey,
  Scene,
} from "@workspace/api-client-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { BlinkingDotsScene } from "@/components/BlinkingDotsScene";
import { PhotoCapture } from "@/components/photo-capture";
import { Camera, ChevronLeft, RefreshCcw, Download, ArrowRight, Loader2, QrCode } from "lucide-react";
import pontoonImg from "@assets/pontoon_wi.jpg_1780096222900.jpeg";
import wakeImg from "@assets/wakesurfing.jpg_1780096222900.jpeg";
import bassImg from "@assets/bass_fishing.jpg_1780096222901.jpeg";

const SCENE_IMAGES: Record<string, string> = {
  "pontoon-sunset": pontoonImg,
  "wakesurfing": wakeImg,
  "bass-fishing": bassImg,
};

type Step = "scene" | "capture" | "processing" | "result";

export default function Create() {
  const [, setLocation] = useLocation();
  const [step, setStep] = useState<Step>("scene");
  const [selectedScene, setSelectedScene] = useState<Scene | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [generationId, setGenerationId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);

  const { data: scenes, isLoading: loadingScenes } = useListScenes();
  const createGeneration = useCreateGeneration();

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
    setImageError(false);
    setStep("processing");
    try {
      const res = await createGeneration.mutateAsync({
        data: { sceneId: selectedScene.id, photoBase64 },
      });
      setGenerationId(res.id);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Your photo could not be generated. Please try again.");
    }
  };

  useEffect(() => {
    if (step === "processing" && generation?.photoStatus === "ready") {
      setStep("result");
    }
  }, [generation?.photoStatus, step]);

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
      setDownloadError("The photo could not be downloaded. Please try again.");
    }
  }, []);

  return (
    <div className="min-h-[100dvh] w-full bg-background flex flex-col relative overflow-hidden">
      {/* Background ambient */}
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-background pointer-events-none" />

      {/* Header */}
      <header className="absolute top-0 w-full p-8 z-50 flex items-center justify-between">
        <Button variant="ghost" size="lg" className="rounded-full text-lg" onClick={reset}>
          <ChevronLeft className="mr-2 w-6 h-6" /> Start Over
        </Button>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-8 max-w-7xl mx-auto w-full z-10 relative mt-16">
        {step === "scene" && (
          <div className="w-full animate-in fade-in slide-in-from-bottom-8">
            <div className="text-center mb-12">
              <h2 className="text-5xl font-black text-foreground mb-4">Choose Your Experience</h2>
              <p className="text-2xl text-muted-foreground">Select the vibe you want to capture today.</p>
            </div>
            
            {loadingScenes ? (
              <div className="flex justify-center p-20"><Loader2 className="w-12 h-12 animate-spin text-primary" /></div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {scenes?.map((scene) => (
                  <button
                    key={scene.id}
                    onClick={() => handleSceneSelect(scene)}
                    className="group text-left rounded-3xl overflow-hidden border-2 border-transparent hover:border-primary transition-all duration-300 shadow-xl hover:shadow-2xl hover:-translate-y-2 bg-card relative focus:outline-none focus:ring-4 focus:ring-primary focus:ring-offset-4 focus:ring-offset-background"
                  >
                    <div className="aspect-[4/5] w-full relative overflow-hidden">
                      <img 
                        src={SCENE_IMAGES[scene.id]} 
                        alt={scene.name} 
                        className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                      <div className="absolute bottom-0 left-0 p-8">
                        <h3 className="text-3xl font-bold text-white mb-2">{scene.name}</h3>
                        <p className="text-white/80 font-medium text-lg mb-2">{scene.tagline}</p>
                        <p className="text-white/60 text-sm">{scene.description}</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {step === "capture" && (
          <div className="w-full max-w-4xl mx-auto animate-in fade-in zoom-in-95">
            <div className="text-center mb-8">
              <h2 className="text-4xl font-black text-foreground mb-2">Strike a Pose</h2>
              <p className="text-xl text-muted-foreground">Look at the camera and smile.</p>
            </div>
            
            <div className="bg-card rounded-[2rem] p-4 shadow-2xl border border-card-border overflow-hidden">
              <PhotoCapture photoBase64={photoBase64} onCapture={handleCapture} />
            </div>

            {photoBase64 && (
              <div className="mt-8 flex flex-wrap justify-center gap-4">
                <Button size="lg" variant="outline" className="rounded-full text-lg h-16 px-8" onClick={() => setPhotoBase64(null)}>
                  <RefreshCcw className="mr-2" /> Retake
                </Button>
                <Button size="lg" className="rounded-full text-lg h-16 px-12 bg-primary text-primary-foreground" onClick={handleSubmit}>
                  Looks Good! <ArrowRight className="ml-2" />
                </Button>
              </div>
            )}
          </div>
        )}

        {step === "processing" && (generation?.photoStatus === "failed" || submitError) && (
          <div className="flex flex-col items-center justify-center text-center animate-in fade-in duration-500 space-y-6 max-w-lg">
            <div className="w-20 h-20 rounded-full bg-destructive/10 flex items-center justify-center">
              <Camera className="w-10 h-10 text-destructive" />
            </div>
            <h2 className="text-4xl font-black text-foreground">Something Went Wrong</h2>
            <p className="text-lg text-muted-foreground break-words">
              {submitError || generation?.error || "We couldn't generate your photo."}
            </p>
            <div className="flex gap-4">
              <Button size="lg" variant="outline" className="rounded-full text-lg h-14 px-8" onClick={() => setStep("capture")}>
                <RefreshCcw className="mr-2 w-5 h-5" /> Retake Photo
              </Button>
              <Button size="lg" className="rounded-full text-lg h-14 px-8 bg-primary text-primary-foreground" onClick={handleSubmit}>
                Try Again
              </Button>
            </div>
          </div>
        )}

        {step === "processing" && generation?.photoStatus !== "failed" && !submitError && (
          <div className="w-full max-w-xl mx-auto flex flex-col items-center text-center animate-in fade-in duration-500 space-y-8">
            <div className="relative w-full aspect-[4/3]">
              <BlinkingDotsScene />
            </div>
            <div className="space-y-2">
              <h2 className="text-4xl font-black text-foreground">Creating Magic...</h2>
              <p className="text-xl text-muted-foreground max-w-md">Our AI is putting you on the water. This takes just a moment.</p>
            </div>
          </div>
        )}

        {step === "result" && generation?.photoUrl && (
          <div className="w-full max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="rounded-[2rem] overflow-hidden shadow-2xl border-4 border-white/50 relative group aspect-[4/3]">
                <img src={generation.photoUrl} alt="Your creation" className="w-full h-full object-contain" onError={() => setImageError(true)} />
                {imageError && (
                  <div role="alert" className="absolute inset-0 flex items-center justify-center bg-muted p-8 text-center">
                    Your photo was generated, but could not be loaded. Use Download Photo below, or try generating again.
                  </div>
                )}
              </div>
              <div className="space-y-8">
                <div>
                  <h2 className="text-5xl font-black text-foreground mb-4">Wow, look at you!</h2>
                  <p className="text-2xl text-muted-foreground">Your {generation.sceneName} experience looks incredible.</p>
                </div>

                <div className="pt-4 flex flex-wrap items-start gap-6">
                  {generation.downloadUrl ? (
                    <div className="flex flex-col sm:flex-row items-center gap-4 bg-card p-5 rounded-3xl border border-card-border shadow-lg w-full sm:w-auto">
                      <PhotoQrCode url={generation.downloadUrl} />
                      <div className="max-w-[180px]">
                        <p className="font-bold text-lg flex items-center gap-2">
                          <QrCode className="w-5 h-5 text-primary" /> Scan to Download
                        </p>
                        <p className="text-muted-foreground text-sm mt-1">
                          Point your phone's camera at the code to save your photo.
                        </p>
                        <a href={generation.downloadUrl} target="_blank" rel="noreferrer" className="text-primary underline text-sm inline-block mt-2">
                          Open photo download
                        </a>
                      </div>
                    </div>
                  ) : null}
                    <Button
                      variant="outline"
                      size="lg"
                      className="rounded-full text-lg h-14 px-8"
                      onClick={() => downloadFile(generation.downloadUrl || generation.photoUrl!, "boat-booth-photo")}
                    >
                      <Download className="mr-2 w-5 h-5" /> Download Photo
                    </Button>
                  <Button variant="ghost" size="lg" className="text-lg self-center" onClick={reset}>
                    I'm done, next guest
                  </Button>
                </div>
                {downloadError && <p role="alert" className="text-destructive">{downloadError}</p>}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// Renders a QR code for a given download URL, generated client-side via the
// `qrcode` package. It encodes the same public API download URL as the button.
function PhotoQrCode({ url }: { url: string }) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setQrDataUrl(null);
    setFailed(false);
    QRCode.toDataURL(url, {
      width: 320,
      margin: 4,
      errorCorrectionLevel: "M",
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (failed) {
    return <p role="alert" className="max-w-[200px] text-sm">QR code unavailable. Use the download link instead.</p>;
  }
  if (!qrDataUrl) {
    return <div aria-label="Loading QR code" className="w-[200px] h-[200px] max-w-full rounded-2xl bg-muted animate-pulse" />;
  }

  return (
    <img
      src={qrDataUrl}
      alt="Scan to download your photo"
      className="w-[200px] h-[200px] max-w-full shrink-0 rounded-2xl border border-card-border"
    />
  );
}
