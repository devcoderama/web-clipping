// Loudnorm -14 LUFS two-pass — post-process per klip hasil render.
// Semua jalan lokal di browser via ffmpeg.wasm, tanpa server.
//
// Kenapa two-pass: pass 1 (measure) mengukur loudness input apa adanya,
// pass 2 (apply) memakai hasil ukur itu sebagai parameter measured_*
// supaya gain yang diterapkan tepat sasaran -14 LUFS, bukan tebakan.
//
// Kenapa video di-copy (tidak re-encode): loudnorm hanya mengubah AUDIO.
// Re-encode video (libx264) di pass kedua akan membuang waktu + kualitas
// tanpa manfaat — klip sudah di-render 1080x1920 di ffmpeg.ts. Jadi
// `-map 0:v -c:v copy`, hanya audio yang di-encode ulang ke AAC.
//
// Kenapa alimiter level=false: alimiter default level=true menambahkan
// makeup gain setelah limiter, sehingga loudness akhir overshoot dari
// target (terbukti di pipeline video lain: -12,64 LUFS padahal target
// -14). Dengan level=false limiter hanya menahan puncak, loudness hasil
// loudnorm tetap terjaga. Urutan filter: loudnorm -> alimiter -> aresample.
import type { FFmpeg } from "@ffmpeg/ffmpeg";

/** Target loudness standar platform short (TikTok/Shorts/Reels). */
export const LOUDNORM_TARGET = { i: -14, tp: -1.5, lra: 11 } as const;

/** Hasil ukur pass 1 — format JSON yang dicetak filter loudnorm. */
export interface LoudnormMeasurement {
  input_i: number;
  input_tp: number;
  input_lra: number;
  input_thresh: number;
  target_offset: number;
  linear: boolean;
}

/** Laporan akhir normalisasi satu klip (dipakai QA + UI). */
export interface LoudnormReport {
  lufs: number;
  truePeak: number;
  applied: boolean;
}

// Pola blok JSON loudnorm: satu objek { ... } yang mengandung "input_i".
// Nilai di JSON ffmpeg berupa string ("-23.45"), bukan number.
const LOUDNORM_JSON_RE = /\{[^{}]*"input_i"[^{}]*\}/g;

/**
 * Cari blok JSON loudnorm di teks log ffmpeg.
 * Blok JSON bisa terpotong antar event log, jadi teks harus sudah
 * digabung dulu dari semua baris log (lihat measureLoudness).
 * Bila ada beberapa blok (mis. log lama ikut terbawa), ambil
 * kemunculan TERAKHIR — itulah hasil ukur yang paling baru.
 * Return null bila tidak ada blok JSON yang valid.
 */
export function parseLoudnormJson(logText: string): LoudnormMeasurement | null {
  const matches = logText.match(LOUDNORM_JSON_RE);
  if (!matches) return null;
  // Coba dari yang terakhir ke yang pertama, sampai ada yang bisa di-parse.
  for (let i = matches.length - 1; i >= 0; i--) {
    try {
      const raw = JSON.parse(matches[i]) as Record<string, unknown>;
      const num = (key: string): number | null => {
        const v = raw[key];
        if (typeof v === "number") return v;
        if (typeof v === "string") {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        }
        return null;
      };
      const input_i = num("input_i");
      const input_tp = num("input_tp");
      const input_lra = num("input_lra");
      const input_thresh = num("input_thresh");
      const target_offset = num("target_offset");
      if (
        input_i === null ||
        input_tp === null ||
        input_lra === null ||
        input_thresh === null ||
        target_offset === null
      ) {
        continue;
      }
      return {
        input_i,
        input_tp,
        input_lra,
        input_thresh,
        target_offset,
        linear: raw["linear"] === true || raw["linear"] === "true",
      };
    } catch {
      // Blok rusak (mis. terpotong) — coba blok sebelumnya.
      continue;
    }
  }
  return null;
}

/**
 * Pass 1: ukur loudness file di FS virtual ffmpeg.
 * Menjalankan loudnorm mode ukur (tanpa menulis output) dan menangkap
 * SEMUA baris log selama exec — JSON loudnorm dicetak di log, bukan
 * di stdout. Listener dilepas lagi setelah selesai (ff.off ada di
 * @ffmpeg/ffmpeg v0.12) supaya tidak menumpuk di panggilan berikutnya.
 */
export async function measureLoudness(ff: FFmpeg, fileName: string): Promise<LoudnormMeasurement> {
  const lines: string[] = [];
  const onLog = ({ message }: { message: string }) => {
    lines.push(message);
  };
  ff.on("log", onLog);
  try {
    await ff.exec([
      "-i", fileName,
      "-vn",
      "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
      "-f", "null",
      "-",
    ]);
  } finally {
    ff.off("log", onLog);
  }
  const measurement = parseLoudnormJson(lines.join("\n"));
  if (!measurement) {
    throw new Error(
      `Loudnorm: JSON pengukuran tidak ditemukan di log ffmpeg untuk "${fileName}". ` +
        `Pastikan file ada dan filter loudnorm didukung core ffmpeg.wasm.`,
    );
  }
  return measurement;
}

/**
 * Pass 2: terapkan loudnorm two-pass ke file input -> output.
 * Satu perintah: video di-copy, audio di-normalisasi (loudnorm dengan
 * parameter measured_* dari pass 1) -> alimiter level=false (tahan
 * puncak tanpa makeup gain) -> aresample 48000 (loudnorm bisa mengubah
 * sample rate, diseragamkan lagi ke 48 kHz).
 */
export async function applyLoudnorm(
  ff: FFmpeg,
  inputName: string,
  outputName: string,
  m: LoudnormMeasurement,
  audioBitrate: string,
): Promise<void> {
  const filter =
    `loudnorm=I=-14:TP=-1.5:LRA=11` +
    `:measured_I=${m.input_i}` +
    `:measured_TP=${m.input_tp}` +
    `:measured_LRA=${m.input_lra}` +
    `:measured_thresh=${m.input_thresh}` +
    `:offset=${m.target_offset}` +
    `:linear=${m.linear}` +
    `,alimiter=limit=-1.5dB:level=false` +
    `,aresample=48000`;
  await ff.exec([
    "-i", inputName,
    "-map", "0:v",
    "-map", "0:a",
    "-c:v", "copy",
    "-af", filter,
    "-c:a", "aac",
    "-b:a", audioBitrate,
    "-movflags", "+faststart",
    "-y", outputName,
  ]);
}

/**
 * Orkestrator: ukur klip -> terapkan loudnorm -> ukur lagi hasilnya.
 * TIDAK PERNAH throw: bila langkah mana pun gagal (ukur gagal, apply
 * gagal, ukur ulang gagal), kembalikan applied: false dengan NaN —
 * pipeline tetap memakai klip asli tanpa loudnorm, bukan gagal total.
 */
export async function normalizeClipLoudness(
  ff: FFmpeg,
  clipFile: string,
  outFile: string,
  audioBitrate: string,
): Promise<LoudnormReport> {
  try {
    const before = await measureLoudness(ff, clipFile);
    await applyLoudnorm(ff, clipFile, outFile, before, audioBitrate);
    const after = await measureLoudness(ff, outFile);
    return { lufs: after.input_i, truePeak: after.input_tp, applied: true };
  } catch {
    // Gagal di langkah mana pun: klip asli tetap dipakai (applied: false).
    // File outFile yang setengah jadi (bila ada) dibiarkan — pipeline
    // tidak membacanya bila applied false.
    return { lufs: NaN, truePeak: NaN, applied: false };
  }
}
