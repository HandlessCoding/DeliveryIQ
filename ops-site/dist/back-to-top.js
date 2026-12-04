(() => {
  "use strict";

  const button = document.getElementById("back-to-top");
  const top = document.getElementById("page-top");
  if (!button || !top) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  function updateVisibility() {
    button.hidden = window.scrollY < Math.max(400, window.innerHeight);
  }

  button.addEventListener("click", () => {
    top.focus({preventScroll: true});
    window.scrollTo({top: 0, behavior: reducedMotion.matches ? "instant" : "smooth"});
    updateVisibility();
  });
  window.addEventListener("scroll", updateVisibility, {passive: true});
  window.addEventListener("resize", updateVisibility);
  window.addEventListener("pageshow", updateVisibility);
  updateVisibility();
})();
