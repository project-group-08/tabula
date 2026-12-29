import type { Metadata } from "next";

const siteUrl =
  process.env.APP_ENV === "production"
    ? "https://pg-8.ru"
    : "https://dev.pg-8.ru";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    absolute: "Tabula | пространство для совместных идей",
  },
  description:
    "Интерактивные доски для совместной работы: идеи, заметки и обсуждения в одном пространстве.",
  openGraph: {
    title: "Tabula | пространство для совместных идей",
    description:
      "Интерактивные доски для совместной работы: идеи, заметки и обсуждения в одном пространстве.",
    type: "website",
    url: siteUrl,
  },
};
