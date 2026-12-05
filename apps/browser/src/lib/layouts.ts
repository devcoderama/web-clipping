// Layout render klip — kontrak bersama (dipakai ffmpeg.ts, pipeline.ts,
// tracking.ts). Semua proses lokal di browser, tanpa server.
//
// Satu klip akhir selalu 9:16 (1080x1920, sesuai preset export). Yang
// membedakan layout adalah CARA frame sumber dipotong dan disusun sebelum
// di-scale ke 1080x1920 — caption ASS + overlay tetap dibakar di atas
// hasil layout (label [base]).
//
// Catatan soal [0:v] yang dipakai dua kali di satu filter_complex
// (layout split-dua dan facecam-v3): itu LEGAL di ffmpeg. Bila satu input
// dipakai di lebih dari satu filter, ffmpeg otomatis menyisipkan filter
// `split` di belakang layar, jadi tiap cabang dapat frame yang sama tanpa
// kita menulis split secara eksplisit.
import type { ExportPreset } from "./exportPresets";

/** Layout render yang bisa dipilih user di App.tsx. */
export type RenderLayout = "center-crop" | "split-dua" | "facecam-v3";

/**
 * Rect panel facecam dalam piksel frame SUMBER (bukan frame hasil).
 * Dipakai layout "facecam-v3" — diisi deteksi wajah (tracking.ts).
 * Rasio camW/camH sebaiknya ≈ 1080/680 (rasio panel bawah) supaya
 * tidak melar saat di-scale ke 1080x680.
 */
export interface FacecamGeometry {
  srcW: number;
  srcH: number;
  camX: number;
  camY: number;
  camW: number;
  camH: number;
}

/**
 * Ekspresi ffmpeg untuk crop-x tiap panel di layout "split-dua".
 * Bisa berupa angka sederhana ("0", "iw/2") atau ekspresi yang berubah
 * mengikuti waktu dari tracking pembicara, mis.
 * "between(t,0,5)*0+not(between(t,0,5))*iw/2".
 */
export interface SplitCropExprs {
  leftX: string;
  rightX: string;
}

export const RENDER_LAYOUTS: Array<{ id: RenderLayout; name: string; description: string }> = [
  {
    id: "center-crop",
    name: "Crop tengah (default)",
    description: "Potong tengah ke 9:16 — perilaku lama, buat 1 pembicara.",
  },
  {
    id: "split-dua",
    name: "Split bagi dua",
    description: "2 orang kiri-kanan jadi atas-bawah 1080x960 — buat podcast/talk.",
  },
  {
    id: "facecam-v3",
    name: "Facecam v3 (gameplay + facecam)",
    description: "Gameplay atas 1080x1240 + panel facecam bawah 1080x680 — butuh deteksi wajah.",
  },
];

/**
 * Escape satu ekspresi crop-x supaya aman dipakai sebagai argumen filter
 * `crop=w:h:x:y`. Ekspresi yang mengandung koma — mis. between(t,0,5) —
 * WAJIB dibungkus kutip tunggal, kalau tidak ffmpeg mengira koma itu
 * pemisah antar filter dan rantai filter_complex-nya rusak.
 * (Ekspresi yang dipakai di sini tidak mengandung kutip tunggal, jadi
 * pembungkusan ini cukup.)
 */
function escapeCropX(expr: string): string {
  const e = expr.trim();
  return e.includes(",") ? `'${e}'` : e;
}

/** Rantai split-dua: kiri -> panel atas, kanan -> panel bawah, lalu vstack. */
function splitDuaChain(cropExprs?: SplitCropExprs | null): string {
  const leftX = escapeCropX(cropExprs?.leftX ?? "0");
  const rightX = escapeCropX(cropExprs?.rightX ?? "iw/2");
  return (
    `[0:v]crop=iw/2:ih:${leftX}:0,scale=1080:960[top];` +
    `[0:v]crop=iw/2:ih:${rightX}:0,scale=1080:960[bottom];` +
    `[top][bottom]vstack=inputs=2[base]`
  );
}

/**
 * Kembalikan rantai filter_complex yang menghasilkan label [base]
 * (frame 1080x1920 siap dibakar caption / di-overlay) dari [0:v].
 *
 * - center-crop: crop tengah ke 9:16 lalu scale ke ukuran preset.
 * - split-dua: sumber dibelah kiri-kanan; kiri jadi panel atas 1080x960,
 *   kanan jadi panel bawah 1080x960, ditumpuk vertikal (vstack).
 * - facecam-v3: frame penuh di-crop ke rasio 1080:1240 jadi panel atas,
 *   rect facecam di-crop lalu di-scale ke 1080x680 jadi panel bawah.
 *   Bila facecam null (wajah tidak ketemu) -> FALLBACK ke split-dua,
 *   jangan throw — klip tetap jadi, cuma layout-nya berubah.
 */
export function layoutBaseChain(
  layout: RenderLayout,
  preset: ExportPreset,
  facecam?: FacecamGeometry | null,
  cropExprs?: SplitCropExprs | null,
): string {
  switch (layout) {
    case "split-dua":
      return splitDuaChain(cropExprs);
    case "facecam-v3": {
      // Tanpa rect facecam tidak ada yang bisa dipotong buat panel bawah —
      // jatuh ke split-dua supaya render tetap jalan.
      if (!facecam) return splitDuaChain(cropExprs);
      return (
        `[0:v]crop=iw:ih*1240/1920,scale=1080:1240[top];` +
        `[0:v]crop=${facecam.camW}:${facecam.camH}:${facecam.camX}:${facecam.camY},scale=1080:680[bottom];` +
        `[top][bottom]vstack=inputs=2[base]`
      );
    }
    case "center-crop":
    default:
      return `[0:v]crop=ih*9/16:ih,scale=${preset.width}:${preset.height}[base]`;
  }
}

// ---------------------------------------------------------------------------
// Varian blur background (nice-to-have, BELUM dipakai — dicatat di sini
// supaya gampang diaktifkan nanti tanpa mengubah layoutBaseChain).
//
// Idenya: panel atas (gameplay) tetap 1080x1240, tapi latar di belakang
// facecam diisi frame sumber yang di-blur, bukan hitam. Rantai untuk
// panel bawah kurang-lebih begini (ganti baris [bottom] di facecam-v3):
//
//   [0:v]split=2[bg_src][cam_src];
//   [bg_src]crop=ih*9/16:ih,scale=1080:1920,gblur=sigma=40[bg];
//   [cam_src]crop=<camW>:<camH>:<camX>:<camY>,scale=1080:680[cam];
//   [bg][cam]overlay=0:1240[base]
//
// dan panel atas [top] di-overlay di atas [base] di y=0. Belum diaktifkan
// karena butuh uji visual dulu (blur ganda = biaya CPU besar di wasm).
// ---------------------------------------------------------------------------
