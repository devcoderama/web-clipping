import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import { requireLogin } from "@/lib/auth";
import { prisma, videoDir } from "@/lib/db";

const ALLOWED_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

export async function POST(req: Request) {
  try {
    await requireLogin();
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const form = await req.formData();
  const title = String(form.get("title") ?? "").trim();
  const sourceUrl = String(form.get("sourceUrl") ?? "").trim();
  const file = form.get("file") as File | null;

  if (!title) return NextResponse.json({ error: "title wajib diisi" }, { status: 400 });
  if (!sourceUrl && (!file || file.size === 0)) {
    return NextResponse.json({ error: "isi URL YouTube atau upload file" }, { status: 400 });
  }
  if (file && file.size > 0) {
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: `tipe file tidak didukung: ${file.type}` }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "file lebih dari 2 GB" }, { status: 400 });
    }
  }

  const video = await prisma.video.create({
    data: {
      title,
      sourceType: sourceUrl ? "YOUTUBE_URL" : "UPLOAD",
      sourceUrl: sourceUrl || null,
      status: "UPLOADED",
    },
  });

  if (file && file.size > 0) {
    const dir = videoDir(video.id);
    await fs.mkdir(dir, { recursive: true });
    const buf = Buffer.from(await file.arrayBuffer());
    const ext = file.name.split(".").pop() ?? "mp4";
    const filePath = `${dir}/original.${ext}`;
    await fs.writeFile(filePath, buf);
    await prisma.video.update({ where: { id: video.id }, data: { filePath } });
  }

  // Form dari dashboard (browser) mengharapkan redirect, API mengharapkan JSON.
  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/html")) {
    return NextResponse.redirect(new URL(`/videos/${video.id}`, req.url), 303);
  }
  return NextResponse.json({ id: video.id }, { status: 201 });
}
