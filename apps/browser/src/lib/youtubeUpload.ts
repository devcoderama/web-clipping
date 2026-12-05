// Upload YouTube dari browser — Google Identity Services (GIS) + resumable upload.
// Browser-only: tidak ada server, tidak ada database, tidak ada client secret.
// Client ID disimpan di localStorage (bukan rahasia). Access token HANYA di memori
// modul ini — hilang saat tab ditutup, TIDAK PERNAH ditulis ke localStorage,
// TIDAK PERNAH di-log ke console, TIDAK PERNAH di-commit ke repo.
//
// Protokol (terverifikasi dari developers.google.com):
// - GIS token model: google.accounts.oauth2.initTokenClient + requestAccessToken
//   (https://developers.google.com/identity/oauth2/web/guides/use-token-model)
// - Resumable upload: POST .../upload/youtube/v3/videos?uploadType=resumable
//   -> header Location berisi session URL, lalu PUT chunk ke session URL
//   (https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol)

export const YOUTUBE_UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
export const YOUTUBE_CLIENT_ID_KEY = "webclipping.youtube.clientId";

// Ukuran chunk 8 MB — wajib kelipatan 256 KiB menurut protokol resumable Google.
const CHUNK_SIZE = 8 * 1024 * 1024;
// Batas judul video YouTube: 100 karakter.
const MAX_TITLE_LENGTH = 100;
// Batas total tag YouTube: 500 karakter (tag kita jauh di bawah itu).
const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const GIS_SCRIPT_ID = "webclipping-gis-script";

// ---------------------------------------------------------------------------
// Tipe minimal GIS — sengaja sempit, hanya yang dipakai modul ini.
// GIS tidak punya tipe bawaan tanpa paket npm, jadi dideklarasikan lokal.
// ---------------------------------------------------------------------------

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GisOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (resp: GisTokenResponse) => void;
  }) => GisTokenClient;
  revoke: (token: string, done?: () => void) => void;
}

interface GisWindow {
  google?: {
    accounts?: {
      oauth2?: GisOAuth2;
    };
  };
}

function getGis(): GisOAuth2 | null {
  // Cast sempit ke window — GIS dimuat dinamis lewat <script>, bukan dari npm,
  // jadi tidak ada tipe global google. `as unknown as` dipakai agar cast-nya eksplisit.
  const w = window as unknown as GisWindow;
  return w.google?.accounts?.oauth2 ?? null;
}

// ---------------------------------------------------------------------------
// Client ID — disimpan di localStorage browser saja (bukan rahasia).
// ---------------------------------------------------------------------------

export function getStoredClientId(): string | null {
  try {
    return localStorage.getItem(YOUTUBE_CLIENT_ID_KEY);
  } catch {
    // localStorage bisa tidak tersedia (mode privat ketat) — anggap belum ada.
    return null;
  }
}

export function setStoredClientId(id: string): void {
  try {
    localStorage.setItem(YOUTUBE_CLIENT_ID_KEY, id.trim());
  } catch {
    // Penyimpanan gagal (mis. mode privat) — abaikan, user tetap bisa lanjut
    // selama sesi ini karena Client ID juga dipegang state komponen.
  }
}

export function clearStoredClientId(): void {
  try {
    localStorage.removeItem(YOUTUBE_CLIENT_ID_KEY);
  } catch {
    // Abaikan — tidak ada yang bisa dilakukan bila storage tidak bisa ditulis.
  }
}

// ---------------------------------------------------------------------------
// Access token — HANYA di memori modul. JANGAN PERNAH simpan ke localStorage.
// ---------------------------------------------------------------------------

let accessToken: string | null = null;
let tokenExpiresAt = 0; // epoch ms; 0 = tidak ada token

export function isYouTubeConnected(): boolean {
  return accessToken !== null && Date.now() < tokenExpiresAt;
}

export function disconnectYouTube(): void {
  const token = accessToken;
  accessToken = null;
  tokenExpiresAt = 0;
  if (token) {
    try {
      // Cabut token di sisi Google bila GIS tersedia; gagal pun tidak masalah,
      // token sudah dibuang dari memori sehingga tidak bisa dipakai lagi.
      getGis()?.revoke(token);
    } catch {
      // Abaikan — token lokal sudah dibersihkan.
    }
  }
}

// ---------------------------------------------------------------------------
// Muat script Google Identity Services secara dinamis.
// ---------------------------------------------------------------------------

export async function loadGIS(): Promise<void> {
  if (getGis()) return;
  const existing = document.getElementById(GIS_SCRIPT_ID);
  if (existing) {
    // Script sedang dimuat oleh pemanggil lain — tunggu sampai GIS muncul.
    await waitForGis(15_000);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.id = GIS_SCRIPT_ID;
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    const timer = window.setTimeout(() => {
      script.remove();
      reject(new Error("Gagal memuat Google Identity Services — cek koneksi internet"));
    }, 15_000);
    script.onload = () => {
      window.clearTimeout(timer);
      if (getGis()) resolve();
      else reject(new Error("Gagal memuat Google Identity Services — cek koneksi internet"));
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error("Gagal memuat Google Identity Services — cek koneksi internet"));
    };
    document.head.appendChild(script);
  });
}

async function waitForGis(timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (!getGis()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Gagal memuat Google Identity Services — cek koneksi internet");
    }
    await new Promise((r) => window.setTimeout(r, 100));
  }
}

// ---------------------------------------------------------------------------
// Hubungkan akun Google (OAuth implicit flow, token model GIS).
// Harus dipanggil dari gestur user (klik tombol) — kalau tidak, popup diblokir.
// ---------------------------------------------------------------------------

export async function connectYouTube(clientId: string): Promise<void> {
  const id = clientId.trim();
  if (!id) {
    throw new Error("Client ID kosong — paste Client ID dari Google Cloud dulu");
  }
  await loadGIS();
  const gis = getGis();
  if (!gis) {
    throw new Error("Gagal memuat Google Identity Services — cek koneksi internet");
  }
  await new Promise<void>((resolve, reject) => {
    const client = gis.initTokenClient({
      client_id: id,
      scope: YOUTUBE_UPLOAD_SCOPE,
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(pesanErrorGis(resp.error)));
          return;
        }
        if (!resp.access_token) {
          reject(new Error("Google tidak mengembalikan access token — coba hubungkan lagi"));
          return;
        }
        // Token GIS umumnya berlaku ~1 jam. Kurangi 60 detik sebagai margin aman
        // supaya token tidak kedaluwarsa di tengah upload.
        const expiresInMs = Math.max(0, (resp.expires_in ?? 3600) - 60) * 1000;
        accessToken = resp.access_token;
        tokenExpiresAt = Date.now() + expiresInMs;
        resolve();
      },
    });
    // prompt "" = biarkan GIS yang memutuskan: pertama kali tampilkan consent,
    // berikutnya cukup pilih akun / diam-diam bila sesi masih berlaku.
    // requestAccessToken HARUS dari gestur user, kalau tidak popup diblokir.
    try {
      client.requestAccessToken({ prompt: "" });
    } catch {
      reject(new Error("Popup diblokir browser — izinkan popup untuk situs ini lalu coba lagi"));
    }
  });
}

function pesanErrorGis(error: string): string {
  switch (error) {
    case "access_denied":
      return "Izin ditolak — hubungkan lagi bila mau upload";
    case "popup_closed_by_user":
      return "Popup ditutup sebelum selesai — klik Hubungkan lagi";
    case "popup_blocked_by_browser":
      return "Popup diblokir browser — izinkan popup untuk situs ini lalu coba lagi";
    case "immediate_failed":
      return "Tidak bisa masuk otomatis — klik Hubungkan lagi dan pilih akun Google";
    default:
      return `Gagal menghubungkan YouTube (${error}) — coba lagi`;
  }
}

// ---------------------------------------------------------------------------
// Metadata video
// ---------------------------------------------------------------------------

export interface YouTubeVideoMetadata {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: "private" | "unlisted" | "public";
  categoryId: string;
}

export type PrivacyStatus = YouTubeVideoMetadata["privacyStatus"];

/** Potong judul ke maks 100 karakter, usahakan di batas kata, tambah "…" bila dipotong. */
function potongJudul(title: string): string {
  const t = title.trim();
  if (t.length <= MAX_TITLE_LENGTH) return t;
  // Sisakan 1 karakter untuk "…".
  const batas = t.slice(0, MAX_TITLE_LENGTH - 1);
  const spasiTerakhir = batas.lastIndexOf(" ");
  const potongan = spasiTerakhir > 40 ? batas.slice(0, spasiTerakhir) : batas;
  return `${potongan.trimEnd()}…`;
}

export function buildVideoMetadata(
  clip: { title: string; hook?: string; start: number; end: number },
  privacyStatus: PrivacyStatus,
  categoryId: string,
): YouTubeVideoMetadata {
  const hook = clip.hook?.trim();
  const description =
    (hook ? `${hook}\n\n` : "") +
    `Klip ${clip.start.toFixed(1)}s–${clip.end.toFixed(1)}s · dibuat dengan web-clipping (browser-only, tanpa server).`;
  return {
    title: potongJudul(clip.title),
    description,
    // Sengaja pendek — total tag jauh di bawah batas 500 karakter YouTube.
    tags: ["shorts", "web-clipping"],
    privacyStatus,
    // "22" = People & Blogs. Bila kosong, pakai default itu.
    categoryId: categoryId.trim() || "22",
  };
}

// ---------------------------------------------------------------------------
// Upload resumable ke YouTube Data API v3
// ---------------------------------------------------------------------------

async function bacaPesanErrorApi(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    };
    const reason = data.error?.errors?.[0]?.reason;
    const message = data.error?.message;
    if (message) return reason ? `${message} (${reason})` : message;
  } catch {
    // Body bukan JSON — pakai status HTTP saja.
  }
  return `YouTube menolak permintaan (HTTP ${res.status})`;
}

function pesanErrorJaringan(e: unknown): Error {
  if (e instanceof Error && e.message === "TOKEN_EXPIRED") return e;
  if (e instanceof TypeError) {
    return new Error("Gagal terhubung ke YouTube — cek koneksi internet lalu coba lagi");
  }
  if (e instanceof Error) return e;
  return new Error("Upload gagal — coba lagi");
}

export async function uploadToYouTube(
  blob: Blob,
  metadata: YouTubeVideoMetadata,
  onProgress: (pct: number) => void,
): Promise<{ videoId: string; url: string }> {
  if (!isYouTubeConnected() || !accessToken) {
    throw new Error("TOKEN_EXPIRED");
  }
  if (blob.size === 0) {
    throw new Error("File klip kosong — render ulang klipnya dulu");
  }
  const token = accessToken;
  const total = blob.size;

  // Langkah 1 — mulai sesi resumable. Respons 200 berisi header Location
  // (session URL) untuk PUT chunk berikutnya.
  let sessionUrl: string;
  try {
    const res = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": "video/mp4",
          "X-Upload-Content-Length": String(total),
        },
        body: JSON.stringify({
          snippet: {
            title: metadata.title,
            description: metadata.description,
            tags: metadata.tags,
            categoryId: metadata.categoryId,
          },
          status: { privacyStatus: metadata.privacyStatus },
        }),
      },
    );
    if (res.status === 401) throw new Error("TOKEN_EXPIRED");
    if (!res.ok) throw new Error(await bacaPesanErrorApi(res));
    sessionUrl = res.headers.get("Location") ?? "";
    if (!sessionUrl) {
      throw new Error("YouTube tidak mengembalikan URL sesi upload — coba lagi");
    }
  } catch (e) {
    throw pesanErrorJaringan(e);
  }

  // Langkah 2 — kirim file per chunk 8 MB. 308 = "Resume Incomplete", lanjut
  // chunk berikutnya. 200/201 pada chunk terakhir = selesai, body berisi { id }.
  let terkirim = 0;
  try {
    while (terkirim < total) {
      const akhir = Math.min(terkirim + CHUNK_SIZE, total);
      const chunk = blob.slice(terkirim, akhir);
      const res = await fetch(sessionUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "video/mp4",
          "Content-Range": `bytes ${terkirim}-${akhir - 1}/${total}`,
        },
        body: chunk,
      });
      if (res.status === 401) throw new Error("TOKEN_EXPIRED");
      if (res.status === 308) {
        // Server mungkin sudah menerima lebih dari yang kita kira (mis. retry
        // setelah putus di tengah chunk) — sinkronkan dari header Range.
        const range = res.headers.get("Range");
        const cocok = range ? /bytes=0-(\d+)/.exec(range) : null;
        terkirim = cocok ? Number(cocok[1]) + 1 : akhir;
        onProgress(Math.round((terkirim / total) * 100));
        continue;
      }
      if (res.status === 200 || res.status === 201) {
        const data = (await res.json()) as { id?: string };
        if (!data.id) throw new Error("YouTube tidak mengembalikan ID video — cek YouTube Studio");
        onProgress(100);
        return { videoId: data.id, url: `https://www.youtube.com/shorts/${data.id}` };
      }
      throw new Error(await bacaPesanErrorApi(res));
    }

    // Sampai sini semua byte terkirim tapi server belum mengembalikan ID
    // (mis. chunk terakhir dijawab 308). Tanyakan status sesi ke server.
    const res = await fetch(sessionUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Range": `bytes */${total}`,
      },
    });
    if (res.status === 401) throw new Error("TOKEN_EXPIRED");
    if (res.status === 200 || res.status === 201) {
      const data = (await res.json()) as { id?: string };
      if (!data.id) throw new Error("YouTube tidak mengembalikan ID video — cek YouTube Studio");
      onProgress(100);
      return { videoId: data.id, url: `https://www.youtube.com/shorts/${data.id}` };
    }
    throw new Error(await bacaPesanErrorApi(res));
  } catch (e) {
    throw pesanErrorJaringan(e);
  }
}
