import type { Metadata } from "next";
import { Bagel_Fat_One, Karla } from "next/font/google";
import "./globals.css";

const display = Bagel_Fat_One({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const body = Karla({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OnTheHouse · Good places deserve good footage.",
  description:
    "Venues are full of things worth filming, and plenty of creators would love a proper reason to film them. We put the two together and make sure everyone has read the same brief first.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
