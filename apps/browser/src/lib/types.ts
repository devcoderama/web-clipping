// Tipe bersama — semua state hidup di browser, tidak ada database.
// Video tidak pernah di-upload: File tetap di memori/OPFS browser,
// hasil klip di-download ke laptop lewat URL.createObjectURL.
import type { EnergyBucket } from "./heatmap";
import type { LoudnormReport } from "./loudnorm";

export interface TranscriptSegment {
  start: number; // detik
  end: number; // detik
  text: string;
}

export interface Moment {
  start: number;
  end: number;
  score: number; // 0-100, dari sinyal terukur (bukan LLM)
  reason: string;
  hook: string;
  layout: "v3-split" | "vertical-crop" | "blur-bg";
}

export interface ClipResult {
  index: number;
  title: string;
  start: number;
  end: number;
  score: number;
  blob: Blob;
  fileName: string;
  captionSrt: string;
  qa: QaResult;
  loudness?: LoudnormReport;
}

export interface QaResult {
  status: "PASS" | "FAIL";
  checks: Array<{ name: string; ok: boolean; detail: string }>;
}

export type JobStatus =
  | "idle"
  | "loading-engines"
  | "transcribing"
  | "finding-moments"
  | "rendering"
  | "qa"
  | "done"
  | "failed";

export interface JobState {
  status: JobStatus;
  progress: number; // 0-100
  step: string;
  error?: string;
  log: string[];
  heatmap?: EnergyBucket[];
  moments?: Moment[];
}
