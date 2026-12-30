import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LedgerFlow — Household Finance & Timesheet",
  description: "Self-hosted Unraid household finance and private timesheet PWA",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "LedgerFlow",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#059669",
};

const themeInitScript = `
(function() {
  try {
    var t = localStorage.getItem('lf_theme') || 'financial';
    var m = localStorage.getItem('lf_theme_mode') || 'dark';
    var validT = ['financial','midnight-slate','nordic','emerald-terminal','warm-paper'];
    if (validT.indexOf(t) === -1) t = 'financial';
    if (m !== 'light' && m !== 'dark') m = 'dark';
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-mode', m);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'financial');
    document.documentElement.setAttribute('data-mode', 'dark');
  }
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="financial" data-mode="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen bg-bg text-text">{children}</body>
    </html>
  );
}
