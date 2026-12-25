import type { Metadata } from "next";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export { ProtectedLayout as default } from "@/_app/layouts";
