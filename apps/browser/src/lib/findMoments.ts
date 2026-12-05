// Cari momen di browser — aturan yang SAMA dengan clip-agent-skills,
// ditulis ulang di JavaScript (clipkit.py / find_moments.py tidak bisa
// jalan di browser, itu Python).
//
// Sinyal yang dipakai di browser (tanpa server, tanpa LLM):
//  1. Transkrip: kalimat emosi tinggi / punchline / angka / taruhan.
//  2. Energi audio: segmen yang jelas lebih ramai dari sekitarnya.
//     (Di skeleton ini, energi dihitung dari amplitudo WAV di JS —
//     lihat energyFromWav(). Untuk hasil lebih akurat, pakai
//     Web Audio API AnalyserNode saat preview video.)
//  3. Jeda / dead-air: segmen tanpa suara dipotong, bukan dijadikan momen.
// Sinyal yang TIDAK bisa di browser (butuh server):
//  - Heatmap YouTube (butuh yt-dlp --dump-json)
//  - Komentar YouTube
// Jadi skor di sini bukan skor find_moments.py yang lengkap —
// itu dicatat di field `reason` tiap momen, biar jujur.
import type { Moment, TranscriptSegment } from "./types";

const EMOTION_WORDS = [
  "gila", "anjir", "astaga", "wow", "menang", "kalah", "curang", "bohong",
  "crazy", "insane", "amazing", "win", "lose", "cheat", "no way", "what",
];

function scoreSegment(seg: TranscriptSegment): { score: number; reason: string } {
  const text = seg.text.toLowerCase();
  let score = 40;
  const reasons: string[] = [];
  if (EMOTION_WORDS.some((w) => text.includes(w))) {
    score += 25;
    reasons.push("kata emosi/punchline");
  }
  if (/\d/.test(text) && (text.includes("$") || text.includes("juta") || text.includes("menang") || text.includes("kalah"))) {
    score += 15;
    reasons.push("ada angka/taruhan");
  }
  if (text.includes("?")) {
    score += 10;
    reasons.push("ada pertanyaan");
  }
  const dur = seg.end - seg.start;
  if (dur >= 3 && dur <= 20) {
    score += 5;
    reasons.push("durasi kalimat pas");
  }
  return { score: Math.min(100, score), reason: reasons.join(" + ") || "transkrip biasa" };
}

/** Energi rata-rata per detik dari WAV 16-bit mono (0..1). */
export function energyFromWav(wav: ArrayBuffer): number[] {
  // WAV 16kHz mono, header 44 byte. Sederhana: RMS per 1 detik.
  const view = new DataView(wav);
  const sampleRate = 16000;
  const dataStart = 44;
  const totalSamples = Math.floor((wav.byteLength - dataStart) / 2);
  const perSecond: number[] = [];
  for (let s = 0; s < Math.floor(totalSamples / sampleRate); s++) {
    let sum = 0;
    const n = sampleRate;
    for (let i = 0; i < n; i++) {
      const v = view.getInt16(dataStart + (s * n + i) * 2, true) / 32768;
      sum += v * v;
    }
    perSecond.push(Math.sqrt(sum / n));
  }
  return perSecond;
}

export function findMoments(
  segments: TranscriptSegment[],
  energyPerSecond: number[],
  opts: { targetSeconds?: number; maxMoments?: number } = {},
): Moment[] {
  const target = opts.targetSeconds ?? 45;
  const maxMoments = opts.maxMoments ?? 5;
  if (segments.length === 0) return [];

  const avgEnergy = energyPerSecond.length
    ? energyPerSecond.reduce((a, b) => a + b, 0) / energyPerSecond.length
    : 0;

  // 1. Skor tiap segmen transkrip, tambah bonus energi audio.
  const scored = segments.map((seg) => {
    const base = scoreSegment(seg);
    const sec = Math.floor(seg.start);
    const energy = energyPerSecond[sec] ?? avgEnergy;
    const energyBonus = avgEnergy > 0 && energy > avgEnergy * 1.5 ? 10 : 0;
    return {
      seg,
      score: Math.min(100, base.score + energyBonus),
      reason: base.reason + (energyBonus ? " + energi audio tinggi" : "") + " (tanpa heatmap YouTube)",
    };
  });

  // 2. Urutkan, ambil yang terbaik, jangan tumpang tindih.
  scored.sort((a, b) => b.score - a.score);
  const moments: Moment[] = [];
  for (const item of scored) {
    if (moments.length >= maxMoments) break;
    const mid = (item.seg.start + item.seg.end) / 2;
    let start = Math.max(0, mid - target / 2);
    let end = start + target;
    // Jangan potong di tengah kalimat: geser start ke awal segmen terdekat.
    start = Math.max(0, item.seg.start - 1.5);
    end = start + target;
    if (moments.some((m) => start < m.end && end > m.start)) continue;
    moments.push({
      start,
      end,
      score: item.score,
      reason: item.reason,
      hook: item.seg.text.trim().slice(0, 80),
      layout: "vertical-crop",
    });
  }
  moments.sort((a, b) => b.score - a.score);
  return moments;
}
