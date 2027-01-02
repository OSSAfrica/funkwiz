import { useEffect, useRef } from "react";

/**
 * Plays each `data-reveal` group once, when it scrolls into view, and lets the
 * shapes in the `data-pointer` section follow a mouse. Only artwork moves:
 * without JavaScript, or with reduced motion, the page is complete and still.
 */
export function useLandingMotion() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = root.current;
    if (!page || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-seen", "");
            seen.unobserve(entry.target);
          }
      },
      { threshold: 0.35 },
    );
    for (const group of page.querySelectorAll("[data-reveal]")) {
      // Already on screen: hiding it now, only to bring it back, would flash.
      if (group.getBoundingClientRect().top < innerHeight) continue;
      group.setAttribute("data-waiting", "");
      seen.observe(group);
    }
    const hero = page.querySelector<HTMLElement>("[data-pointer]");
    let frame = 0;
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !hero) return;
      const { clientX, clientY } = event;
      // Measured with the event, so a scroll in between can't skew it.
      const box = hero.getBoundingClientRect();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        hero.style.setProperty(
          "--px",
          ((clientX - box.left) / box.width - 0.5).toFixed(3),
        );
        hero.style.setProperty(
          "--py",
          ((clientY - box.top) / box.height - 0.5).toFixed(3),
        );
      });
    };
    hero?.addEventListener("pointermove", follow);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
      hero?.removeEventListener("pointermove", follow);
    };
  }, []);
  return root;
}
