"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

/** How far down (in pixels) before the button appears: about a screen, so short pages never show it. */
const SHOW_AFTER = 600;

/**
 * A round "Back to top" button that appears once the page has been scrolled a screen or so. It scrolls smoothly (instantly when the
 * person has asked for reduced motion) and then puts keyboard focus on the page's <main>, so keyboard and screen-reader users
 * continue from the top instead of being left at the bottom. `aboveMobileNav` lifts it clear of the signed-in app's bottom bar on phones.
 */
export function BackToTop({ aboveMobileNav = false }: { aboveMobileNav?: boolean }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setShow(window.scrollY > SHOW_AFTER));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      window.removeEventListener("scroll", update);
      cancelAnimationFrame(frame);
    };
  }, []);

  if (!show) return null;
  return (
    <button
      type="button"
      aria-label="Back to top"
      title="Back to top"
      onClick={() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        document.querySelector<HTMLElement>("main")?.focus({ preventScroll: true });
      }}
      className={`fixed right-4 z-30 grid size-11 place-items-center rounded-full border border-border bg-surface text-ink shadow-md transition-colors hover:bg-lavender-soft md:right-6 md:bottom-6 ${
        aboveMobileNav ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]" : "bottom-4"
      }`}
    >
      <ArrowUp className="size-5" aria-hidden />
    </button>
  );
}
