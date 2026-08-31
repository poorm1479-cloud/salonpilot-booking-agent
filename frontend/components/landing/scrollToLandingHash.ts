/**
 * Scroll to a landing-page hash target, offset by the sticky nav height.
 */
export function scrollToLandingHash(hash: string) {
  const id = hash.replace(/^#/, "");
  if (!id) {
    return;
  }

  if (id === "top") {
    window.scrollTo({ top: 0, behavior: "smooth" });
    history.pushState(null, "", "#top");
    return;
  }

  const target = document.getElementById(id);
  if (!target) {
    return;
  }

  const nav = document.querySelector<HTMLElement>(".lp-nav");
  const navHeight = nav?.offsetHeight ?? 0;
  const top =
    target.getBoundingClientRect().top + window.scrollY - navHeight;

  window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  history.pushState(null, "", `#${id}`);
}
