import Image from "next/image";

export function AuthBrandHeader() {
  return (
    <div className="auth-brand">
      <div className="auth-brand-mark" aria-hidden>
        <Image
          src="/brand/icon-192.png"
          alt=""
          width={36}
          height={36}
          className="auth-brand-mark-img"
          priority
        />
      </div>
      <div className="auth-brand-name">SalonPilot</div>
    </div>
  );
}
