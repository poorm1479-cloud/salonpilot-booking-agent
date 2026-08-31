import { SectionHead } from "@/components/landing/SectionHead";

const STEPS = [
  {
    idx: "One",
    title: "A client calls",
    body: "Any time, any day — the phone gets picked up on the first ring, even at 9pm on a Sunday.",
  },
  {
    idx: "Two",
    title: "Salonpilot handles it",
    body: "It books the slot, answers questions about services and pricing, or takes a message — in your salon's own greeting.",
  },
  {
    idx: "Three",
    title: "You stay in the loop",
    body: "A text and a calendar update land the moment the call ends. Nothing to check, nothing to chase.",
  },
] as const;

export function LandingHow() {
  return (
    <section className="lp-how" id="how">
      <div className="lp-wrap">
        <SectionHead
          title="What happens when the phone rings"
          description="No hold music, no forms to fill out later. Just a call that gets handled the way you'd handle it yourself."
        />
        <div className="lp-steps">
          {STEPS.map((step) => (
            <div key={step.idx} className="lp-step">
              <span className="lp-idx">{step.idx}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
