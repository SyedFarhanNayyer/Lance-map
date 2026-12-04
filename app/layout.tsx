import type { Metadata, Viewport } from "next";
import { IM_Fell_English } from "next/font/google";
import "./globals.css";

const fell = IM_Fell_English({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-fell",
});

export const metadata: Metadata = {
  title: "Story map",
  description: "Travel an illustrated world map and uncover each episode from the fog.",
};

export const viewport: Viewport = {
  themeColor: "#d3d2bc",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={fell.variable}>
      <body>{children}</body>
    </html>
  );
}
