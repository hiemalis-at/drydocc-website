/**
 * HeroAnimationFactory - the two pinned scroll scenes at the top of the
 * page: the logo hero's pixel wipe and the badge band's stacking.
 *
 * The hero scene only pushes progress into the HeroViewModel - Alpine
 * renders the lit cells and the pitch. The band scene tweens each badge's
 * transform on one scrubbed timeline (so it un-stacks on the way back up)
 * and pushes the progress into the BadgeDockViewModel's counter.
 *
 * Every method guards on library availability and reduced motion first,
 * mirroring StepAnimationFactory: no library means no triggers, never a
 * crash, and the view models' static mode shows the finished state.
 */
// Both scenes pin the same element, the harbor (hero and band together):
// ScrollTrigger cannot nest a pinned hero inside a pinned harbor.
const HERO_PIN = Object.freeze({ trigger: '#hero', pin: '#harbor', start: 'top top', end: '+=120%' });
// The band's stacking pins the whole harbor (hero and band together), so the
// logo above the band holds still too instead of scrolling away mid-stack.
// The harbor's pin-spacer is shared with the hero pin and only reserves that
// pin's length, so this pin reserves none itself: the empty spacer after
// the harbor does, and the pin lasts exactly its height.
const DOCK_PIN = Object.freeze({ trigger: '#dock', pin: '#harbor', pinSpacing: false });
// Narrow viewports (phones): the harbor is much taller than the viewport,
// so pinning it would hold the band off-screen while the badges stack into
// nothing. Instead the badges scrub in while the band itself travels
// through the viewport, finishing before it leaves.
const DOCK_SCRUB = Object.freeze({
  trigger: '#dock',
  pinnedContainer: '#harbor',
  start: 'top 75%',
  end: 'bottom 60%'
});
const STACK_SPACER = '#harbor-spacer';
const STACK_FALLBACK_LENGTH = '+=80%';
const BADGE_FROM = Object.freeze({ x: '-100vw', opacity: 0 });
const BADGE_TO = Object.freeze({ x: 0, opacity: 1, duration: 1, ease: 'steps(8)' });

export class HeroAnimationFactory {
  /**
   * @param {object} gsapEnv - scoped interface to the animation library.
   * @param {object} heroViewModel - HeroViewModel instance.
   * @param {object} badgeDockViewModel - BadgeDockViewModel instance.
   * @param {object} [options]
   * @param {boolean} [options.narrowViewport] - true when the viewport is
   *   phone-narrow: the badge stacking scrubs unpinned (see DOCK_SCRUB).
   */
  constructor(gsapEnv, heroViewModel, badgeDockViewModel, { narrowViewport = false } = {}) {
    if (!gsapEnv) {
      throw new Error('HeroAnimationFactory requires a gsapEnv instance via constructor injection');
    }
    if (!heroViewModel || typeof heroViewModel.applyWipeProgress !== 'function') {
      throw new Error('HeroAnimationFactory requires a hero view model via constructor injection');
    }
    if (!badgeDockViewModel || typeof badgeDockViewModel.applyStackProgress !== 'function') {
      throw new Error('HeroAnimationFactory requires a badge dock view model via constructor injection');
    }
    this._gsapEnv = gsapEnv;
    this._hero = heroViewModel;
    this._dock = badgeDockViewModel;
    this._narrowViewport = narrowViewport === true;
    this._heroCreated = false;
    this._dockCreated = false;
    this._heroTrigger = null;
    this._dockTrigger = null;
  }

  /**
   * Pins the hero for 120% of a viewport while the wipe grows in; once
   * released, the logo and pitch scroll away together.
   * @returns {Array<object>}
   */
  createHeroPin() {
    if (!this._canAnimate() || this._heroCreated) {
      return [];
    }
    const ScrollTrigger = this._gsapEnv.getScrollTrigger();
    const trigger = new ScrollTrigger({
      ...HERO_PIN,
      scrub: true,
      onUpdate: (self) => this._hero.applyWipeProgress(self.progress)
    });
    this._heroCreated = true;
    this._heroTrigger = trigger;
    return [trigger];
  }

  /**
   * Pins the harbor (hero and band) while the badges arrive one after
   * another from the left and stack against the right edge - or, on narrow
   * viewports, scrubs the same stacking in while the band itself scrolls
   * through the viewport.
   * @param {object} [options]
   * @param {boolean} [options.narrowViewport] - overrides the constructor's
   *   decision when the viewport crossed the phone breakpoint mid-session.
   * @returns {Array<object>}
   */
  createBadgeStack({ narrowViewport = this._narrowViewport } = {}) {
    if (!this._canAnimate() || this._dockCreated) {
      return [];
    }
    const ScrollTrigger = this._gsapEnv.getScrollTrigger();
    const timeline = this._gsapEnv.getTimelineFactory()();
    // Fresh vars per tween: GSAP writes its internals into them.
    this._dock.stackSteps.forEach((step) => {
      timeline.fromTo(step.selector, { ...BADGE_FROM }, { ...BADGE_TO }, step.position);
    });
    // Wide: the start and end are read at refresh, once the hero pin and
    // the spacer below the harbor are measured. Narrow: the band's own
    // travel through the viewport is the scrub range.
    const scene = narrowViewport
      ? { ...DOCK_SCRUB }
      : { ...DOCK_PIN, start: () => this._stackStart(), end: () => this._stackEnd() };
    const trigger = new ScrollTrigger({
      ...scene,
      animation: timeline,
      scrub: 0.4,
      onUpdate: (self) => this._dock.applyStackProgress(self.progress)
    });
    this._dockCreated = true;
    this._dockTrigger = trigger;
    return [trigger];
  }

  /**
   * Tears the badge scene down so it can be rebuilt for another viewport
   * class (the phone breakpoint crossing mid-session): the trigger is
   * killed with its changes reverted and the docked counter starts over.
   */
  disposeBadgeStack() {
    if (this._dockTrigger) {
      this._dockTrigger.kill(true);
      this._dockTrigger = null;
    }
    this._dockCreated = false;
    this._dock.applyStackProgress(0);
  }

  /**
   * When the band is centered. The hero pin holds the same harbor, and its
   * spacing sits below the whole harbor — so the band reaches the centre
   * later than its measured position, by the hero pin's length. Read at
   * refresh, after the hero pin is measured.
   */
  _stackStart() {
    const hero = this._heroTrigger;
    const heroLength = hero && Number.isFinite(hero.end - hero.start) ? hero.end - hero.start : 0;
    return heroLength > 0 ? `center center-=${heroLength}` : 'center center';
  }

  /** As long as the spacer below the harbor is tall; read at refresh. */
  _stackEnd() {
    const [spacer] = this._gsapEnv.getElements(STACK_SPACER);
    const height = spacer ? this._gsapEnv.measure(spacer).height : 0;
    return height > 0 ? `+=${height}` : STACK_FALLBACK_LENGTH;
  }

  _canAnimate() {
    return this._gsapEnv.isAvailable() && !this._gsapEnv.prefersReducedMotion();
  }
}
