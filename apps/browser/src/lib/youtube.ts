// URL YouTube — parse ID + ambil info video lewat oEmbed publik.
//
// PENTING: browser TIDAK BISA download video YouTube langsung (CORS +
// YouTube memblokir). File ini cuma mengambil info video (judul, author,
// thumbnail) buat ditampilkan di UI, dan perintah yt-dlp-nya tetap
// dibangun di lib/references.ts buat dijalankan di terminal laptop.
// Tidak ada API key — endpoint oEmbed YouTube bersifat publik.
export interface YouTubeVideoInfo {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  url: string;
}

// Host YouTube yang diterima (termasuk subdomain mobile + musik).
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
]);

// ID video YouTube selalu 11 karakter dari alfabet ini.
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Ambil ID video (11 karakter) dari berbagai bentuk URL YouTube.
 * Mendukung: youtube.com/watch?v=ID, youtu.be/ID, youtube.com/shorts/ID,
 * youtube.com/live/ID, youtube.com/embed/ID, plus host m./music.
 * Return null bila bukan URL YouTube atau tidak ada ID yang valid.
 */
export function parseYouTubeId(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  // Terima URL tanpa skema ("youtube.com/watch?v=...") dengan menambahkan
  // https:// dulu — new URL() butuh skema.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname.replace(/\/+$/, ""); // buang garis miring akhir
  const segments = path.split("/").filter(Boolean);

  let candidate: string | null = null;
  if (host === "youtu.be") {
    // youtu.be/ID (abaikan ?t=... dan sejenisnya — cuma segmen pertama).
    candidate = segments[0] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === "watch") {
      candidate = u.searchParams.get("v");
    } else if (segments[0] === "shorts" || segments[0] === "live" || segments[0] === "embed") {
      candidate = segments[1] ?? null;
    } else {
      return null;
    }
  } else {
    return null;
  }
  if (!candidate || !VIDEO_ID_RE.test(candidate)) return null;
  return candidate;
}

interface OEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
}

/**
 * Ambil info video (judul, author, thumbnail) lewat oEmbed publik
 * YouTube — endpoint ini mengizinkan CORS, jadi bisa dipanggil langsung
 * dari browser tanpa API key.
 * Throw Error("URL YouTube tidak valid") bila ID tidak bisa di-parse,
 * atau Error("Tidak bisa mengambil info video — cek URL-nya / video
 * mungkin privat") bila fetch gagal / respons bukan ok / JSON tidak
 * punya title.
 */
export async function fetchYouTubeInfo(url: string): Promise<YouTubeVideoInfo> {
  const id = parseYouTubeId(url);
  if (!id) throw new Error("URL YouTube tidak valid");
  const watchUrl = `https://www.youtube.com/watch?v=${id}`;
  let res: Response;
  try {
    res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
    );
  } catch {
    throw new Error("Tidak bisa mengambil info video — cek URL-nya / video mungkin privat");
  }
  if (!res.ok) {
    throw new Error("Tidak bisa mengambil info video — cek URL-nya / video mungkin privat");
  }
  let data: OEmbedResponse;
  try {
    data = (await res.json()) as OEmbedResponse;
  } catch {
    throw new Error("Tidak bisa mengambil info video — cek URL-nya / video mungkin privat");
  }
  if (!data.title) {
    throw new Error("Tidak bisa mengambil info video — cek URL-nya / video mungkin privat");
  }
  return {
    id,
    title: data.title,
    author: data.author_name ?? "",
    thumbnail: data.thumbnail_url ?? "",
    url: watchUrl,
  };
}
