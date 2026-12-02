/**
 * Pure scroll and viewport helpers for keeping mobile iOS Safari scrolling
 * free of unnecessary layout recalculations and off-screen animation work.
 */

export interface HeroAutoplayState {
  isHeroInView: boolean;
  isHovered: boolean;
  isFocusedWithin: boolean;
  prefersReducedMotion: boolean;
  isPageVisible: boolean;
}

/**
 * Determines whether a `window.resize` event represents a real horizontal or
 * orientation layout change that warrants recalculating scroll triggers.
 *
 * On iOS Safari, scrolling collapses and expands browser chrome, emitting
 * `resize` events where only `innerHeight` changes while `innerWidth` stays
 * constant. Ignoring width-unchanged resizes prevents ScrollTrigger and Lenis
 * refreshes mid-scroll.
 */
export function shouldHandleViewportResize(
  prevWidth: number,
  prevHeight: number,
  nextWidth: number,
  nextHeight: number
): boolean {
  if (!Number.isFinite(nextWidth) || nextWidth <= 0) return false;
  if (!Number.isFinite(prevWidth) || prevWidth <= 0) return true;
  if (Math.round(prevWidth) !== Math.round(nextWidth)) return true;

  void prevHeight;
  void nextHeight;
  return false;
}

/**
 * Determines whether the Hero coverflow autoplay timer should run.
 * Pauses automatically when the Hero scrolls out of view, the page is hidden,
 * reduced motion is enabled, or the user is interacting with the carousel.
 */
export function shouldRunHeroAutoplay(state: HeroAutoplayState): boolean {
  return (
    state.isHeroInView &&
    !state.isHovered &&
    !state.isFocusedWithin &&
    !state.prefersReducedMotion &&
    state.isPageVisible
  );
}
