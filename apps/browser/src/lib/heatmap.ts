// Heatmap energi LOKAL — dari WAV yang sudah diekstrak di browser.
// JANGAN fetch heatmap YouTube: endpoint itu CORS-blocked dari browser
// dan butuh yt-dlp (lihat findMoments.ts — sinyal yang sama dipakai
// untuk skor momen). Heatmap di sini murni visualisasi energi audio
// per detik yang sama dengan yang dipakai findMoments.
import { energyFromWav } from "./findMoments";

/** Satu kolom heatmap: rata-rata energi pada rentang detik tertentu. */
export interface EnergyBucket {
  start: number; // detik awal bucket
  end: number; // detik akhir bucket
  energy: number; // rata-rata energi mentah (0..1, RMS)
  normalized: number; // 0..1 relatif terhadap energi maks video itu
}

/**
 * Kelompokkan energi per detik menjadi bucket.
 * bucketSeconds default 1 — sama dengan resolusi energyFromWav,
 * jadi satu bucket = satu detik. Bucket terakhir bisa lebih pendek
 * bila durasi video bukan kelipatan bucketSeconds.
 * normalized = energy / max (0 bila seluruh video hening / max 0).
 */
export function bucketsFromEnergy(energyPerSecond: number[], bucketSeconds = 1): EnergyBucket[] {
  const size = Math.max(1, Math.floor(bucketSeconds));
  if (energyPerSecond.length === 0) return [];
  const max = Math.max(...energyPerSecond, 0);
  const buckets: EnergyBucket[] = [];
  for (let i = 0; i < energyPerSecond.length; i += size) {
    const slice = energyPerSecond.slice(i, i + size);
    const energy = slice.reduce((a, b) => a + b, 0) / slice.length;
    buckets.push({
      start: i,
      end: Math.min(i + size, energyPerSecond.length),
      energy,
      normalized: max > 0 ? energy / max : 0,
    });
  }
  return buckets;
}

/** Wrapper: WAV 16kHz mono -> bucket heatmap (dipakai pipeline/App). */
export function heatmapFromWav(wav: ArrayBuffer): EnergyBucket[] {
  return bucketsFromEnergy(energyFromWav(wav));
}
