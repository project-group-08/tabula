import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  if (process.env.APP_ENV !== "production") {
    return [];
  }

  return [
    {
      url: "https://pg-8.ru",
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
