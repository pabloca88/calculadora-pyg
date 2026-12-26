/**
 * On an iPhone Duo, iOS gives an app opened from the Home Screen a page that is
 * narrower than the window: it keeps an 84px strip on one side for the clock and
 * the camera, and reports every safe-area inset as 0 (iOS 27.2 simulator). CSS
 * can't see that strip, so the page centered itself in what was left and looked
 * shifted. This measures it into --strip-left / --strip-right; globals.css then
 * leaves the same margin on the other side, when the card doesn't need the room.
 * Open and upright, the strip is on top instead (--strip-top): iOS blurs the
 * first pixels of the page below it.
 *
 * Runs inline before the first paint (see layout.tsx), so it must not use
 * anything from outside the function.
 */
function measureSideStrip() {
  // Only iOS has `standalone`: true for an app opened from the Home Screen.
  if ((navigator as Navigator & { standalone?: boolean }).standalone !== true) return;
  const root = document.documentElement;
  // Where the page was before a fold or a turn: iOS moves it down up to 82px on
  // its own, at the same moment as the sizes, even from the very top.
  let wasAtTop = true;
  let isTurning = false;
  let settledWidth = window.innerWidth;
  let timers: number[] = [];
  const measure = () => {
    const missing = window.outerWidth - root.clientWidth;
    const strip = missing > 0 && missing <= 120 ? missing : 0;
    // The strip is on the right, except on the closed Duo turned with its camera
    // to the left. `screen` is always the closed one, even with the phone open.
    const isClosed = window.outerWidth === Math.max(screen.width, screen.height);
    const isLeft = isClosed && screen.orientation?.angle === 90;
    root.style.setProperty('--strip-left', `${isLeft ? strip : 0}px`);
    root.style.setProperty('--strip-right', `${isLeft ? 0 : strip}px`);
    // Not clientHeight: turned back to landscape, that one keeps the portrait strip.
    const missingTop = window.outerHeight - window.innerHeight;
    root.style.setProperty('--strip-top', `${missingTop > 0 && missingTop <= 120 ? missingTop : 0}px`);
    // Folding can leave the page scrolled sideways, flush against the left edge,
    // with nothing to scroll back to. Turning can leave it up to 82px away from
    // where it was, in either direction. (Zoomed in, the scroll is the user's.)
    const top = window.scrollY < 20 || (isTurning && wasAtTop) ? 0 : window.scrollY;
    if ((window.scrollX !== 0 || window.scrollY !== top) && window.visualViewport?.scale === 1) window.scrollTo(0, top);
  };
  // Folding and turning change the sizes, the angle and the scroll at different moments.
  const settle = () => {
    isTurning = false;
    settledWidth = window.innerWidth;
  };
  const measureUntilSettled = () => {
    if (window.innerWidth !== settledWidth) isTurning = true;
    timers.forEach((timer) => clearTimeout(timer));
    measure();
    timers = [window.setTimeout(measure, 600), window.setTimeout(() => { measure(); settle(); }, 1200)];
  };
  measureUntilSettled();
  window.addEventListener('scroll', () => {
    if (!isTurning && window.innerWidth === settledWidth) wasAtTop = window.scrollY < 20;
  }, { passive: true });
  window.addEventListener('touchmove', settle, { passive: true }); // the user is scrolling now
  window.addEventListener('resize', measureUntilSettled);
  window.addEventListener('orientationchange', measureUntilSettled);
}

export const sideStripScript = `(${measureSideStrip.toString()})()`;
