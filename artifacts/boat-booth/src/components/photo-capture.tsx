import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PhotoCapture({
  photoBase64,
  onCapture,
}: {
  photoBase64: string | null;
  onCapture: (base64: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [cameraError, setCameraError] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (photoBase64) return;
    let cancelled = false;
    let activeStream: MediaStream | null = null;
    setCameraReady(false);
    setCameraError(false);
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user" }, audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        activeStream = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      } catch {
        if (!cancelled) setCameraError(true);
      }
    })();
    return () => {
      cancelled = true;
      activeStream?.getTracks().forEach((track) => track.stop());
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      setCountdown(null);
    };
  }, [photoBase64]);

  const upload = async (file: File) => {
    setError(null);
    // Some browsers/file pickers report valid JPEGs as octet-stream or omit
    // the MIME type. Decoding below, not MIME metadata alone, validates bytes.
    if (!/^image\/(?:jpeg|png|webp)$/i.test(file.type) && !/\.(?:jpe?g|png|webp)$/i.test(file.name)) {
      setError("Please choose a JPG, PNG, or WebP photo.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("Please choose a photo smaller than 20 MB.");
      return;
    }
    setUploading(true);
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      // Normalize supported uploads to a bounded JPEG, rather than sending
      // unsupported MIME types or full-resolution phone images to the API.
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      onCapture(canvas.toDataURL("image/jpeg", 0.9));
    } catch {
      setError("This photo could not be opened. Please choose a JPG, PNG, or WebP image.");
    } finally {
      URL.revokeObjectURL(objectUrl);
      setUploading(false);
    }
  };

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setError("The camera is not ready yet. Please try again or upload a photo.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0);
    onCapture(canvas.toDataURL("image/jpeg", 0.9));
  };

  const startCountdown = () => {
    if (timerRef.current || !cameraReady) return;
    setError(null);
    let remaining = 3;
    setCountdown(remaining);
    timerRef.current = setInterval(() => {
      remaining -= 1;
      setCountdown(remaining || null);
      if (!remaining) {
        clearInterval(timerRef.current!);
        timerRef.current = null;
        takePhoto();
      }
    }, 1000);
  };

  return (
    <div className="space-y-4">
      <div className="relative aspect-video bg-black rounded-xl overflow-hidden">
        {photoBase64 ? (
          <img src={photoBase64} alt="Your selected photo" className="w-full h-full object-contain" />
        ) : cameraError ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-4 text-center bg-muted">
            <Camera className="w-10 h-10 text-muted-foreground" />
            <h3 className="text-xl font-bold">Camera Unavailable</h3>
            <p className="text-muted-foreground">Allow camera access, or upload a photo below.</p>
          </div>
        ) : (
          <>
            <video ref={videoRef} autoPlay playsInline muted
              onLoadedMetadata={() => setCameraReady(true)}
              className="w-full h-full object-cover scale-x-[-1]" />
            {countdown !== null ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40" role="status">
                <span className="text-8xl font-black text-white">{countdown}</span>
              </div>
            ) : (
              <div className="absolute bottom-4 inset-x-0 flex justify-center">
                <button type="button" aria-label="Take photo" onClick={startCountdown}
                  disabled={!cameraReady || uploading}
                  className="w-16 h-16 rounded-full border-4 border-white/70 bg-white/20 flex items-center justify-center disabled:opacity-50 focus-visible:outline focus-visible:outline-4 focus-visible:outline-primary">
                  <span className="w-11 h-11 rounded-full bg-white" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <div className="flex justify-center">
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp"
          aria-label="Upload a photo" className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void upload(file);
          }} />
        <Button type="button" variant="outline" disabled={uploading}
          onClick={() => inputRef.current?.click()} className="rounded-full">
          {uploading ? <Loader2 className="mr-2 animate-spin" /> : <Upload className="mr-2" />}
          {uploading ? "Opening photo..." : photoBase64 ? "Choose a Different Photo" : "Upload Photo Instead"}
        </Button>
      </div>
      {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
    </div>
  );
}
