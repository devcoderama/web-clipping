// Remotion — video (tool 01).
// Di clip-agent-skills ini skill `remotion-shorts`: komposisi video
// (title card, lower-third, outro) yang di-render Remotion.
//
// Jujur soal batas browser: render video penuh Remotion butuh
// @remotion/renderer (Node) atau Lambda — tidak jalan di Vercel static.
// Yang JALAN di browser: definisi komposisi (fps, durasi, ukuran) +
// render tiap komposisi jadi overlay PNG transparan lewat Canvas 2D.
// PNG itu lalu di-overlay ke klip oleh ffmpeg.wasm di renderClip()
// (lihat ffmpeg.ts) — jadi title card / lower-third tetap muncul di
// hasil akhir, tanpa server.

export const REMOTION_FPS = 30;
export const REMOTION_WIDTH = 1080;
export const REMOTION_HEIGHT = 1920;

export interface RemotionComposition {
  id: string;
  name: string;
  /** Durasi overlay di klip, dalam detik (bukan frame render penuh). */
  durationSec: number;
  description: string;
}

export const REMOTION_COMPOSITIONS: RemotionComposition[] = [
  {
    id: "none",
    name: "Tanpa title card",
    durationSec: 0,
    description: "Tidak ada overlay Remotion di klip.",
  },
  {
    id: "title-card",
    name: "Title card",
    durationSec: 3,
    description: "Judul hook besar di tengah atas, muncul 0–3 detik.",
  },
  {
    id: "lower-third-remotion",
    name: "Lower-third (Remotion)",
    durationSec: 5,
    description: "Bar judul di bawah, muncul 0–5 detik.",
  },
  {
    id: "outro-cta",
    name: "Outro CTA",
    durationSec: 3,
    description: "Ajakan follow/subscribe — dipakai di akhir klip (3 detik terakhir).",
  },
];

export function getRemotionComposition(id: string): RemotionComposition {
  return REMOTION_COMPOSITIONS.find((c) => c.id === id) ?? REMOTION_COMPOSITIONS[0];
}

/** Gambar satu frame komposisi ke canvas 1080x1920 transparan. */
function drawComposition(
  ctx: CanvasRenderingContext2D,
  compositionId: string,
  title: string,
  subtitle: string,
): void {
  const W = REMOTION_WIDTH;
  const H = REMOTION_HEIGHT;
  ctx.clearRect(0, 0, W, H);

  if (compositionId === "title-card") {
    // Bar kuning + teks besar di sepertiga atas.
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(0, 420, W, 340);
    ctx.fillStyle = "#facc15";
    ctx.fillRect(80, 420, 14, 340);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 84px Inter, system-ui, sans-serif";
    ctx.textBaseline = "top";
    wrapText(ctx, title, 130, 460, W - 260, 96);
    if (subtitle) {
      ctx.fillStyle = "#e5e5e5";
      ctx.font = "500 44px Inter, system-ui, sans-serif";
      wrapText(ctx, subtitle, 130, 660, W - 260, 56);
    }
  } else if (compositionId === "lower-third-remotion") {
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, H - 420, W, 220);
    ctx.fillStyle = "#facc15";
    ctx.fillRect(0, H - 420, W, 10);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 64px Inter, system-ui, sans-serif";
    ctx.textBaseline = "top";
    wrapText(ctx, title, 80, H - 380, W - 160, 76);
    if (subtitle) {
      ctx.fillStyle = "#d4d4d4";
      ctx.font = "500 40px Inter, system-ui, sans-serif";
      wrapText(ctx, subtitle, 80, H - 290, W - 160, 52);
    }
  } else if (compositionId === "outro-cta") {
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(0, H - 560, W, 360);
    ctx.fillStyle = "#facc15";
    ctx.font = "800 72px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("FOLLOW BUAT PART 2", W / 2, H - 500);
    ctx.fillStyle = "#ffffff";
    ctx.font = "500 44px Inter, system-ui, sans-serif";
    wrapTextCentered(ctx, title, W / 2, H - 380, W - 160, 56);
    ctx.textAlign = "left";
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): void {
  const words = text.split(/\s+/);
  let line = "";
  let cy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
}

function wrapTextCentered(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): void {
  const words = text.split(/\s+/);
  let line = "";
  let cy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, cx, cy);
      line = w;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, cx, cy);
}

/** Render komposisi jadi PNG transparan (Blob) — siap di-overlay ffmpeg. */
export async function renderRemotionOverlayPng(
  compositionId: string,
  title: string,
  subtitle = "",
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = REMOTION_WIDTH;
  canvas.height = REMOTION_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia di browser ini.");
  drawComposition(ctx, compositionId, title, subtitle);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Gagal render overlay Remotion ke PNG.");
  return blob;
}
