import Link from "next/link";
import { redirect } from "next/navigation";
import { isLoggedIn } from "@/lib/auth";
import { prisma } from "@/lib/db";

export default async function Dashboard() {
  if (!(await isLoggedIn())) redirect("/login");

  const videos = await prisma.video.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { clips: true } }, jobs: { orderBy: { createdAt: "desc" }, take: 1 } },
  });

  return (
    <div>
      <h1>web-clipping</h1>
      <p className="muted">Pemakaian pribadi — upload / URL YouTube, cari momen pakai script, produksi klip pakai clipkit.</p>

      <form action="/api/videos" method="post" encType="multipart/form-data" className="card">
        <h2>Video baru</h2>
        <p>
          <label>Judul<br /><input name="title" required placeholder="cth. Stream Windah 12 Des" /></label>
        </p>
        <p>
          <label>URL YouTube (opsional)<br /><input name="sourceUrl" type="url" placeholder="https://www.youtube.com/watch?v=XXXX" /></label>
        </p>
        <p>
          <label>atau upload file (MP4/MOV/WebM, maks 2 GB)<br /><input name="file" type="file" accept="video/mp4,video/quicktime,video/webm" /></label>
        </p>
        <button type="submit">Buat video</button>
        <p className="muted">Isi salah satu: URL atau file. Setelah dibuat, buka detail video → “Cari momen”.</p>
      </form>

      <h2>Video</h2>
      {videos.length === 0 && <p className="muted">Belum ada video.</p>}
      {videos.map((v) => (
        <div key={v.id} className="card">
          <Link href={`/videos/${v.id}`}><strong>{v.title}</strong></Link>
          <p className="muted">{v.status} · {v._count.clips} klip · {v.jobs[0] ? `${v.jobs[0].type}: ${v.jobs[0].status} ${v.jobs[0].progress}%` : "belum ada job"}</p>
        </div>
      ))}
    </div>
  );
}
