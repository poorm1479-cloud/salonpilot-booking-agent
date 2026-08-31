type SectionHeadProps = {
  title: string;
  description: string;
};

export function SectionHead({ title, description }: SectionHeadProps) {
  return (
    <div className="lp-section-head">
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}
