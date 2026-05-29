import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useRef, useState } from "react";
import { Upload, Sparkles, Loader2, PawPrint } from "lucide-react";

import { classifyImage } from "@/lib/classify.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "See What Matters — Pet Image Classifier" },
      {
        name: "description",
        content:
          "Upload a pet photo to classify it, then see how blur and low light degrade the prediction — a live demo of why training-time augmentations matter.",
      },
      { property: "og:title", content: "See What Matters — Pet Image Classifier" },
      {
        property: "og:description",
        content:
          "Live demo: classify a pet photo, then test how the model holds up under blur and low light.",
      },
    ],
  }),
  component: Index,
});

type Pred = { label: string; score: number };
type Result = { model: string; predictions: Pred[] } | null;

const MAX_SIZE = 4 * 1024 * 1024;

async function applyCorruption(
  src: string,
  blur: number,
  brightness: number,
): Promise<{ dataUrl: string; base64: string }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
  const max = 512;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.filter = `blur(${blur}px) brightness(${brightness})`;
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  return { dataUrl, base64: dataUrl.split(",")[1] };
}

function PredList({ preds }: { preds: Pred[] }) {
  return (
    <div className="space-y-3">
      {preds.map((p, i) => (
        <div key={p.label + i}>
          <div className="flex justify-between text-sm mb-1">
            <span className="font-medium capitalize text-foreground">{p.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {(p.score * 100).toFixed(1)}%
            </span>
          </div>
          <Progress value={p.score * 100} />
        </div>
      ))}
    </div>
  );
}

function Index() {
  const classify = useServerFn(classifyImage);
  const fileRef = useRef<HTMLInputElement>(null);
  const [origUrl, setOrigUrl] = useState<string | null>(null);
  const [origBase64, setOrigBase64] = useState<string | null>(null);
  const [cleanResult, setCleanResult] = useState<Result>(null);
  const [corruptResult, setCorruptResult] = useState<Result>(null);
  const [corruptedUrl, setCorruptedUrl] = useState<string | null>(null);
  const [blur, setBlur] = useState(4);
  const [brightness, setBrightness] = useState(0.4);
  const [busy, setBusy] = useState<"clean" | "corrupt" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setCleanResult(null);
      setCorruptResult(null);
      setCorruptedUrl(null);
      if (file.size > MAX_SIZE) {
        setError("Image too large (max 4MB).");
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result as string;
        setOrigUrl(dataUrl);
        const base64 = dataUrl.split(",")[1];
        setOrigBase64(base64);
        setBusy("clean");
        try {
          const res = await classify({ data: { imageBase64: base64 } });
          if (!res.ok) setError(res.error);
          else setCleanResult({ model: res.model, predictions: res.predictions });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Classification failed");
        } finally {
          setBusy(null);
        }
      };
      reader.readAsDataURL(file);
    },
    [classify],
  );

  const runCorruption = useCallback(async () => {
    if (!origUrl) return;
    setBusy("corrupt");
    setError(null);
    try {
      const { dataUrl, base64 } = await applyCorruption(origUrl, blur, brightness);
      setCorruptedUrl(dataUrl);
      const res = await classify({ data: { imageBase64: base64 } });
      if (!res.ok) setError(res.error);
      else setCorruptResult({ model: res.model, predictions: res.predictions });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Robustness test failed");
    } finally {
      setBusy(null);
    }
  }, [origUrl, blur, brightness, classify]);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/50 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center gap-3">
          <div className="size-10 rounded-full bg-primary text-primary-foreground grid place-items-center">
            <PawPrint className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold leading-tight">See What Matters</h1>
            <p className="text-xs text-muted-foreground">
              Pet image classifier · robustness demo
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
        <section className="text-center max-w-2xl mx-auto space-y-3">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
            Upload a pet photo. Then break it on purpose.
          </h2>
          <p className="text-muted-foreground">
            We classify your photo with a hosted vision model, then re-classify a degraded
            version (blur + low light). The gap shows why training with real-world
            augmentations matters.
          </p>
        </section>

        <Card>
          <CardContent className="pt-6">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
            />
            {!origUrl ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full border-2 border-dashed border-border rounded-xl py-16 hover:border-primary hover:bg-accent/30 transition-colors flex flex-col items-center gap-3 cursor-pointer"
              >
                <Upload className="size-8 text-muted-foreground" />
                <div className="text-sm">
                  <span className="font-medium text-foreground">Click to upload</span>
                  <span className="text-muted-foreground"> a pet photo (JPG/PNG, ≤4MB)</span>
                </div>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground">Image loaded.</p>
                <Button variant="outline" onClick={() => fileRef.current?.click()}>
                  Choose another
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {error && (
          <div className="border border-destructive/40 bg-destructive/10 text-destructive rounded-md px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {origUrl && (
          <div className="grid md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="size-4 text-primary" /> Original
                </CardTitle>
                <CardDescription>The image as uploaded.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <img
                  src={origUrl}
                  alt="Original upload"
                  className="rounded-lg w-full aspect-square object-cover bg-muted"
                />
                {busy === "clean" ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" /> Classifying…
                  </div>
                ) : cleanResult ? (
                  <PredList preds={cleanResult.predictions} />
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Degraded</CardTitle>
                <CardDescription>
                  Apply blur and reduce brightness, then re-classify.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <img
                  src={corruptedUrl ?? origUrl}
                  alt="Degraded preview"
                  className="rounded-lg w-full aspect-square object-cover bg-muted"
                  style={
                    corruptedUrl
                      ? undefined
                      : { filter: `blur(${blur}px) brightness(${brightness})` }
                  }
                />
                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-sm mb-1">
                      <Label>Blur</Label>
                      <span className="tabular-nums text-muted-foreground">{blur}px</span>
                    </div>
                    <Slider
                      value={[blur]}
                      onValueChange={(v) => setBlur(v[0])}
                      min={0}
                      max={12}
                      step={1}
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-sm mb-1">
                      <Label>Brightness</Label>
                      <span className="tabular-nums text-muted-foreground">
                        {Math.round(brightness * 100)}%
                      </span>
                    </div>
                    <Slider
                      value={[brightness * 100]}
                      onValueChange={(v) => setBrightness(v[0] / 100)}
                      min={10}
                      max={150}
                      step={5}
                    />
                  </div>
                </div>
                <Button
                  className="w-full"
                  onClick={runCorruption}
                  disabled={busy !== null || !origBase64}
                >
                  {busy === "corrupt" ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> Testing…
                    </>
                  ) : (
                    "Re-classify degraded image"
                  )}
                </Button>
                {corruptResult && <PredList preds={corruptResult.predictions} />}
              </CardContent>
            </Card>
          </div>
        )}

        {cleanResult && (
          <p className="text-xs text-center text-muted-foreground">
            Model: <code>{cleanResult.model}</code> · hosted on Hugging Face Inference API
          </p>
        )}

        <section className="max-w-3xl mx-auto pt-6 text-sm text-muted-foreground space-y-2">
          <p className="text-foreground font-medium">Why this matters</p>
          <p>
            Real pet photos are dark, blurry, off-center, and partially occluded. A model
            trained only on clean images collapses under these conditions. Augmentations that
            mirror real-world variation — random crops, color jitter, blur, low light — are
            what make a classifier robust in the wild. The Colab notebook trains two
            ResNet-18s side-by-side to prove the point.
          </p>
        </section>
      </main>
    </div>
  );
}
