import type { Metadata } from "next";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export { AuthConfirmPage as default } from "@/_pages/auth-confirm";
