import { useState } from "react";
import {
  EDITING_TOOLS,
  type EditingToolsSelection,
} from "../lib/editingTools";
import { EXPORT_PRESETS } from "../lib/exportPresets";
import { HYPERFRAME_TEMPLATES } from "../lib/hyperframes";
import { REMOTION_COMPOSITIONS } from "../lib/remotion";
import {
  YTDLP_KINDS,
  YTDLP_INSTALL_STEPS,
  buildYtDlpCommand,
  isYouTubeUrl,
  type YtDlpKind,
} from "../lib/references";

interface Props {
  value: EditingToolsSelection;
  onChange: (next: EditingToolsSelection) => void;
}

export default function EditingTools({ value, onChange }: Props) {
  const [refUrl, setRefUrl] = useState("");
  const [refKind, setRefKind] = useState<YtDlpKind>("video");
  const [copied, setCopied] = useState(false);

  const urlOk = refUrl.trim() === "" || isYouTubeUrl(refUrl);
  const command = refUrl.trim() && urlOk ? buildYtDlpCommand(refUrl, refKind) : "";

  async function copyCommand() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard diblokir (bukan HTTPS / izin) — user copy manual dari <code>.
      setCopied(false);
    }
  }

  return (
    <div className="card">
      <h2>2. Editing tools (5)</h2>
      <ul>
        {EDITING_TOOLS.map((t) => (
          <li key={t.id}>
            <strong>
              {t.no} {t.name}
            </strong>{" "}
            — {t.role} · <span className="muted">{t.statusLabel}</span>
            <br />
            <span className="muted">{t.description}</span>
          </li>
        ))}
      </ul>

      <p>
        <label>
          Remotion — komposisi video:{" "}
          <select
            value={value.remotionCompositionId}
            onChange={(e) => onChange({ ...value, remotionCompositionId: e.target.value })}
          >
            {REMOTION_COMPOSITIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          HyperFrames — grafis:{" "}
          <select
            value={value.hyperframeTemplateId}
            onChange={(e) => onChange({ ...value, hyperframeTemplateId: e.target.value })}
          >
            {HYPERFRAME_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </p>
      <p>
        <label>
          FFmpeg — preset export:{" "}
          <select
            value={value.exportPresetId}
            onChange={(e) => onChange({ ...value, exportPresetId: e.target.value })}
          >
            {EXPORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.description}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Whisper — caption:{" "}
          <select
            value={value.captionMode}
            onChange={(e) =>
              onChange({ ...value, captionMode: e.target.value as "segment" | "karaoke" })
            }
          >
            <option value="segment">Per segmen (SRT/ASS biasa)</option>
            <option value="karaoke">Karaoke word-level (timestamp kata diinterpolasi)</option>
          </select>
        </label>
      </p>

      <h3>05 · yt-dlp — download referensi (lokal)</h3>
      <p className="muted">
        yt-dlp tidak bisa jalan di browser. Paste URL YouTube, copy perintahnya, jalankan di
        terminal laptop, lalu drag-drop file hasilnya ke langkah 1.
      </p>
      <p>
        <input
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          value={refUrl}
          onChange={(e) => setRefUrl(e.target.value)}
          style={{ width: "100%" }}
        />
        {!urlOk && <span> URL bukan YouTube — cek lagi.</span>}
      </p>
      <p>
        <label>
          Jenis download:{" "}
          <select value={refKind} onChange={(e) => setRefKind(e.target.value as YtDlpKind)}>
            {YTDLP_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} — {k.description}
              </option>
            ))}
          </select>
        </label>{" "}
        <button onClick={copyCommand} disabled={!command}>
          {copied ? "Tersalin ✓" : "Copy perintah yt-dlp"}
        </button>
      </p>
      {command && (
        <pre>{command}</pre>
      )}
      <ol className="muted">
        {YTDLP_INSTALL_STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </div>
  );
}
