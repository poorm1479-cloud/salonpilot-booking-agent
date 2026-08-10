"use client";

import { Eye, EyeOff } from "lucide-react";

type AuthPasswordFieldProps = {
  value: string;
  showPassword: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onToggleVisibility: () => void;
};

export function AuthPasswordField({
  value,
  showPassword,
  placeholder,
  onChange,
  onToggleVisibility,
}: AuthPasswordFieldProps) {
  return (
    <div className="auth-field">
      <label htmlFor="auth-password">Password</label>
      <div className="auth-password-wrap">
        <input
          id="auth-password"
          className="auth-input"
          type={showPassword ? "text" : "password"}
          placeholder={placeholder}
          autoComplete={placeholder.startsWith("Create") ? "new-password" : "current-password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="auth-icon-btn"
          onClick={onToggleVisibility}
          aria-label={showPassword ? "Hide password" : "Show password"}
        >
          {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </div>
  );
}
