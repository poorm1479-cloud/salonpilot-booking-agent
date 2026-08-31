import { LandingButton } from "@/components/landing/LandingButton";

export function LandingCta() {
  return (
    <section className="lp-cta" id="cta">
      <div className="lp-wrap">
        <h2>Ready to stop missing calls?</h2>
        <p>See Salonpilot answer a real call from your own service menu.</p>
        <LandingButton href="/auth/signup">Book a demo</LandingButton>
        <div className="lp-fine">No setup fees. Cancel anytime.</div>
      </div>
    </section>
  );
}
