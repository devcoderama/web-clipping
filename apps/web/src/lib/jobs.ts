import { prisma } from "./db";

/** Buat Job baru. Worker (Python) mengambil Job QUEUED dari SQLite. */
export async function enqueueJob(
  videoId: string,
  type: "find_moments" | "clipping",
  payload?: Record<string, unknown>,
) {
  return prisma.job.create({
    data: {
      videoId,
      type,
      status: "QUEUED",
      payload: payload ? JSON.stringify(payload) : null,
    },
  });
}

export function parseMomentsFile(raw: string): Array<{
  start: number;
  end: number;
  score: number;
  alasan?: string;
  hook?: string;
  layout?: string;
}> {
  // Format moments.json dari clip-agent-skills / youtube-clipping:
  // { video_id, video_title, generated_at, moments: [{start, end, score, alasan, hook, layout}] }
  const parsed = JSON.parse(raw) as {
    moments?: Array<Record<string, unknown>>;
  };
  const moments = parsed.moments ?? [];
  return moments.map((m) => ({
    start: Number(m.start),
    end: Number(m.end),
    score: Number(m.score ?? 0),
    alasan: typeof m.alasan === "string" ? m.alasan : "",
    hook: typeof m.hook === "string" ? m.hook : "",
    layout: typeof m.layout === "string" ? m.layout : "v3-split",
  }));
}
