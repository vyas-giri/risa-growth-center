import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "CampusFest Growth Center",
  description: "Attendee-growth analytics, campaign management and an AI growth analyst for CampusFest.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
