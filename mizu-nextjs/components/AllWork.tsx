"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "@/components/PageLink";
import { preload } from "react-dom";
import { usePathname } from "next/navigation";
import { allWork, workCategories } from "@/data/projects";
import { workPageCopy as copy, workPresentations } from "@/data/work";
import { gmailComposeUrl } from "@/lib/contact";
import Hero from "@/components/Hero";
import Footer from "@/components/Footer";
import ProjectArtwork from "@/components/ProjectArtwork";
import styles from "./AllWork.module.css";

// Two laps let us recycle only offscreen frames when crossing the first/last boundary.
function ringOffset(distance: number, count: number) {
  return count > 4 ? distance - 2 * count * Math.round(distance / (2 * count)) : distance;
}

function Gallery({ items }: { items: typeof allWork }) {
  const track = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const wrapTo = useRef<((slot: number, next: number) => void) | null>(null);
  const [center, setCenter] = useState(0);
  const count = items.length;
  const index = center % count;
  const item = items[index];

  useLayoutEffect(() => {
    const el = track.current!;
    const stage = stageRef.current!;
    if (count < 2) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const cards = Array.from(stage.querySelectorAll<HTMLElement>("[data-frame]"));
    const readPosition = () => Math.max(0, Math.min(count - 1,
      window.scrollY * (count - 1) / (el.offsetHeight - stage.offsetHeight)));
    let position = Math.round(readPosition());
    let target = position;
    let selected = position;
    let lap = 0;
    let frame = 0;
    let last = 0;
    let settle = 0;

    function paint() {
      const rounded = Math.round(position);
      const nearest = (rounded + lap + 2 * count) % (2 * count);
      if (nearest !== selected) {
        selected = nearest;
        setCenter(nearest);
      }
      // Both neighbours share one progress value so the gap stays constant.
      const base = Math.floor(position);
      const t = position - base;
      const progress = base + t * t * (3 - 2 * t);
      for (const card of cards) {
        const offset = ringOffset(Number(card.dataset.frame) - lap - progress, count);
        const side = Math.max(-1, Math.min(1, offset));
        card.style.setProperty("--offset", String(offset));
        card.style.setProperty("--side", String(side));
        card.style.setProperty("--weight", String(1 - Math.abs(side)));
      }
      stage.style.setProperty("--text-opacity", String(1 - .8 * Math.pow(2 * Math.abs(progress - rounded), 3)));
    }

    function animate(now: number) {
      const dt = last ? Math.min(50, now - last) : 16;
      last = now;
      position += (target - position) * (1 - Math.exp(-dt / 90));
      if (Math.abs(target - position) < .001) {
        position = target;
        last = frame = 0;
      } else {
        frame = requestAnimationFrame(animate);
      }
      paint();
    }

    function update() {
      clearTimeout(settle);
      const next = readPosition();
      if (reduced.matches) {
        cancelAnimationFrame(frame);
        frame = last = 0;
        position = target = Math.round(next);
        paint();
        return;
      }
      target = next;
      if (!frame) frame = requestAnimationFrame(animate);
      // Finish on a full image without moving or taking over the page scroll.
      settle = window.setTimeout(() => {
        target = Math.round(next);
        if (!frame) frame = requestAnimationFrame(animate);
      }, 120);
    }

    wrapTo.current = (slot, next) => {
      clearTimeout(settle);
      cancelAnimationFrame(frame);
      // Compensate for the scrollbar jump without swapping the visible DOM nodes.
      lap = (lap + slot - next + 2 * count) % (2 * count);
      position = reduced.matches ? next : position + next - slot;
      target = next;
      last = 0;
      paint();
      frame = reduced.matches ? 0 : requestAnimationFrame(animate);
    };

    setCenter(selected);
    paint();
    reduced.addEventListener("change", update);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      clearTimeout(settle);
      cancelAnimationFrame(frame);
      wrapTo.current = null;
      reduced.removeEventListener("change", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [count]);

  function select(slot: number) {
    const el = track.current!;
    if (count < 2) return;
    const next = (slot + count) % count;
    const wrapped = next !== slot;
    if (wrapped) wrapTo.current?.(slot, next);
    window.scrollTo({
      top: next * (el.offsetHeight - stageRef.current!.offsetHeight) / (count - 1),
      behavior: wrapped || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  const frames = count > 4 ? [...items, ...items] : items;
  return <div ref={track} className={styles.track} style={{ height: `calc(var(--height) + ${count - 1} * var(--step))` }}>
    <div ref={stageRef} className={styles.stage} role="group" aria-label="Browse projects"
      onKeyDown={(e) => {
        const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 :
          e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
        if (!delta || index + delta < 0 || index + delta >= count) return;
        e.preventDefault();
        select(index + delta);
      }}>
      <div className={styles.caption} aria-live="polite" aria-atomic="true">
        <div className={styles.counter}>{String(index + 1).padStart(2, "0")} <span>/ {String(count).padStart(2, "0")}</span></div>
        <h2><Link href={`/work/${item.slug}`}>{item.name}</Link></h2>
        <div className={styles.meta}>{item.category} &nbsp; &middot; &nbsp; {item.year}</div>
      </div>
      <div className={styles.reel}>
        {frames.map((project, slot) => {
          const offset = ringOffset(slot - center, count);
          const i = slot % count;
          return <div key={slot} data-frame={slot} aria-hidden={Math.abs(offset) > 4} className={styles.frame}
            data-selected={offset === 0} data-hidden={Math.abs(offset) > 4}>
            <ProjectArtwork item={project} priority={i < 3} />
            {offset !== 0 && <button type="button" tabIndex={-1} aria-label={`Show ${project.name}`} onClick={() => select(index + offset)} />}
          </div>;
        })}
        <Link className={styles.open} href={`/work/${item.slug}`} aria-label={`${copy.view} - ${item.name}`} />
      </div>
      <div className={styles.details}>
        <div>
          <p>{item.blurb}</p>
          <ul className={styles.services} aria-label="Project services">
            {workPresentations[item.slug]?.services.map((service) => <li key={service}>{service}</li>)}
          </ul>
          <Link className={styles.viewProject} href={`/work/${item.slug}`}>{copy.view}</Link>
        </div>
      </div>
      {count > 1 && <div className={styles.controls}>
        <button type="button" disabled={index === 0} onClick={() => select(index - 1)}>Previous</button>
        <button type="button" disabled={index === count - 1} onClick={() => select(index + 1)}>Next</button>
      </div>}
    </div>
  </div>;
}

export default function AllWork() {
  const pathname = usePathname();
  const activeCategory = workCategories.find((category) => pathname === `/work/category/${category.slug}`)?.label;
  const items = activeCategory ? allWork.filter((item) => item.category === activeCategory) : allWork;
  for (const item of items.slice(0, 3)) {
    const image = workPresentations[item.slug]?.image;
    if (image) preload(image, { as: "image" });
  }
  const filters = useRef<HTMLDetailsElement>(null);
  const [hidden, setHidden] = useState(false);
  useLayoutEffect(() => {
    let anchor = Math.max(0, window.scrollY);
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      if (y > 16 && Math.abs(y - anchor) < 10) return;
      setHidden(y > 16 && y > anchor);
      anchor = y;
    };
    const dismiss = (event: PointerEvent) => {
      if (filters.current && !filters.current.contains(event.target as Node)) filters.current.open = false;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("pointerdown", dismiss);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, []);

  return <div className={styles.work} data-hidden={hidden}>
    <div className={styles.header}><Hero compact /></div>
    <main className={`${styles.page} page-enter`}>
    <section id="projects" aria-label={copy.projectsLabel}>
      <h1 className="sr-only">{copy.title}</h1>
      <div className={styles.archive}>
        <details ref={filters} onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }} onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}>
          <summary>Filter{activeCategory && ` / ${activeCategory}`}</summary>
          <nav aria-label={copy.filterLabel} className={styles.filters} onClickCapture={(event) => {
        const link = (event.target as HTMLElement).closest('a');
        if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        if (filters.current) filters.current.open = false;
        setHidden(false);
        window.scrollTo({ top: 0, behavior: 'instant' });
        if (link.pathname !== pathname) window.history.pushState(null, '', link.pathname);
      }}>
        <Link href="/work" aria-current={!activeCategory ? "page" : undefined}><span>{copy.all}</span></Link>
        {workCategories.filter((category) => category.count > 0 || category.label === activeCategory).map((category) => <Link key={category.slug} href={`/work/category/${category.slug}`} aria-current={activeCategory === category.label ? "page" : undefined}><span>{category.label}</span></Link>)}
      </nav>
        </details>
      </div>
      {items.length > 0 && <Gallery key={pathname} items={items} />}
      {items.length === 0 && <div className={styles.empty}><p>{copy.empty}</p><Link href="/work">{copy.showAll}</Link></div>}
    </section>
    <section className={styles.invitation} data-scroll-reveal="text"><h2>{copy.nextTitle}</h2><a href={gmailComposeUrl()} target="_blank" rel="noopener noreferrer" className={styles.contact}>{copy.contact}</a></section>
  </main><Footer /></div>;
}
