import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
import { NAME } from "@/lib/text";

export const metadata: Metadata = {
  title: `${NAME}: give before the earthquake, so help is not late`,
  description: "A donation pool on Stellar that pays registered households by region once two sources confirm an earthquake.",
};
export const viewport: Viewport = { themeColor: "#170f21" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
