// Whisper di browser — @huggingface/transformers (Transformers.js).
// Model di-download sekali dari Hugging Face Hub, di-cache di browser
// (IndexedDB / Cache Storage). Tidak ada API key, tidak ada server.
//
// Model default: whisper-tiny (75 MB, cepat, cukup buat cari momen).
// whisper-base (150 MB) lebih akurat. whisper-small (~500 MB) JANGAN
// dibundle / di-load default — terlalu besar buat Vercel + browser.
// Pilih model di UI; default tiny, sesuai VITE_WHISPER_MODEL di .env.example.
import { pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

export type WhisperModelId = "tiny" | "base";

const MODEL_IDS: Record<WhisperModelId, string> = {
  tiny: "onnx-community/whisper-tiny",
  base: "onnx-community/whisper-base",
};

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let loadedModel: WhisperModelId | null = null;

export async function loadWhisper(
  model: WhisperModelId,
  onProgress: (pct: number, note: string) => void,
): Promise<AutomaticSpeechRecognitionPipeline> {
  if (transcriber && loadedModel === model) return transcriber;
  onProgress(0, `Download model Whisper ${model} (sekali, lalu di-cache)…`);
  transcriber = (await pipeline("automatic-speech-recognition", MODEL_IDS[model], {
    // @ts-expect-error progress_callback memang didukung runtime, belum ada di tipe.
    progress_callback: (p: { status: string; progress?: number; file?: string }) => {
      if (typeof p.progress === "number") onProgress(Math.round(p.progress), p.file ?? p.status);
    },
  })) as AutomaticSpeechRecognitionPipeline;
  loadedModel = model;
  onProgress(100, `Model Whisper ${model} siap`);
  return transcriber;
}

export interface WhisperChunk {
  timestamp: [number, number];
  text: string;
}

/** Transkripsi audio WAV (16kHz) → segmen + timestamp. */
export async function transcribeAudio(
  audio: Blob,
  model: WhisperModelId,
  onProgress: (pct: number, note: string) => void,
): Promise<Array<{ start: number; end: number; text: string }>> {
  const pipe = await loadWhisper(model, onProgress);
  // return_timestamps: "word" memberi timestamp per kata (buat caption karaoke).
  // Kalau word-level terlalu berat di laptop, ganti ke true (per segmen).
  const out = (await pipe(await audio.arrayBuffer(), {
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  })) as unknown as { chunks?: WhisperChunk[]; text?: string };
  const chunks = out.chunks ?? [];
  if (chunks.length > 0) {
    return chunks.map((c) => ({ start: c.timestamp[0], end: c.timestamp[1], text: c.text.trim() }));
  }
  return [{ start: 0, end: 0, text: (out.text ?? "").trim() }];
}
