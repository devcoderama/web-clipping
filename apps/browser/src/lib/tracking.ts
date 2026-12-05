// tracking.ts — deteksi wajah + tracking pembicara (MediaPipe BlazeFace).
// 100% browser-only: model + runtime wasm di-download ke cache browser,
// semua frame diproses lokal, tidak ada upload / server / API berbayar.
//
// Dipakai oleh pipeline.ts untuk dua layout:
//  - "facecam-v3": cari panel facecam streamer (detectFacecamGeometry).
//  - "split-dua":  reframe mengikuti pembicara kiri/kanan (trackSpeakerPaths).
// Bila deteksi gagal (offline, CDN diblokir, tidak ada wajah), semua fungsi
// publik mengembalikan null — pipeline lalu fallback ke layout statis.
// TIDAK ADA fungsi di file ini yang throw ke pemanggil: semua error
// ditangkap, di-log lewat onLog (atau console.warn), lalu fallback null.
import type { FaceDetector } from "@mediapipe/tasks-vision";
import type { FacecamGeometry, SplitCropExprs } from "./layouts";

// ---------------------------------------------------------------------------
// URL + opsi MediaPipe (persis dari README @mediapipe/tasks-vision v1.3.0).
// ---------------------------------------------------------------------------
/** Runtime wasm MediaPipe. README memakai ".../tasks-vision/wasm" tanpa
 *  versi (mengikuti latest); di sini di-pin ke 1.3.0 sesuai package.json
 *  yang ter-install, supaya tidak tiba-tiba drift ke versi lain. */
const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
/** Model BlazeFace short-range (float16, ~230 KB) — persis dari README. */
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
const MIN_DETECTION_CONFIDENCE = 0.5;
const MIN_SUPPRESSION_THRESHOLD = 0.3;

// ---------------------------------------------------------------------------
// Konstanta resep tracker v7 (diadopsi dari tracker facecam versi desktop).
// ---------------------------------------------------------------------------
/** EMA penghalus posisi crop-x: 0.05 = gerakan sangat halus, anti-jitter.
 *  Konsekuensi: butuh ~40 sample (20 dtk) untuk mengejar lompatan besar —
 *  itu disengaja, wajah yang pindah panel tidak boleh bikin gambar melompat. */
const EMA_ALPHA = 0.05;
/** Dead zone: perubahan target di bawah 25 px (koordinat sumber) diabaikan —
 *  menghilangkan getar mikro dari noise deteksi. */
const DEAD_ZONE_PX = 25;
/** Pan-cap: perubahan crop-x antar sample dibatasi. Aturan asal 15 px/frame
 *  pada 25 fps = 375 px/dtk; pada laju sample 0,5 dtk itu 187,5 px/sample.
 *  Disederhanakan jadi batas relatif 6% lebar frame per sample (≈115 px
 *  pada 1920) — lebih ketat dari hitungan mentah, jadi gerakan lebih halus.
 *  Catatan jujur: dengan EMA 0.05, langkah EMA maksimal (0,05 × srcW/2)
 *  selalu di bawah cap ini, jadi cap ini praktis hanya jaring pengaman. */
const PAN_CAP_FRACTION = 0.06;
/** Lebar maksimal canvas deteksi. Video besar di-downscale ke 640 px agar
 *  inferensi cepat; koordinat hasil dikembalikan ke skala asli. */
const SAMPLE_MAX_WIDTH = 640;
/** Batas tunggu seek video per frame (seek yang macet tidak boleh menggantung
 *  pipeline — frame itu dilewati, deteksi lanjut ke frame berikut). */
const SEEK_TIMEOUT_MS = 3000;
/** Batas tunggu metadata video saat loadVideoElement. */
const LOAD_TIMEOUT_MS = 30000;

// --- Heuristik facecam (detectFacecamGeometry) ---
/** Jumlah frame sample yang tersebar merata di sepanjang video. */
const FACECAM_SAMPLE_COUNT = 12;
/** Bila video lebih panjang dari ini, hanya 180 dtk pertama yang di-sample
 *  (facecam biasanya tampil sejak awal; membatasi waktu deteksi). */
const FACECAM_MAX_DURATION_SEC = 180;
/** Wajah facecam harus kecil: luasnya < 25% luas frame. Wajah pembicara
 *  utama (close-up) biasanya jauh lebih besar dari ini. */
const FACECAM_MAX_AREA_FRACTION = 0.25;
/** Wajah facecam harus muncul di ≥ 60% sample (facecam nyaris selalu tampil,
 *  sementara wajah yang lewat sekilas tidak). */
const FACECAM_MIN_PRESENCE = 0.6;
/** "Stabil": gabungan simpangan baku cx/srcW + cy/srcH harus ≤ 12%.
 *  Facecam menempel di satu sudut; wajah pembicara bergerak jauh lebih liar. */
const FACECAM_MAX_STABILITY = 0.12;
/** Dua wajah dianggap wajah yang sama bila pusatnya berjarak < 12% dimensi
 *  frame (toleransi goyangan kecil + noise deteksi antar frame). */
const CLUSTER_DIST_FRACTION = 0.12;
/** Margin perluasan rect panel: 25% di tiap sisi (lebar/tinggi × 1,5). */
const FACECAM_MARGIN = 0.25;
/** Rasio panel facecam target (layouts.ts): 1080:680. */
const FACECAM_ASPECT_W = 1080;
const FACECAM_ASPECT_H = 680;

// --- Tracking pembicara (trackSpeakerPaths) ---
/** Jarak antar sample deteksi di dalam satu klip. */
const TRACK_SAMPLE_STEP_SEC = 0.5;
/** Maksimal sample per klip: 90 × 0,5 dtk = 45 dtk (panjang klip maks). */
const TRACK_MAX_SAMPLES = 90;

// ---------------------------------------------------------------------------
// Tipe internal
// ---------------------------------------------------------------------------
/** Satu wajah dalam koordinat piksel frame ASLI (bukan canvas downscale). */
interface SampledFace {
  cx: number;
  cy: number;
  w: number;
  h: number;
  score: number;
}

interface SampledFrame {
  t: number;
  faces: SampledFace[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function std(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const varian = values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
  return Math.sqrt(varian);
}

/**
 * Jam monoton sintetis untuk detectForVideo.
 * Mode VIDEO menuntut timestamp yang SELALU naik di sepanjang masa hidup
 * satu detector — padahal sampleFaces dipanggil berkali-kali dengan rentang
 * waktu yang bisa mundur (facecam dulu 0–180 dtk, lalu tracking per klip
 * 10–55 dtk). Nilai timestamp di sini hanya dipakai MediaPipe untuk urutan,
 * bukan untuk sinkronisasi, jadi jam sintetis yang tidak pernah mundur ini
 * aman dan mencegah error "timestamp must be monotonically increasing".
 */
let lastDetectTimestampMs = 0;
function nextMonotonicTimestampMs(t: number): number {
  const wanted = Math.round(t * 1000);
  lastDetectTimestampMs = Math.max(lastDetectTimestampMs + 1, wanted);
  return lastDetectTimestampMs;
}

// ---------------------------------------------------------------------------
// 1. Loader MediaPipe (lazy, dynamic import — bundle utama tetap kecil)
// ---------------------------------------------------------------------------
let detectorPromise: Promise<FaceDetector> | null = null;

/**
 * Muat FaceDetector BlazeFace. Dynamic import di DALAM fungsi supaya modul
 * @mediapipe/tasks-vision (± puluhan KB JS + wasm runtime) hanya di-download
 * bila layout memang butuh deteksi wajah. Promise di-cache; bila gagal
 * (offline / CDN diblokir), cache di-reset supaya percobaan berikut bisa
 * retry, lalu kembalikan null.
 */
export async function loadFaceDetector(onLog?: (s: string) => void): Promise<FaceDetector | null> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const mp = await import("@mediapipe/tasks-vision");
      const vision = await mp.FilesetResolver.forVisionTasks(WASM_URL);
      return mp.FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: "VIDEO",
        minDetectionConfidence: MIN_DETECTION_CONFIDENCE,
        minSuppressionThreshold: MIN_SUPPRESSION_THRESHOLD,
      });
    })();
  }
  try {
    return await detectorPromise;
  } catch (e) {
    detectorPromise = null;
    const pesan = "Deteksi wajah tidak tersedia (model/wasm MediaPipe gagal dimuat — cek koneksi). Pipeline lanjut tanpa tracking.";
    if (onLog) onLog(pesan);
    // eslint-disable-next-line no-console
    console.warn("[tracking]", pesan, e);
    return null;
  }
}

// ---------------------------------------------------------------------------
// 2. Video element offscreen
// ---------------------------------------------------------------------------
/**
 * Buat <video> offscreen dari File lokal. Pemanggil yang me-revoke object
 * URL-nya (URL.revokeObjectURL(video.src)) setelah selesai dipakai.
 * Tidak pernah throw: bila metadata gagal dimuat (file rusak) atau timeout,
 * video tetap dikembalikan — pemanggil/fungsi hilir akan melihat
 * videoWidth 0 / durasi NaN dan mengembalikan null.
 */
export async function loadVideoElement(file: File): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  // Listener dipasang SEBELUM src di-set supaya event tidak mungkin terlewat.
  const siap = new Promise<void>((resolve) => {
    let selesai = false;
    const finish = () => {
      if (!selesai) {
        selesai = true;
        resolve();
      }
    };
    video.addEventListener("loadedmetadata", finish, { once: true });
    video.addEventListener("error", finish, { once: true });
    window.setTimeout(finish, LOAD_TIMEOUT_MS);
  });
  video.src = URL.createObjectURL(file);
  await siap;
  return video;
}

/** Pindah currentTime lalu tunggu event "seeked" (dengan timeout pengaman). */
function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 0.01) {
      // Sudah di posisi itu — "seeked" tidak akan fire, jangan menunggu.
      resolve();
      return;
    }
    let selesai = false;
    const finish = () => {
      if (!selesai) {
        selesai = true;
        resolve();
      }
    };
    video.addEventListener("seeked", finish, { once: true });
    window.setTimeout(finish, SEEK_TIMEOUT_MS);
    try {
      video.currentTime = t;
    } catch {
      finish();
    }
  });
}

// ---------------------------------------------------------------------------
// 3. Helper sampling
// ---------------------------------------------------------------------------
/**
 * Deteksi wajah di daftar waktu (detik, menaik). Tiap frame di-seek, digambar
 * ke canvas (max 640 px lebar bila video besar), lalu detectForVideo.
 * Koordinat boundingBox dikembalikan ke skala piksel frame asli.
 * Error per frame ditangkap — frame itu dilewati, sample lain tetap jalan.
 */
async function sampleFaces(
  video: HTMLVideoElement,
  times: number[],
  detector: FaceDetector,
): Promise<SampledFrame[]> {
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH || times.length === 0) return [];
  const durasi = video.duration;
  const batasAtas = Number.isFinite(durasi) && durasi > 0 ? Math.max(0, durasi - 0.05) : Number.POSITIVE_INFINITY;

  const skala = Math.min(1, SAMPLE_MAX_WIDTH / srcW);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(srcW * skala));
  canvas.height = Math.max(1, Math.round(srcH * skala));
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];

  const hasil: SampledFrame[] = [];
  for (const mentah of times) {
    const t = clamp(mentah, 0, batasAtas);
    try {
      await seekTo(video, t);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const out = detector.detectForVideo(canvas, nextMonotonicTimestampMs(t));
      const faces: SampledFace[] = [];
      for (const det of out.detections ?? []) {
        const bb = det.boundingBox;
        if (!bb || bb.width <= 0 || bb.height <= 0) continue;
        const score = det.categories?.[0]?.score ?? 0;
        faces.push({
          cx: (bb.originX + bb.width / 2) / skala,
          cy: (bb.originY + bb.height / 2) / skala,
          w: bb.width / skala,
          h: bb.height / skala,
          score,
        });
      }
      hasil.push({ t, faces });
    } catch (e) {
      // Frame rusak / timestamp ditolak / inferensi gagal — lewati saja.
      // eslint-disable-next-line no-console
      console.warn(`[tracking] sample t=${t.toFixed(2)} gagal, dilewati:`, e);
    }
  }
  return hasil;
}

// ---------------------------------------------------------------------------
// 4. Deteksi panel facecam
// ---------------------------------------------------------------------------
interface ClusterWajah {
  cxs: number[];
  cys: number[];
  ws: number[];
  hs: number[];
  sampleKe: Set<number>;
}

/**
 * Cari panel facecam streamer.
 *
 * HEURISTIK (jujur: ini tebakan terbaik tanpa metadata — tidak ada penanda
 * eksplisit mana yang facecam dan mana yang konten utama):
 *  - wajah KECIL (< 25% luas frame),
 *  - MUNCUL TERUS (≥ 60% sample),
 *  - POSISI STABIL (simpangan baku pusat kecil),
 *  - di area SUDUT/BAWAH (cy > 40% tinggi ATAU cx < 25% / > 75% lebar).
 * Wajah yang paling memenuhi ketiganya dipilih. Bila tidak ada yang lolos,
 * kembalikan null — pipeline fallback ke split-dua (lihat laporan wire-in).
 */
export async function detectFacecamGeometry(
  video: HTMLVideoElement,
  onLog?: (s: string) => void,
): Promise<FacecamGeometry | null> {
  const detector = await loadFaceDetector(onLog);
  if (!detector) return null;
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  const durasi = video.duration;
  if (!srcW || !srcH || !Number.isFinite(durasi) || durasi <= 0) return null;

  const rentang = Math.min(durasi, FACECAM_MAX_DURATION_SEC);
  const times: number[] = [];
  for (let i = 0; i < FACECAM_SAMPLE_COUNT; i++) {
    times.push((rentang * (i + 0.5)) / FACECAM_SAMPLE_COUNT);
  }
  const frames = await sampleFaces(video, times, detector);
  if (frames.length === 0) return null;

  // Kelompokkan wajah antar frame jadi "wajah yang sama" (berdasar jarak pusat).
  const clusters: ClusterWajah[] = [];
  frames.forEach((frame, idx) => {
    for (const f of frame.faces) {
      let target: ClusterWajah | undefined;
      for (const c of clusters) {
        const meanCx = c.cxs.reduce((a, b) => a + b, 0) / c.cxs.length;
        const meanCy = c.cys.reduce((a, b) => a + b, 0) / c.cys.length;
        if (Math.abs(f.cx - meanCx) < srcW * CLUSTER_DIST_FRACTION && Math.abs(f.cy - meanCy) < srcH * CLUSTER_DIST_FRACTION) {
          target = c;
          break;
        }
      }
      if (!target) {
        target = { cxs: [], cys: [], ws: [], hs: [], sampleKe: new Set() };
        clusters.push(target);
      }
      target.cxs.push(f.cx);
      target.cys.push(f.cy);
      target.ws.push(f.w);
      target.hs.push(f.h);
      target.sampleKe.add(idx);
    }
  });

  // Nilai tiap cluster; hanya yang lolos semua gerbang keras yang dipertimbangkan.
  let terbaik: { skor: number; cx: number; cy: number; w: number; h: number } | null = null;
  for (const c of clusters) {
    const n = c.cxs.length;
    if (n === 0) continue;
    const meanCx = c.cxs.reduce((a, b) => a + b, 0) / n;
    const meanCy = c.cys.reduce((a, b) => a + b, 0) / n;
    const meanW = c.ws.reduce((a, b) => a + b, 0) / n;
    const meanH = c.hs.reduce((a, b) => a + b, 0) / n;
    const kehadiran = c.sampleKe.size / frames.length;
    const fraksiLuas = (meanW * meanH) / (srcW * srcH);
    const stabilitas = std(c.cxs) / srcW + std(c.cys) / srcH;
    const diSudutBawah = meanCy > 0.4 * srcH || meanCx < 0.25 * srcW || meanCx > 0.75 * srcW;
    if (kehadiran < FACECAM_MIN_PRESENCE) continue;
    if (fraksiLuas >= FACECAM_MAX_AREA_FRACTION) continue;
    if (stabilitas > FACECAM_MAX_STABILITY) continue;
    if (!diSudutBawah) continue;
    // Skor: makin sering muncul + makin kecil + makin stabil = makin facecam.
    const skor = kehadiran * 2 + (1 - fraksiLuas / FACECAM_MAX_AREA_FRACTION) + (1 - stabilitas / FACECAM_MAX_STABILITY);
    if (!terbaik || skor > terbaik.skor) {
      terbaik = { skor, cx: meanCx, cy: meanCy, w: meanW, h: meanH };
    }
  }
  if (!terbaik) {
    if (onLog) onLog("Facecam tidak terdeteksi (tidak ada wajah kecil-stabil di sudut/bawah).");
    return null;
  }

  // Rect panel: box wajah diperluas margin 25% tiap sisi, lalu disesuaikan
  // ke rasio 1080:680 (sisi pendek diperlebar/dipanjangkan, pusat tetap di
  // wajah), lalu di-clamp ke dalam frame.
  let camW = terbaik.w * (1 + 2 * FACECAM_MARGIN);
  let camH = terbaik.h * (1 + 2 * FACECAM_MARGIN);
  const rasioTarget = FACECAM_ASPECT_W / FACECAM_ASPECT_H;
  if (camW / camH < rasioTarget) {
    camW = camH * rasioTarget;
  } else {
    camH = camW / rasioTarget;
  }
  let camX = Math.round(terbaik.cx - camW / 2);
  let camY = Math.round(terbaik.cy - camH / 2);
  camW = Math.round(camW);
  camH = Math.round(camH);
  if (camW >= srcW) {
    camW = srcW;
    camX = 0;
  } else {
    camX = clamp(camX, 0, srcW - camW);
  }
  if (camH >= srcH) {
    camH = srcH;
    camY = 0;
  } else {
    camY = clamp(camY, 0, srcH - camH);
  }
  if (onLog) onLog(`Facecam terdeteksi di (${camX}, ${camY}) ${camW}×${camH} dari frame ${srcW}×${srcH}.`);
  return { srcW, srcH, camX, camY, camW, camH };
}

// ---------------------------------------------------------------------------
// 5. Tracking pembicara untuk layout split-dua (per klip)
// ---------------------------------------------------------------------------
/** Format waktu untuk suku between(): buang ".0" yang tidak perlu. */
function formatWaktu(t: number): string {
  const bulat = Math.round(t * 10) / 10;
  return Number.isInteger(bulat) ? String(bulat) : bulat.toFixed(1);
}

/**
 * Bangun ekspresi crop-x ffmpeg per panel (kiri/kanan) yang mengikuti wajah
 * pembicara di window [start, end].
 *
 * Cara kerja per sample (tiap 0,5 dtk):
 *  - wajah di-cluster kiri (cx < srcW/2) vs kanan (cx >= srcW/2); bila ada
 *    >1 wajah di satu sisi, yang skor tertinggi yang dipakai;
 *  - bila satu sisi kosong di satu sample, dipakai posisi terakhir yang
 *    diketahui (jangan lompat); sebelum wajah pertama terlihat, dipakai
 *    tengah panel itu (kiri: srcW/4, kanan: 3*srcW/4);
 *  - target crop-x = clamp(faceCx - srcW/4, 0, srcW/2): jendela selebar
 *    srcW/2 yang berpusat di wajah;
 *  - dihaluskan EMA 0.05 + dead zone 25 px + pan-cap 6% lebar frame.
 *
 * Ekspresi hasil: jumlah suku between(t,a,b)*x dengan t RELATIF ke awal
 * klip (start = 0), nilai x dibulatkan, suku terakhir diperpanjang sampai
 * akhir klip (between(t,44.5,999)*x_akhir).
 *
 * PERHATIAN: ekspresi ini mengandung koma di dalam between(t,a,b). Bila
 * dipakai mentah di filter crop, koma itu harus dikutip/di-escape oleh
 * layouts.ts (filter ffmpeg memisahkan argumen dengan koma) — lihat laporan.
 *
 * Return null bila < 2 sample berhasil ATAU tidak ada wajah sama sekali di
 * window (fallback ke split statis).
 */
export async function trackSpeakerPaths(
  video: HTMLVideoElement,
  start: number,
  end: number,
  onLog?: (s: string) => void,
): Promise<SplitCropExprs | null> {
  const detector = await loadFaceDetector(onLog);
  if (!detector) return null;
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;

  const times: number[] = [];
  for (let t = start; t <= end + 1e-6 && times.length < TRACK_MAX_SAMPLES; t += TRACK_SAMPLE_STEP_SEC) {
    times.push(t);
  }
  const frames = await sampleFaces(video, times, detector);
  const totalWajah = frames.reduce((a, f) => a + f.faces.length, 0);
  if (frames.length < 2 || totalWajah === 0) {
    if (onLog) onLog("Tracking pembicara dilewati: tidak cukup sample / tidak ada wajah di klip ini.");
    return null;
  }

  const setengah = srcW / 2;
  const batasPan = srcW * PAN_CAP_FRACTION;
  let terakhirKiri: number | null = null;
  let terakhirKanan: number | null = null;
  let halusKiri: number | null = null;
  let halusKanan: number | null = null;
  const relTimes: number[] = [];
  const xKiri: number[] = [];
  const xKanan: number[] = [];

  // Satu langkah penghalus (dipakai kedua panel): dead zone → EMA → pan-cap.
  const haluskan = (sebelum: number, target: number): number => {
    const selisih = target - sebelum;
    if (Math.abs(selisih) < DEAD_ZONE_PX) return sebelum;
    let berikut = sebelum + EMA_ALPHA * selisih;
    berikut = clamp(berikut, sebelum - batasPan, sebelum + batasPan);
    return berikut;
  };

  for (const frame of frames) {
    let wajahKiri: SampledFace | null = null;
    let wajahKanan: SampledFace | null = null;
    for (const f of frame.faces) {
      if (f.cx < setengah) {
        if (!wajahKiri || f.score > wajahKiri.score) wajahKiri = f;
      } else {
        if (!wajahKanan || f.score > wajahKanan.score) wajahKanan = f;
      }
    }
    if (wajahKiri) terakhirKiri = wajahKiri.cx;
    if (wajahKanan) terakhirKanan = wajahKanan.cx;
    const targetKiri = clamp((terakhirKiri ?? srcW / 4) - srcW / 4, 0, setengah);
    const targetKanan = clamp((terakhirKanan ?? (3 * srcW) / 4) - srcW / 4, 0, setengah);
    halusKiri = halusKiri === null ? targetKiri : haluskan(halusKiri, targetKiri);
    halusKanan = halusKanan === null ? targetKanan : haluskan(halusKanan, targetKanan);
    relTimes.push(Math.max(0, frame.t - start));
    xKiri.push(Math.round(halusKiri));
    xKanan.push(Math.round(halusKanan));
  }

  // Bangun ekspresi between(). Pakai frame.t aktual (bukan indeks × 0,5)
  // supaya sample yang gagal (terlewat di sampleFaces) tidak menggeser
  // pemetaan waktu — suku sebelumnya otomatis memanjang menutupi gap itu.
  const bangunExpr = (xs: number[]): string => {
    const suku: string[] = [];
    for (let i = 0; i < xs.length; i++) {
      const a = formatWaktu(relTimes[i]);
      const b = i < xs.length - 1 ? formatWaktu(relTimes[i + 1]) : "999";
      if (i < xs.length - 1 && Number(relTimes[i + 1]) <= Number(relTimes[i])) continue;
      suku.push(`between(t,${a},${b})*${xs[i]}`);
    }
    return suku.join("+");
  };
  const leftX = bangunExpr(xKiri);
  const rightX = bangunExpr(xKanan);
  if (!leftX || !rightX) return null;
  return { leftX, rightX };
}
