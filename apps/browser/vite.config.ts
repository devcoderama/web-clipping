import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static SPA — tidak ada server, tidak ada API route.
// Build output (dist/) di-deploy apa adanya ke Vercel.
// Header COOP/COEP ada di vercel.json (wajib buat SharedArrayBuffer / ffmpeg.wasm multithread).
export default defineConfig({
  plugins: [react()],
  build: {
    target: "es2022",
    // WASM + model tidak dibundle ke JS utama — di-load on-demand dari CDN/cache.
    chunkSizeWarningLimit: 2000,
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util", "@huggingface/transformers"],
  },
});
