import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "web-clipping — pribadi" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
