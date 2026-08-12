import { BrandLogoIcon } from "@/components/brand/BrandLogoIcon";

import "./brand-mood-aside.css";

type BrandMoodAsideProps = {
  className?: string;
  eyebrow?: string;
  title: string;
  body: string;
};

export function BrandMoodAside({
  className,
  eyebrow = "SalonPilot",
  title,
  body,
}: BrandMoodAsideProps) {
  const classes = className ? `bma-aside ${className}` : "bma-aside";

  return (
    <aside className={classes} aria-hidden="true">
      <div className="bma-mesh" />
      <div className="bma-noise" />
      <div className="bma-copy">
        <div className="bma-mark">
          <BrandLogoIcon />
        </div>
        <span className="bma-eyebrow">{eyebrow}</span>
        <p className="bma-title">{title}</p>
        <p className="bma-body">{body}</p>
      </div>
    </aside>
  );
}
