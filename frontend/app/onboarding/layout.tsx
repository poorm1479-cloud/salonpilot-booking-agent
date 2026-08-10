import { DM_Sans } from "next/font/google";
import type { ReactNode } from "react";

const authBody = DM_Sans({
  subsets: ["latin"],
  variable: "--font-auth-body",
});

const authHeading = DM_Sans({
  subsets: ["latin"],
  variable: "--font-auth-heading",
  weight: ["500", "600", "700"],
});

export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${authBody.variable} ${authHeading.variable}`}>
      {children}
    </div>
  );
}
