// HyperFrames — graphics (tool 02).
// Di clip-agent-skills ini skill `hyperframes-graphics`: template grafis
// gerak berbasis HTML/CSS yang di-render jadi video (HeyGen HyperFrames).
//
// Jujur soal batas browser: render video HyperFrames penuh butuh browser
// headless / server — tidak jalan di Vercel static. Yang JALAN di browser:
// template yang sama (judul, lower-third, CTA) di-render ke PNG transparan
// lewat Canvas 2D, lalu di-overlay ke klip oleh ffmpeg.wasm.
// Template di sini sengaja dibuat sebagai data (bukan HTML string mentah)
// supaya gampang ditambah tanpa menyentuh pipeline.

export interface HyperframeTemplate {
  id: string;
  name: string;
  /** Kapan overlay tampil di klip (detik relatif ke awal klip). */
  fromSec: number;
  toSec: number;
  description: string;
}

export const HYPERFRAME_TEMPLATES: HyperframeTemplate[] = [
  {
    id: "none",
    name: "Tanpa grafis",
    fromSec: 0,
    toSec: 0,
    description: "Tidak ada overlay HyperFrames di klip.",
  },
  {
    id: "lower-third",
    name: "Lower-third",
    fromSec: 3,
    toSec: 8,
    description: "Bar nama/judul di bawah, tampil detik 3–8.",
  },
  {
    id: "punch-title",
    name: "Punch title",
    fromSec: 0,
    toSec: 2,
    description: "Satu kata/frasa besar di tengah, tampil detik 0–2.",
  },
  {
    id: "subscribe-cta",
    name: "Subscribe CTA",
    fromSec: 0,
    toSec: 0,
    description: "Tombol subscribe di pojok — dipakai di 3 detik terakhir klip.",
  },
];

export function getHyperframeTemplate(id: string): HyperframeTemplate {
  return HYPERFRAME_TEMPLATES.find((t) => t.id === id) ?? HYPERFRAME_TEMPLATES[0];
}

const W = 1080;
const H = 1920;

function drawTemplate(
  ctx: CanvasRenderingContext2D,
  templateId: string,
  text: string,
  subtext: string,
): void {
  ctx.clearRect(0, 0, W, H);

  if (templateId === "lower-third") {
    ctx.fillStyle = "rgba(10,10,10,0.72)";
    roundRect(ctx, 60, H - 380, W - 120, 200, 24);
    ctx.fill();
    ctx.fillStyle = "#facc15";
    ctx.fillRect(60, H - 380, 16, 200);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 58px Inter, system-ui, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillText(truncate(ctx, text, W - 220), 110, H - 350);
    if (subtext) {
      ctx.fillStyle = "#d4d4d4";
      ctx.font = "500 38px Inter, system-ui, sans-serif";
      ctx.fillText(truncate(ctx, subtext, W - 220), 110, H - 270);
    }
  } else if (templateId === "punch-title") {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    roundRect(ctx, 60, H / 2 - 160, W - 120, 320, 28);
    ctx.fill();
    ctx.fillStyle = "#facc15";
    ctx.font = "800 110px Inter, system-ui, sans-serif";
    ctx.fillText(truncate(ctx, text.toUpperCase(), W - 200), W / 2, H / 2);
    ctx.textAlign = "left";
  } else if (templateId === "subscribe-cta") {
    // Tombol subscribe di bawah tengah — tampil di akhir klip.
    ctx.fillStyle = "#ef4444";
    roundRect(ctx, W / 2 - 260, H - 300, 520, 120, 60);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 56px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SUBSCRIBE", W / 2, H - 238);
    ctx.textAlign = "left";
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

/** Render template jadi PNG transparan (Blob) — siap di-overlay ffmpeg. */
export async function renderHyperframeOverlayPng(
  templateId: string,
  text: string,
  subtext = "",
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia di browser ini.");
  drawTemplate(ctx, templateId, text, subtext);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Gagal render overlay HyperFrames ke PNG.");
  return blob;
}
