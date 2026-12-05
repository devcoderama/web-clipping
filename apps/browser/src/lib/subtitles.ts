// Whisper — subtitle (tool 04), bagian word-level / karaoke.
// whisper.ts memberi segmen (start/end/teks). File ini memecah tiap
// segmen jadi kata-kata dengan timestamp hasil interpolasi merata,
// lalu membangun ASS karaoke (tag \k) — caption kata-per-kata yang
// berubah warna mengikuti ucapan, seperti preset whisper-subtitles
// di clip-agent-skills.
//
// Jujur: timestamp kata di sini INTERPOLASI (dibagi rata dari durasi
// segmen), bukan hasil word-level Whisper yang sesungguhnya. Akurasinya
// cukup buat karaoke kasar; kalau mau akurat penuh, Whisper harus
// dipanggil dengan return_timestamps "word" dan kata-katanya dipakai
// langsung (lihat TODO di bawah).

export interface WordTiming {
  word: string;
  start: number; // detik, relatif ke awal video
  end: number;
}

export interface TimedSegment {
  start: number;
  end: number;
  text: string;
}

/** Pecah satu segmen jadi kata-kata, timestamp dibagi rata. */
export function splitWords(seg: TimedSegment): WordTiming[] {
  const words = seg.text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const dur = Math.max(0.1, seg.end - seg.start);
  const per = dur / words.length;
  return words.map((word, i) => ({
    word,
    start: seg.start + i * per,
    end: seg.start + (i + 1) * per,
  }));
}

export function wordsFromSegments(
  segments: TimedSegment[],
  clipStart: number,
  clipEnd: number,
): WordTiming[] {
  const out: WordTiming[] = [];
  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    for (const w of splitWords(seg)) {
      out.push({
        word: w.word,
        start: Math.max(0, w.start - clipStart),
        end: Math.min(clipEnd - clipStart, w.end - clipStart),
      });
    }
  }
  return out;
}

function toAssTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
  const s = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
  const cs = String(Math.floor((ms % 1000) / 10)).padStart(2, "0");
  return `${h}:${m}:${s}.${cs}`;
}

const KARAOKE_HEADER = `[Script Info]
PlayResX: 1080
PlayResY: 1920
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Montserrat ExtraBold,72,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,2,40,40,1500,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

/**
 * ASS karaoke: satu Dialogue per segmen, tiap kata diberi tag {\kN}
 * (N = durasi kata dalam centisecond). Player/filter ASS yang mendukung
 * karaoke akan mewarnai kata yang sedang diucapkan.
 */
export function karaokeAssFromSegments(
  segments: TimedSegment[],
  clipStart: number,
  clipEnd: number,
): string {
  const events: string[] = [];
  for (const seg of segments) {
    if (seg.end <= clipStart || seg.start >= clipEnd) continue;
    const s = Math.max(0, seg.start - clipStart);
    const e = Math.min(clipEnd - clipStart, seg.end - clipStart);
    const words = splitWords(seg);
    const tagged = words
      .map((w) => {
        const cs = Math.max(1, Math.round((w.end - w.start) * 100));
        return `{\\k${cs}}${w.word}`;
      })
      .join(" ");
    events.push(`Dialogue: 0,${toAssTime(s)},${toAssTime(e)},Default,,0,0,0,,${tagged}`);
  }
  return KARAOKE_HEADER + events.join("\n");
}
