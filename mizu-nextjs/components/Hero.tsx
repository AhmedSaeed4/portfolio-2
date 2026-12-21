"use client";

import Link from "@/components/PageLink";
import { type CSSProperties, Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMenus } from "@/components/MenuLayer";
import styles from "./Hero.module.css";

const expertise = [
  ["Web development", "Websites & web applications"],
  ["AI development", "SaaS & intelligent agents"],
  ["App development", "Desktop & mobile applications"],
  ["Automation", "Workflows & integrations"],
  ["Design", "Interfaces & experiences"],
];

const tagline = ["Design that", "holds. Code", "that runs."];

function AxisMark() {
  return (
    <svg aria-hidden="true" className={styles.axisMark} viewBox="-12 -12 24 24" fill="currentColor">
      <g className={styles.rotor}>
        {[0, 90, 180, 270].map((angle) => (
          <g key={angle} transform={`rotate(${angle})`}>
            <path
              className={styles.arm}
              d="M-4.55-4.55 Q-4-5.1-4-6.2 V-9.6 Q-4-11.6-2-11.6 H2 Q4-11.6 4-9.6 V-6.2 Q4-5.1 4.55-4.55 L1.78-1.78 A2.52 2.52 0 0 0-1.78-1.78 Z"
            />
          </g>
        ))}
        <circle className={styles.pivot} r="2.3" />
      </g>
    </svg>
  );
}

function HeroStatement() {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const title = heading.current;
    if (!title) return;
    let active = true;
    document.fonts.ready.then(() => {
      if (!active) return;
      // Group by the browser's balanced lines without changing the wrapping.
      const words = Array.from(title.querySelectorAll<HTMLSpanElement>("span > span"));
      const tops = words.map(word => word.offsetTop);
      const rows = [...new Set(tops)];
      words.forEach((word, i) => {
        word.style.setProperty("--line", String(rows.indexOf(tops[i])));
      });
      title.dataset.ready = "true";
    });
    return () => { active = false; };
  }, []);

  return (
    <h1 ref={heading} className={styles.statement}>
      {["I build", "websites, apps and agents", "that carry real weight in your business."].map((phrase, i) => (
        <span key={phrase} className={i === 1 ? styles.accent : undefined}>
          {i > 0 && " "}
          {phrase.split(" ").map((word, j) => (
            <Fragment key={word}>{j > 0 && " "}<span>{word}</span></Fragment>
          ))}
        </span>
      ))}
    </h1>
  );
}

const aboutLinks = ["About"];

/* The two destination tiles top-right.

   These carry the masthead's only saturated colour, so they're built as
   stacked layers rather than flat swatches: a base fill, an "ink" layer
   underneath that is revealed by a corner-origin wipe on hover, the label,
   and the arrow. A plain background-colour swap read as a flicker next to
   the soft corners; the wipe gives the tile somewhere to travel.

   `primary` is the solid blue call to action, `secondary` the quiet grey
   sibling. `corner` sets the wipe origin so the two feel related but not
   identical, and `external` switches the arrow glyph — these point at very
   different kinds of destination and the arrow should admit it. */
type Tile = {
  label: string;
  href: string;
  tone: "primary" | "secondary";
  corner: "bottom-left" | "top-right";
  external?: boolean;
};

const tiles: Tile[] = [
  {
    label: "Contact",
    href: "/#pricing",
    tone: "primary",
    corner: "bottom-left",
  },
  {
    label: "All work",
    href: "/work",
    tone: "secondary",
    corner: "top-right",
    external: true,
  },
];

/* Shared tile box. Kept as one string so the two tones can't drift apart
   in padding or corner radius. focus-visible is spelled out rather than left
   to the UA default because globals.css hides the system cursor on desktop
   (the custom Cursor takes over) — without an explicit ring a keyboard user
   would have no focus indicator whatsoever. */
const tileBox =
  "tile group relative isolate flex shrink-0 w-[clamp(112px,8.8vw,160px)] " +
  "items-end overflow-hidden no-underline rounded-[2px] " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

/* The ink that floods a tile on hover is NOT an element here — it's a
   full-bleed layer in globals.css (.tile-wipe) masked with a radial
   gradient, so the edge is feathered out of the corner instead of arriving
   as a hard-edged rectangle. Only the corner differs between the two tiles,
   and that's carried by the data attribute below. */

/* a "+" link in the mid nav columns — the plus is a static glyph, not an
   icon, so it inherits the label's colour and size */
const plusLink =
  "group inline-flex items-center gap-1.5 text-[clamp(13px,1.05vw,15px)] " +
  "font-normal leading-none tracking-[-0.01em] text-brand-ink no-underline " +
  "transition-opacity duration-300 ease-[cubic-bezier(0.22,0.61,0.36,1)] " +
  "hover:opacity-55";

/* the two mid columns' headings ("About us", "Our expertise") */
const colHeading =
  "text-[clamp(12px,0.95vw,14px)] font-normal leading-none tracking-[-0.005em] text-ink";

export default function Hero({ compact = false }: { compact?: boolean }) {
  /* menu state lives in MenuLayer (root layout) so the panels survive the
     route changes their own links trigger; this component only hosts the
     triggers (mobile MENU button, desktop WORK link) */
  const menus = useMenus();
  const [scrolled, setScrolled] = useState(false);

  // One CSS state controls every moving part, including the dropdown.
  // Publish it before paint so labels and clipping cannot start a frame apart.
  useLayoutEffect(() => {
    document.documentElement.dataset.mastheadScrolled = String(scrolled);
  }, [scrolled]);

  useEffect(() => {
    let lastY = Math.max(0, window.scrollY);
    let travel = 0;
    let collapsed = lastY > 48;
    setScrolled(collapsed);
    let pending: number | undefined;

    const cancelPending = () => {
      window.clearTimeout(pending);
      pending = undefined;
    };
    const commitDirection = (next: boolean) => {
      cancelPending();
      travel = 0;
      if (next === collapsed) return;
      collapsed = next;
      setScrolled(next);
    };

    const onScroll = () => {
      // The mobile menu temporarily fixes the body at the saved scroll offset.
      if (document.body.style.position === "fixed") {
        cancelPending();
        travel = 0;
        return;
      }
      const nextY = Math.max(0, window.scrollY);
      const delta = nextY - lastY;
      lastY = nextY;
      if (nextY <= 12) {
        commitDirection(false);
        return;
      }
      if (!delta) return;
      const down = delta > 0;
      if (down === collapsed) {
        cancelPending();
        travel = 0;
        return;
      }
      travel += Math.abs(delta);
      if (down && nextY <= 48) return;
      // A small reverse pulse can disappear within a few frames. Give it
      // time to settle, but never delay a full scroll or restart the timer.
      if (travel >= 14) {
        commitDirection(down);
      } else if (travel >= 6 && pending === undefined) {
        pending = window.setTimeout(() => commitDirection(down), 65);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      cancelPending();
      window.removeEventListener("scroll", onScroll);
      delete document.documentElement.dataset.mastheadScrolled;
    };
  }, []);

  return (
    <section className="relative px-[clamp(18px,2.4vw,40px)] pb-[clamp(22px,2.2vw,38px)]">
      {/* Reserve the expanded height so scrolling never shifts the hero. */}
      <div className="masthead-space" aria-hidden="true" />
      <header className={`masthead ${compact ? "" : styles.mastheadIntro}`} data-menu-open={menus.navOpen}>
      {/* ── masthead strip ───────────────────────────────────────── */}
      <nav aria-label="Primary" className="masthead-row flex items-center justify-between gap-x-[clamp(16px,2vw,32px)]">
        {/* mark + wordmark */}
        <Link
          href="/"
          aria-label="MIZU — home"
          onClick={(e) => {
            /* while the mobile menu is up the logo sits above the sheet;
               tapping it should close the menu, not jump the page */
            if (menus.navOpen) {
              e.preventDefault();
              menus.closeNav();
            }
          }}
          className="masthead-logo no-underline inline-flex min-h-[44px] items-center gap-[0.42em] text-[clamp(17px,1.5vw,23px)] text-brand-ink select-none max-[1024px]:relative max-[1024px]:z-[530]"
        >
          <span className={`${styles.slotClip} ${styles.brandClip}`}>
            <span
              className={`${styles.slotSlide} inline-flex items-center gap-[0.28em] leading-none`}
              style={{ "--intro-delay": "80ms" } as CSSProperties}
            >
              <AxisMark />
              <span className="font-normal tracking-[-0.025em]">Mizu</span>
            </span>
          </span>
        </Link>

        {/* mid band: three stacked columns. Hidden on tablet and below —
            the hairline rule that separates them needs the width. */}
        <div className="hidden min-[1025px]:flex flex-1 items-center justify-between gap-x-[clamp(24px,3.4vw,64px)] pl-[clamp(24px,4vw,88px)]">
          {/* stacked three-line tagline */}
          <p className="text-[clamp(12px,0.95vw,15px)] font-normal leading-[1.18] tracking-[-0.005em] text-ink max-w-[10ch]">
            {tagline.map((line, index) => (
              <span key={line} className={styles.slotClipBlock}>
                <span
                  className={`${styles.slotSlide} block`}
                  style={{ "--intro-delay": `${130 + index * 60}ms` } as CSSProperties}
                >
                  {line}
                </span>
              </span>
            ))}
          </p>

          <div className="masthead-columns">
            <Link href="/about" aria-label="About me" className="masthead-column masthead-control">
              <span className={`masthead-heading ${colHeading}`} aria-hidden={scrolled}>
                <span className={styles.slotClip}>
                  <span className={`${styles.slotSlide} inline-block`} style={{ "--intro-delay": "210ms" } as CSSProperties}>
                    About me
                  </span>
                </span>
              </span>
              {aboutLinks.map((label) => (
                <span key={label} className={`masthead-link ${plusLink}`}>
                  <span className={styles.slotClip}>
                    <span
                      className={`${styles.slotSlide} inline-flex items-center gap-1.5`}
                      style={{ "--intro-delay": "265ms" } as CSSProperties}
                    >
                      <span aria-hidden="true" className="text-[1.15em] leading-none">
                        +
                      </span>
                      {label}
                    </span>
                  </span>
                </span>
              ))}
            </Link>

            {/* hairline divider — the only vertical rule in the strip */}
            <span
              aria-hidden="true"
              className={`masthead-divider w-px shrink-0 bg-ink/20 ${compact ? "" : styles.dividerDraw}`}
            />

              <button
                type="button"
                id="work-trigger"
                className="masthead-column masthead-control"
                aria-label="Work"
                aria-controls="work-menu"
                aria-expanded={menus.workOpen}
                aria-haspopup="true"
                onClick={() => {
                  menus.toggleWork();
                }}
                onPointerEnter={(e) => {
                  /* hover-to-open is mouse-only: a touch tap also fires
                     compat enter events, which would open the panel and then
                     the click would immediately toggle it shut */
                  if (e.pointerType === "mouse") menus.openWork();
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") menus.scheduleWorkClose();
                }}
              >
              <span className={`masthead-heading ${colHeading}`} aria-hidden={scrolled}>
                <span className={styles.slotClip}>
                  <span className={`${styles.slotSlide} inline-block`} style={{ "--intro-delay": "280ms" } as CSSProperties}>
                    My expertise
                  </span>
                </span>
              </span>
              <span className={`masthead-link ${plusLink}`}>
                <span className={styles.slotClip}>
                  <span
                    className={`${styles.slotSlide} inline-flex items-center gap-1.5`}
                    style={{ "--intro-delay": "335ms" } as CSSProperties}
                  >
                    <span aria-hidden="true" className="text-[1.15em] leading-none">
                      +
                    </span>
                    Work
                  </span>
                </span>
              </span>
              </button>
          </div>
        </div>

        {/* tiles + language, hard right */}
        <div className="hidden min-[1025px]:flex items-center gap-[clamp(12px,1.4vw,26px)]">
          {tiles.map((tile, index) => {
            /* the label and arrow swap corners between the two tiles, which
               is what keeps the pair from reading as two copies of one chip */
            const flip = tile.corner === "top-right";

            /* the face inverts to the ground colour as the ink wipe passes
               under it — same end state on both tones, different start */
            const face =
              "z-10 px-[clamp(14px,1vw,18px)] py-[14px] text-[clamp(12px,0.95vw,15px)] " +
              "font-normal leading-none tracking-[-0.01em] transition-colors " +
              "duration-[520ms] ease-[cubic-bezier(0.22,0.61,0.36,1)] " +
              (tile.tone === "primary" ? "text-white" : "text-ink") +
              " group-hover:text-on-dark group-focus-visible:text-on-dark";

            /* the arrow leads on hover, pushed outward from its own corner */
            const arrowShift = flip
              ? "group-hover:-translate-x-[3px] group-focus-visible:-translate-x-[3px]"
              : "group-hover:translate-x-[3px] group-focus-visible:translate-x-[3px]";

            const body = (
              <>
                <span
                  aria-hidden="true"
                  data-corner={tile.corner}
                  className="tile-wipe absolute inset-0 -z-10"
                />
                <span className="masthead-tile-content flex w-full">
                  <span className={`${styles.slotClipBlock} w-full`}>
                    <span
                      className={`${styles.slotSlide} flex w-full items-center justify-between gap-2`}
                      style={{ "--intro-delay": `${400 + index * 70}ms` } as CSSProperties}
                    >
                      <span
                        aria-hidden="true"
                        className={
                          "tile-arrow text-[0.95em] leading-none transition-transform duration-[520ms] " +
                          `ease-[cubic-bezier(0.22,0.61,0.36,1)] ${arrowShift}`
                        }
                      >
                        {tile.external ? "↗" : "↘"}
                      </span>
                      <span className="whitespace-nowrap">{tile.label}</span>
                    </span>
                  </span>
                </span>
              </>
            );

            /* A neutral gray keeps the secondary tile visible against the
               near-white page without reintroducing a warm tint. */
            const className = `masthead-tile ${tileBox} ${
              tile.tone === "primary" ? "bg-[#3149f5]" : "bg-[#e5e5e5]"
            } ${face} ${compact ? "" : styles.tileEnter}`;

            const tileStyle = compact
              ? undefined
              : ({ "--intro-delay": `${350 + index * 70}ms` } as CSSProperties);

            return tile.href.startsWith("/") ? (
              <Link key={tile.label} href={tile.href} className={className} style={tileStyle}>
                {body}
              </Link>
            ) : (
              <a key={tile.label} href={tile.href} className={className} style={tileStyle}>
                {body}
              </a>
            );
          })}

          <span className="text-[clamp(12px,0.95vw,15px)] font-normal leading-none tracking-[-0.005em] text-ink">
            <span className={styles.slotClip}>
              <span className={`${styles.slotSlide} inline-block`} style={{ "--intro-delay": "500ms" } as CSSProperties}>
                EN
              </span>
            </span>
          </span>
        </div>

        {/* mobile menu trigger */}
        <button
          type="button"
          aria-controls="mobile-menu"
          aria-expanded={menus.navOpen}
          aria-label={menus.navOpen ? "Close" : "Menu"}
          onClick={menus.navOpen ? menus.closeNav : menus.openNav}
          className="masthead-menu-trigger min-[1025px]:hidden min-h-[44px] -mr-2 -my-2 px-2 py-2 text-[12px] font-medium uppercase tracking-[0.05em] text-brand-ink"
        >
          <span className={styles.slotClip}>
            <span className={`${styles.slotSlide} inline-block`} style={{ "--intro-delay": "140ms" } as CSSProperties}>
              <span className="masthead-menu-labels" aria-hidden="true">
                <span>Menu <span className="ml-1">[=]</span></span>
                <span>Close <span className="ml-1">[&times;]</span></span>
              </span>
            </span>
          </span>
        </button>
      </nav>

      {/* ── the strip's own rule ─────────────────────────────────── */}
      <span
        aria-hidden="true"
        className={`masthead-rule block h-px w-full bg-ink/20 ${compact ? "" : styles.ruleDraw}`}
      />
      </header>

      {!compact && (
        <div className={styles.heroIndex}>
          <HeroStatement />
          <div className={styles.directory}>
            <dl aria-label="Expertise">
              {expertise.map(([area, description]) => (
                <div key={area} className={styles.group}>
                  <dt>{area}</dt>
                  <dd>{description}</dd>
                </div>
              ))}
            </dl>
            <p className={styles.since}>
              <span>Designing and building since</span>
              <time className="ink-enter" dateTime="2023">2023</time>
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
