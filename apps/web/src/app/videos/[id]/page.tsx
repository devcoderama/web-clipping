import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { promises as fs } from "node:fs";
import { isLoggedIn } from "@/lib/auth";
import { prisma, videoDir } from "@/lib/db";
import { parseMomentsFile } from "@/lib/jobs";

export default async function VideoDetail({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isLoggedIn())) redirect("/login");
  const { id } = await params;
  const video = await prisma.video.findUnique({
    where: { id },
    include: { clips: { orderBy: { score: "desc" } }, jobs: { orderBy: { createdAt: "desc" } } },
  });
  if (!video) notFound();

  let moments: ReturnType<typeof parseMomentsFile> = [];
  if (video.momentsPath) {
    try {
      moments = parseMomentsFile(await fs.readFile(video.momentsPath, "utf-8"));
    } catch {
      moments = [];
    }
  }

  return (
    <div>
      <p><Link href="/">← Dashboard</Link></p>
      <h1>{video.title}</h1>
      <p className="muted">Status: {video.status} {video.errorMessage ? `— ${video.errorMessage}` : ""}</p>
      {video.sourceUrl && <p className="muted">Sumber: {video.sourceUrl}</p>}

      <div className="card">
        <h2>1. Cari momen</h2>
        <form action={`/api/videos/${video.id}/find-moments`} method="post">
          <button type="submit">Cari momen (find_moments / clipkit --find-moments)</button>
        </form>
        <p className="muted">Hasil: moments.json — 5–10 kandidat + skor, tanpa LLM.</p>
      </div>

      <div className="card">
        <h2>2. Momen ({moments.length})</h2>
        {moments.length === 0 && <p className="muted">Belum ada moments.json. Jalankan langkah 1 dulu.</p>}
        <form action={`/api/videos/${video.id}/clip`} method="post">
          <p>
            <label>Style<br />
              <select name="style" defaultValue={process.env.CLIP_STYLE ?? "gaming-hype"}>
                <option value="podcast-clean">podcast-clean</option>
                <option value="gaming-hype">gaming-hype</option>
                <option value="fakta-listicle">fakta-listicle</option>
                <option value="musik-perform">musik-perform</option>
                <option value="storytelling">storytelling</option>
              </select>
            </label>
          </p>
          {moments.map((m, i) => (
            <p key={i}>
              <label>
                <input type="checkbox" name="moments" value={String(i)} defaultChecked={i < 3} />{" "}
                {m.start.toFixed(1)}s–{m.end.toFixed(1)}s · skor {m.score} · {m.hook || m.alasan}
              </label>
            </p>
          ))}
          <button type="submit" disabled={moments.length === 0}>Produksi klip terpilih (clipkit)</button>
        </form>
      </div>

      <div className="card">
        <h2>3. Klip ({video.clips.length})</h2>
        {video.clips.map((c) => (
          <p key={c.id}>
            <strong>{c.title}</strong> · skor {c.score} · QA {c.qaStatus} ·{" "}
            <a href={`/api/clips/${c.id}/download`}>Download</a>
            <br /><span className="muted">{c.reason}</span>
          </p>
        ))}
        {video.clips.length === 0 && <p className="muted">Belum ada klip.</p>}
      </div>

      <div className="card">
        <h2>Job</h2>
        {video.jobs.map((j) => (
          <p key={j.id} className="muted">{j.type} — {j.status} {j.progress}% — {j.createdAt.toLocaleString("id-ID")}</p>
        ))}
        <p className="muted">Log lengkap ada di kolom logs job (lihat via DB / log worker). File hasil di {videoDir(video.id)}.</p>
      </div>
    </div>
  );
}
