import type { Metadata } from "next";

export const metadata: Metadata = {
  metadataBase: new URL("https://pg-8.ru"),
  title: {
    default: "Tabula",
    template: "Tabula | %s",
  },
};

export { RootLayout as default } from "@/_app/layouts";
