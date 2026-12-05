import { NextResponse } from "next/server";
import { requireLogin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs";

const STYLES = ["podcast-clean", "gaming-hype", "fakta-listicle", "musik-perform", "storytelling"];

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireLogin();
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const video = await prisma.video.findUnique({ where: { id } });
  if (!video) return NextResponse.json({ error: "video tidak ditemukan" }, { status: 404 });
  if (!video.momentsPath) {
    return NextResponse.json({ error: "jalankan Cari momen dulu (moments.json belum ada)" }, { status: 400 });
  }

  const form = await req.formData();
  const style = String(form.get("style") ?? "gaming-hype");
  if (!STYLES.includes(style)) {
    return NextResponse.json({ error: `style tidak dikenal: ${style}` }, { status: 400 });
  }
  const moments = form.getAll("moments").map((v) => Number(v)).filter((n) => Number.isInteger(n));
  if (moments.length === 0 || moments.length > 5) {
    return NextResponse.json({ error: "pilih 1–5 momen" }, { status: 400 });
  }

  await prisma.video.update({ where: { id }, data: { status: "QUEUED", errorMessage: null } });
  const job = await enqueueJob(id, "clipping", { momentIndexes: moments, style });

  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/html")) {
    return NextResponse.redirect(new URL(`/videos/${id}`, req.url), 303);
  }
  return NextResponse.json({ jobId: job.id }, { status: 202 });
}
