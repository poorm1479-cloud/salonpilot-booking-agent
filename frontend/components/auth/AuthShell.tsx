import type { ReactNode } from "react";

import "./auth.css";

type AuthShellProps = {
  children: ReactNode;
  /** Fill viewport height; useful for sticky footers inside onboarding forms. */
  fill?: boolean;
};

export function AuthShell({ children, fill = false }: AuthShellProps) {
  return (
    <div className={fill ? "auth-page auth-page-fill" : "auth-page"}>
      <div className={fill ? "auth-shell auth-shell-fill" : "auth-shell"}>
        <div
          className={
            fill ? "auth-shell-inner auth-shell-inner-fill" : "auth-shell-inner"
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
}
