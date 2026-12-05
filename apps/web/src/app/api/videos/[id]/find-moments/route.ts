import { NextResponse } from "next/server";
import { requireLogin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/jobs";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireLogin();
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const video = await prisma.video.findUnique({ where: { id } });
  if (!video) return NextResponse.json({ error: "video tidak ditemukan" }, { status: 404 });
  if (!video.sourceUrl && !video.filePath) {
    return NextResponse.json({ error: "video belum punya sumber (URL/file)" }, { status: 400 });
  }

  await prisma.video.update({ where: { id }, data: { status: "FINDING_MOMENTS", errorMessage: null } });
  const job = await enqueueJob(id, "find_moments");

  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/html")) {
    return NextResponse.redirect(new URL(`/videos/${id}`, req.url), 303);
  }
  return NextResponse.json({ jobId: job.id }, { status: 202 });
}
