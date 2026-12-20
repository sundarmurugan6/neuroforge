import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import PwaRegister from "@/components/PwaRegister";

export const metadata: Metadata = {
  title: "NeuroForge — Personal Cognitive Lab",
  description: "Measure your cognitive performance carefully. Train deliberately. Keep your data private.",
  applicationName: "NeuroForge",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "NeuroForge" }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b1020"
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
