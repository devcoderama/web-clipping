// Strip heatmap energi — satu baris bar per bucket + penanda momen.
// Klik bar = seek preview video ke detik itu. Klik blok momen = pilih
// momen itu (App yang memutuskan aksinya, mis. scroll ke kartu klip).
// Tanpa CSS file baru: semua class di bawah didefinisikan di styles.css
// (lihat laporan wire-in: .heatmap-strip, .heatmap-moments,
// .heatmap-moment, .heatmap-bars, .heatmap-bar).
import type { EnergyBucket } from "../lib/heatmap";
import type { Moment } from "../lib/types";

/** Batas bar yang dirender — lebih dari ini, bucket digabung (nilai maks). */
const MAX_BARS = 200;

interface Props {
  buckets: EnergyBucket[];
  moments: Moment[];
  duration: number;
  onSeek?: (t: number) => void;
  onSelectMoment?: (index: number) => void;
}

/** Gabungkan bucket bila terlalu banyak — tiap kelompok pakai nilai maks. */
function mergeBuckets(buckets: EnergyBucket[]): EnergyBucket[] {
  if (buckets.length <= MAX_BARS) return buckets;
  const groupSize = Math.ceil(buckets.length / MAX_BARS);
  const merged: EnergyBucket[] = [];
  for (let i = 0; i < buckets.length; i += groupSize) {
    const group = buckets.slice(i, i + groupSize);
    merged.push({
      start: group[0].start,
      end: group[group.length - 1].end,
      energy: Math.max(...group.map((b) => b.energy)),
      normalized: Math.max(...group.map((b) => b.normalized)),
    });
  }
  return merged;
}

export default function HeatmapStrip({ buckets, moments, duration, onSeek, onSelectMoment }: Props) {
  if (buckets.length === 0 || duration <= 0) return null;
  const bars = mergeBuckets(buckets);

  return (
    <div className="heatmap-strip">
      {/* Lajur momen: blok di atas strip, posisi proporsional durasi. */}
      <div className="heatmap-moments" aria-label="Momen terpilih">
        {moments.map((m, i) => (
          <button
            key={i}
            type="button"
            className="heatmap-moment"
            style={{
              left: `${(m.start / duration) * 100}%`,
              width: `${Math.max(0, ((m.end - m.start) / duration) * 100)}%`,
            }}
            title={`Klip ${i + 1}: ${m.start.toFixed(1)}–${m.end.toFixed(1)} dtk — ${m.hook || "momen"}`}
            aria-label={`Pilih klip ${i + 1}, ${m.start.toFixed(1)} sampai ${m.end.toFixed(1)} detik`}
            onClick={() => onSelectMoment?.(i)}
          >
            {i + 1}
          </button>
        ))}
      </div>

      {/* Strip bar energi: tinggi/warna mengikuti normalized tiap bucket. */}
      <div className="heatmap-bars" role="group" aria-label="Heatmap energi audio">
        {bars.map((b, i) => (
          <div
            key={`${b.start}-${i}`}
            className="heatmap-bar"
            role="button"
            tabIndex={0}
            title={`${b.start.toFixed(1)} dtk — energi ${b.normalized.toFixed(2)}`}
            aria-label={`${b.start.toFixed(1)} detik, energi ${b.normalized.toFixed(2)}`}
            style={{
              // Oranye, makin pekat makin ramai. Alpha minimal 0.15
              // supaya bar yang hening tetap kelihatan.
              backgroundColor: `rgba(249, 115, 22, ${0.15 + 0.85 * b.normalized})`,
              height: `${Math.round(15 + 85 * b.normalized)}%`,
            }}
            onClick={() => onSeek?.(b.start)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSeek?.(b.start);
              }
            }}
          />
        ))}
      </div>
      <p className="heatmap-legend">Energi audio per detik — klik bar untuk lompat ke detik itu.</p>
    </div>
  );
}
