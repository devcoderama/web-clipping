import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faLink, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { faYoutube as faYoutubeBrand } from "@fortawesome/free-brands-svg-icons";
import {
  clearStoredClientId,
  connectYouTube,
  disconnectYouTube,
  getStoredClientId,
  isYouTubeConnected,
  setStoredClientId,
} from "../lib/youtubeUpload";

interface Props {
  onStatusChange?: (connected: boolean) => void;
}

// Card Pengaturan YouTube — self-contained: semua state hidup di sini.
// Client ID disimpan di localStorage browser saja (bukan rahasia).
// Access token HANYA di memori (lib/youtubeUpload) — hilang saat tab ditutup.
export default function YouTubeSettings({ onStatusChange }: Props) {
  const [clientId, setClientId] = useState(getStoredClientId() ?? "");
  const [connected, setConnected] = useState(isYouTubeConnected());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  function simpanClientId() {
    const id = clientId.trim();
    if (!id) {
      setError("Client ID kosong — paste Client ID dari Google Cloud dulu");
      return;
    }
    if (!id.endsWith(".apps.googleusercontent.com")) {
      setError("Client ID kelihatannya salah — harus berakhiran .apps.googleusercontent.com");
      return;
    }
    setStoredClientId(id);
    setError("");
    setSaved(true);
    window.setTimeout(() => setSaved(false), 3000);
  }

  async function hubungkan() {
    if (!clientId.trim()) {
      setError("Simpan Client ID dulu sebelum menghubungkan");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await connectYouTube(clientId);
      setConnected(true);
      onStatusChange?.(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function putuskan() {
    disconnectYouTube();
    clearStoredClientId();
    setConnected(false);
    setClientId("");
    onStatusChange?.(false);
  }

  return (
    <section className="card">
      <h2>
        <FontAwesomeIcon icon={faYoutubeBrand} /> Pengaturan YouTube
      </h2>
      <p className="sub">
        Upload klip langsung ke YouTube dari browser — tanpa server. Client ID disimpan di
        browser ini saja, token hanya di memori dan hilang saat tab ditutup.
      </p>

      <p className="muted" style={{ marginTop: 0 }}>
        <strong>Cara dapat Client ID</strong> (panduan lengkap: docs/UPLOAD-YOUTUBE.md) —
        1. Buat project di Google Cloud, 2. Aktifkan YouTube Data API v3, 3. Buat OAuth Client
        ID (Web application), 4. Paste Client ID di bawah ini.
      </p>

      <div className="field">
        <label htmlFor="youtube-client-id">Client ID (Google Cloud)</label>
        <input
          id="youtube-client-id"
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="123456789012-abc....apps.googleusercontent.com"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          disabled={busy}
        />
      </div>

      <div className="clip-actions">
        <button className="btn btn-ghost" onClick={simpanClientId} disabled={busy}>
          <FontAwesomeIcon icon={faCheck} /> Simpan Client ID
        </button>
        {connected ? (
          <button className="btn btn-ghost" onClick={putuskan} disabled={busy}>
            Putuskan
          </button>
        ) : (
          <button className="btn btn-primary" onClick={hubungkan} disabled={busy}>
            <FontAwesomeIcon icon={faLink} /> {busy ? "Menghubungkan…" : "Hubungkan YouTube"}
          </button>
        )}
      </div>

      <p className="muted" style={{ marginBottom: 0 }}>
        Status:{" "}
        <strong>{connected ? "Terhubung" : "Belum terhubung"}</strong>
        {connected && " — sesi berlaku ±1 jam, lalu hubungkan ulang."}
      </p>

      {saved && (
        <p className="muted">
          <FontAwesomeIcon icon={faCheck} /> Client ID tersimpan di browser ini.
        </p>
      )}
      {error && (
        <p className="muted">
          <FontAwesomeIcon icon={faTriangleExclamation} /> {error}
        </p>
      )}
    </section>
  );
}
