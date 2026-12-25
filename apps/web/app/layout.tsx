import type { Metadata } from "next";

export const metadata: Metadata = {
  metadataBase: new URL("https://pg-8.ru"),
};

export { RootLayout as default } from "@/_app/layouts";
