// Impor dari URL YouTube — cek info video (oEmbed) + generator perintah
// yt-dlp. Self-contained: tidak menerima props.
//
// Alur: user paste URL YouTube -> "Cek video" -> info video (thumbnail,
// judul, author) tampil -> pilih jenis download -> copy perintah yt-dlp
// -> jalankan di terminal laptop -> drag-drop file hasilnya ke langkah 1.
// Video TIDAK di-download dari browser (CORS + YouTube memblokir).
import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faCopy, faDownload } from "@fortawesome/free-solid-svg-icons";
import { faYoutube as faYoutubeBrand } from "@fortawesome/free-brands-svg-icons";
import {
  YTDLP_KINDS,
  YTDLP_INSTALL_STEPS,
  buildYtDlpCommand,
  type YtDlpKind,
} from "../lib/references";
import { fetchYouTubeInfo, type YouTubeVideoInfo } from "../lib/youtube";

export default function YouTubeImport() {
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<YouTubeVideoInfo | null>(null);
  const [kind, setKind] = useState<YtDlpKind>("video");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // Perintah dibangun dari URL kanonis (watch URL hasil parse), supaya
  // varian shorts/live/embed tetap menghasilkan perintah yang benar.
  const command = info ? buildYtDlpCommand(info.url, kind) : "";

  async function checkVideo() {
    setLoading(true);
    setError("");
    setInfo(null);
    try {
      const result = await fetchYouTubeInfo(url);
      setInfo(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  async function copyCommand() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="yt-box">
      <h3>
        <FontAwesomeIcon icon={faYoutubeBrand} /> 05 · yt-dlp — download referensi (lokal)
      </h3>
      <p className="muted" style={{ margin: "0 0 12px" }}>
        yt-dlp tidak bisa jalan di browser. Paste URL YouTube, cek videonya, copy perintahnya,
        jalankan di terminal laptop, lalu drag-drop file hasilnya ke langkah 1.
      </p>
      <div className="field">
        <label htmlFor="yt-url">URL YouTube</label>
        <input
          id="yt-url"
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </div>
      <button className="btn btn-primary" onClick={checkVideo} disabled={loading || !url.trim()}>
        {loading ? "Lagi cek…" : "Cek video"}
      </button>
      {error && (
        <p className="muted" style={{ color: "var(--danger, #e5484d)" }}>
          {error}
        </p>
      )}
      {info && (
        <>
          <div className="field" style={{ marginTop: 12 }}>
            {info.thumbnail && (
              <img
                src={info.thumbnail}
                alt={`Thumbnail ${info.title}`}
                style={{ maxWidth: "100%", borderRadius: 8, display: "block" }}
              />
            )}
            <strong style={{ display: "block", marginTop: 8 }}>{info.title}</strong>
            {info.author && <span className="muted">{info.author}</span>}
          </div>
          <div className="field">
            <label htmlFor="yt-kind">
              <FontAwesomeIcon icon={faDownload} /> Jenis download
            </label>
            <select
              id="yt-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as YtDlpKind)}
            >
              {YTDLP_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} — {k.description}
                </option>
              ))}
            </select>
          </div>
          <div className="copy-row">
            <pre>{command}</pre>
            <button className="btn btn-ghost" onClick={copyCommand}>
              <FontAwesomeIcon icon={copied ? faCheck : faCopy} /> {copied ? "Tersalin" : "Copy"}
            </button>
          </div>
        </>
      )}
      <ol>
        {YTDLP_INSTALL_STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </div>
  );
}
