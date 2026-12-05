import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Upload video lewat web (pribadi), jadi body API boleh besar.
  // Catatan: upload file di route handler Next.js tetap dibatasi
  // memori server — untuk file >500 MB, pertimbangkan upload
  // langsung ke /data via worker/yt-dlp dari URL saja.
  experimental: {
    serverActions: { bodySizeLimit: "2gb" },
  },
};

export default nextConfig;
