import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Calls Hugging Face Inference API for image classification.
// Uses the new router.huggingface.co endpoint (the legacy api-inference URL
// is being deprecated in favor of Inference Providers).

type HFPred = { label: string; score: number };

const MODELS = [
  "Falconsai/animal_classification",
  "google/vit-base-patch16-224",
  "microsoft/resnet-50",
];

async function callHF(
  model: string,
  body: ArrayBuffer,
  token: string,
): Promise<{ ok: true; preds: HFPred[] } | { ok: false; error: string }> {
  const url = `https://router.huggingface.co/hf-inference/models/${model}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/octet-stream",
        "x-wait-for-model": "true",
      },
      body,
    });
  } catch (err) {
    return {
      ok: false,
      error: `Network error contacting ${model}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, error: `${model} → ${res.status}: ${text.slice(0, 300)}` };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: `${model} returned non-JSON: ${text.slice(0, 200)}` };
  }
  if (!Array.isArray(data)) {
    return { ok: false, error: `${model} returned: ${JSON.stringify(data).slice(0, 200)}` };
  }
  return { ok: true, preds: data as HFPred[] };
}

export const classifyImage = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      imageBase64: z.string().min(1).max(15_000_000),
    }),
  )
  .handler(async ({ data }) => {
    const token = process.env.HUGGINGFACE_API_KEY;
    if (!token) {
      return { ok: false as const, error: "Missing HUGGINGFACE_API_KEY on server." };
    }

    const b64 = data.imageBase64.includes(",")
      ? data.imageBase64.split(",")[1]
      : data.imageBase64;
    const bin = atob(b64);
    const buf = new ArrayBuffer(bin.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);

    const errors: string[] = [];
    for (const m of MODELS) {
      const result = await callHF(m, buf, token);
      if (result.ok) {
        return {
          ok: true as const,
          model: m,
          predictions: result.preds.slice(0, 5),
        };
      }
      errors.push(result.error);
    }
    return {
      ok: false as const,
      error: `All models failed.\n${errors.join("\n")}`,
    };
  });
