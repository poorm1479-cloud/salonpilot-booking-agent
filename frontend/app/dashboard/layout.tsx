import { DM_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/shell/DashboardShell";

const dashBody = DM_Sans({
  subsets: ["latin"],
  variable: "--font-auth-body",
});

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className={dashBody.variable}>
      <DashboardShell>{children}</DashboardShell>
    </div>
  );
}
