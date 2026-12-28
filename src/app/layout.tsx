import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AppearanceProvider } from "@/components/appearance-provider";
import { getThemeInitScript } from "@/lib/appearance";
import "./globals.css";

export const metadata: Metadata = {
  title: "LIFE OS",
  description:
    "A calm, attention-friendly personal operating system for planning, focus, and review.",
  applicationName: "LIFE OS",
};

export const viewport: Viewport = {
  themeColor: "#070b14",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" data-theme="obsidian-glass" data-sound="glass" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: getThemeInitScript() }} />
      </head>
      <body>
        <AppearanceProvider>{children}</AppearanceProvider>
      </body>
    </html>
  );
}
