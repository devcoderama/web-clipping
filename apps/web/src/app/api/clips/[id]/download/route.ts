import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import { requireLogin } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireLogin();
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const clip = await prisma.clip.findUnique({ where: { id } });
  if (!clip) return NextResponse.json({ error: "klip tidak ditemukan" }, { status: 404 });

  // clipPath harus di dalam /data — jangan layani path di luar itu.
  const dataDir = process.env.DATA_DIR ?? "/data";
  if (!clip.clipPath.startsWith(dataDir)) {
    return NextResponse.json({ error: "path klip tidak valid" }, { status: 400 });
  }
  try {
    const buf = await fs.readFile(clip.clipPath);
    const name = clip.clipPath.split("/").pop() ?? "klip.mp4";
    return new NextResponse(buf, {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": `attachment; filename="${name}"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "file klip tidak ada di disk" }, { status: 404 });
  }
}
