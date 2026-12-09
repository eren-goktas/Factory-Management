import type { Metadata } from "next";
import "./globals.css";
import Providers from "@/components/providers";

export const metadata: Metadata = { title: "Factory Management", description: "Production scheduling and approval system" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased" style={{ fontFamily: "'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
