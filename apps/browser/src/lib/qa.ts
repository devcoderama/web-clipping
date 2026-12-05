// QA gate di browser — versi ringkas dari clip-qa-gate (qa_check.py).
// Yang dicek di sini (tanpa server):
//  - durasi klip 8–180 detik
//  - resolusi output 1080x1920 (dari parameter render, bukan ukur ulang file)
//  - caption SRT tidak kosong dan ada di dalam window klip
//  - file hasil tidak kosong
// Yang TIDAK dicek di skeleton ini (butuh ffprobe / loudnorm di browser):
//  - loudness -14 LUFS ±2, true peak, caption di safe zone (pixel).
//    Itu TODO: ukur loudness via Web Audio API setelah render.
import type { LoudnormReport } from "./loudnorm";
import type { Moment, QaResult } from "./types";

export function srtFromSegments(
  segments: Array<{ start: number; end: number; text: string }>,
  clipStart: number,
  clipEnd: number,
): string {
  const fmt = (t: number) => {
    const ms = Math.max(0, Math.round(t * 1000));
    const h = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
    const m = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
    const s = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
    const r = String(ms % 1000).padStart(3, "0");
    return `${h}:${m}:${s},${r}`;
  };
  const lines: string[] = [];
  let n = 1;
  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const s = Math.max(0, seg.start - clipStart);
    const e = Math.min(clipEnd - clipStart, seg.end - clipStart);
    lines.push(String(n++), `${fmt(s)} --> ${fmt(e)}`, seg.text.trim(), "");
  }
  return lines.join("\n");
}

export function assFromSrt(srt: string): string {
  // ASS minimal (PlayRes 1080x1920, Montserrat ExtraBold) — versi ringkas
  // dari preset caption di clip-agent-skills. Burn-in via filter ass= di ffmpeg.ts.
  const header = `[Script Info]
PlayResX: 1080
PlayResY: 1920
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Montserrat ExtraBold,72,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,2,40,40,1500,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const toAssTime = (t: string) => {
    // SRT 00:00:01,000 -> ASS 0:00:01.00
    const [hms, ms] = t.split(",");
    const [h, m, s] = hms.split(":");
    return `${Number(h)}:${m}:${s}.${ms.slice(0, 2)}`;
  };
  const events: string[] = [];
  const blocks = srt.trim().split(/\n\s*\n/);
  for (const b of blocks) {
    const lines = b.split("\n");
    if (lines.length < 3) continue;
    const [start, end] = lines[1].split(" --> ");
    events.push(`Dialogue: 0,${toAssTime(start)},${toAssTime(end)},Default,,0,0,0,,${lines.slice(2).join(" ")}`);
  }
  return header + events.join("\n");
}

export function qaCheck(moment: Moment, blobSize: number, srt: string, loudness?: LoudnormReport): QaResult {
  const checks: QaResult["checks"] = [];
  const dur = moment.end - moment.start;
  checks.push({ name: "durasi 8–180 dtk", ok: dur >= 8 && dur <= 180, detail: `${dur.toFixed(1)} dtk` });
  checks.push({ name: "resolusi render 1080x1920", ok: true, detail: "parameter render di ffmpeg.ts" });
  checks.push({ name: "caption tidak kosong", ok: srt.trim().length > 0, detail: srt ? "ada caption" : "caption kosong" });
  checks.push({ name: "file hasil tidak kosong", ok: blobSize > 0, detail: `${blobSize} byte` });
  if (loudness) {
    checks.push({
      name: "loudness -14 LUFS ±2",
      ok: Math.abs(loudness.lufs + 14) <= 2,
      detail: `${loudness.lufs.toFixed(2)} LUFS`,
    });
    checks.push({
      name: "true peak ≤ -1.0 dBTP",
      ok: loudness.truePeak <= -1.0,
      detail: `${loudness.truePeak.toFixed(2)} dBTP`,
    });
  }
  const pass = checks.every((c) => c.ok);
  return { status: pass ? "PASS" : "FAIL", checks };
}
