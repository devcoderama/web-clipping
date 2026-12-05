import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faClapperboard,
  faClosedCaptioning,
  faMicrophoneLines,
  faScissors,
  faShapes,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import { faYoutube as faYoutubeBrand } from "@fortawesome/free-brands-svg-icons";
import {
  EDITING_TOOLS,
  type EditingToolsSelection,
  type ToolStatus,
} from "../lib/editingTools";
import { EXPORT_PRESETS } from "../lib/exportPresets";
import { HYPERFRAME_TEMPLATES } from "../lib/hyperframes";
import { REMOTION_COMPOSITIONS } from "../lib/remotion";
import YouTubeImport from "./YouTubeImport";

const TOOL_ICONS: Record<string, typeof faScissors> = {
  remotion: faClapperboard,
  hyperframes: faShapes,
  ffmpeg: faScissors,
  whisper: faMicrophoneLines,
  "yt-dlp": faYoutubeBrand,
};

const STATUS_CLASS: Record<ToolStatus, string> = {
  browser: "browser",
  "browser-partial": "partial",
  "local-only": "local",
};

const STATUS_TEXT: Record<ToolStatus, string> = {
  browser: "Jalan di browser",
  "browser-partial": "Sebagian di browser",
  "local-only": "Lokal saja",
};

interface Props {
  value: EditingToolsSelection;
  onChange: (next: EditingToolsSelection) => void;
}

export default function EditingTools({ value, onChange }: Props) {
  return (
    <section className="card">
      <h2>
        <FontAwesomeIcon icon={faWandMagicSparkles} /> 2. Editing tools (5)
      </h2>
      <p className="sub">Lima alat editing dari clip-agent-skills — pilih komposisi, grafis, dan preset export.</p>

      <div className="tools-grid">
        {EDITING_TOOLS.map((t) => (
          <article key={t.id} className="tool-card">
            <span className="tool-icon">
              <FontAwesomeIcon icon={TOOL_ICONS[t.id] ?? faWandMagicSparkles} />
            </span>
            <div className="tool-body">
              <div className="tool-head">
                <strong>
                  {t.no} {t.name}
                </strong>
                <span className="role">· {t.role}</span>
                <span className={`status-pill ${STATUS_CLASS[t.status]}`}>{STATUS_TEXT[t.status]}</span>
              </div>
              <p>{t.description}</p>
            </div>
          </article>
        ))}
      </div>

      <div className="settings-grid">
        <div className="field">
          <label htmlFor="remotion-comp">
            <FontAwesomeIcon icon={faClapperboard} /> Remotion — komposisi video
          </label>
          <select
            id="remotion-comp"
            value={value.remotionCompositionId}
            onChange={(e) => onChange({ ...value, remotionCompositionId: e.target.value })}
          >
            {REMOTION_COMPOSITIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.description}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="hyperframe-tpl">
            <FontAwesomeIcon icon={faShapes} /> HyperFrames — grafis
          </label>
          <select
            id="hyperframe-tpl"
            value={value.hyperframeTemplateId}
            onChange={(e) => onChange({ ...value, hyperframeTemplateId: e.target.value })}
          >
            {HYPERFRAME_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} — {t.description}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="export-preset">
            <FontAwesomeIcon icon={faScissors} /> FFmpeg — preset export
          </label>
          <select
            id="export-preset"
            value={value.exportPresetId}
            onChange={(e) => onChange({ ...value, exportPresetId: e.target.value })}
          >
            {EXPORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.description}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="caption-mode">
            <FontAwesomeIcon icon={faClosedCaptioning} /> Whisper — caption
          </label>
          <select
            id="caption-mode"
            value={value.captionMode}
            onChange={(e) =>
              onChange({ ...value, captionMode: e.target.value as "segment" | "karaoke" })
            }
          >
            <option value="segment">Per segmen (SRT/ASS biasa)</option>
            <option value="karaoke">Karaoke word-level (timestamp kata diinterpolasi)</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="loudnorm-toggle">
            <input
              id="loudnorm-toggle"
              type="checkbox"
              checked={value.loudnorm}
              onChange={(e) => onChange({ ...value, loudnorm: e.target.checked })}
            />{" "}
            Loudnorm -14 LUFS
          </label>
          <span className="muted">Normalisasi audio tiap klip ke -14 LUFS (two-pass, video tidak di-encode ulang).</span>
        </div>
      </div>

      <hr className="divider" />

      <YouTubeImport />
    </section>
  );
}
