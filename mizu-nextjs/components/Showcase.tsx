"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/PageLink";
import { allWork } from "@/data/projects";
import { homeContent } from "@/data/home";
import { workPresentations } from "@/data/work";
import ProjectArtwork from "@/components/ProjectArtwork";
import { useSceneView } from "./useSceneView";
import styles from "./Showcase.module.css";

function AxisCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [winter, setWinter] = useState(false);
  const [scene, setScene] = useState<Awaited<ReturnType<typeof import("./axisScene").startAxis>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let controller: AbortController | undefined;
    function update() {
      controller?.abort();
      setScene(undefined);
      canvas.style.opacity = "0";
      if (reduced.matches || !window.WebGL2RenderingContext) return;
      controller = new AbortController();
      const { signal } = controller;
      import("./axisScene").then(async ({ startAxis }) => {
        if (signal.aborted) return;
        const live = await startAxis(canvas, signal);
        if (!signal.aborted) setScene(live);
      }).catch(() => {
        if (!signal.aborted) controller?.abort();
      });
    }
    update();
    reduced.addEventListener("change", update);
    return () => {
      reduced.removeEventListener("change", update);
      controller?.abort();
    };
  }, []);
  useEffect(() => {
    if (!scene) return;
    let cancelled = false;
    scene.setWinter(winter).catch(() => {
      if (!cancelled) {
        setFailed(true);
        setWinter(false);
      }
    });
    return () => { cancelled = true; };
  }, [scene, winter]);

  return <>
    {winter && !scene && (
      // eslint-disable-next-line @next/next/no-img-element
      <img className={styles.winterStill} src="/axis/winter-still.webp" alt="Mizu sculpture in a snowy valley at sunset"
        onError={() => { setFailed(true); setWinter(false); }} />
    )}
    <canvas ref={ref} width="1920" height="880" tabIndex={0}
      aria-label="MIZU sculpture. Tap the scenery or press Enter to enter fullscreen. Escape exits. Drag to spin or tap to reverse. Arrow keys set direction. Space pauses or resumes." />
    <button type="button" className={styles.season} data-winter={winter || undefined}
      aria-label={winter ? "Switch to garden" : "Switch to winter"}
      onClick={() => { setFailed(false); setWinter(!winter); }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {winter ? <path d="M4 20 15 9M6 18C-1 5 14 6 21 3c-1 7-1 20-15 15Z" />
          : [0,60,120].map(angle => <path key={angle} transform={`rotate(${angle} 12 12)`} d="M12 2v20M9 4l3 3 3-3M9 20l3-3 3 3" />)}
      </svg>
      {failed ? "Retry winter" : winter ? "Garden" : "Winter"}
    </button>
  </>;
}

export default function Showcase() {
  const stage = useSceneView();
  const projects = homeContent.projects.map((slug) => allWork.find((project) => project.slug === slug)).filter((project) => project !== undefined);
  const [selectedProject, setSelectedProject] = useState(0);
  const activeProject = projects[selectedProject];
  return <div className={styles.showcase}>
    <section className={styles.introduction} aria-labelledby="home-intro-title">
      <h2 id="home-intro-title" className="sr-only">{homeContent.title}</h2>
      <div className={styles.introMedia}>
        <div ref={stage} className={styles.stage} aria-label="MIZU interactive scene">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/glasshouse-front.webp" alt="Translucent MIZU sculpture filled with dark beads in front of backlit foliage" width="1920" height="880" decoding="async" />
          <AxisCanvas />
          <button type="button" className={styles.exit} aria-label="Exit fullscreen" data-exit="">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5 5 19" />
            </svg>
          </button>
        </div>
      </div>
      <div className={styles.introCopy} data-scroll-reveal="text">
        <p className={styles.introStatement}>{homeContent.statement.map((part, index) => part.emphasis ? <strong key={index}>{part.text}</strong> : <span key={index}>{part.text}</span>)}</p>
        <Link href="/about" className={styles.textLink}><span>{homeContent.about}</span></Link>
      </div>
      <aside className={styles.capabilities} aria-labelledby="home-capabilities-title" data-scroll-reveal="fade" data-reveal-step="1">
        <h3 id="home-capabilities-title">{homeContent.capabilitiesTitle}</h3>
        <ul>{homeContent.capabilities.map((capability) => <li key={capability}>{capability}</li>)}</ul>
      </aside>
    </section>

    <section className={styles.nextProject} aria-labelledby="home-next-project-title">
      <h2 id="home-next-project-title" data-scroll-reveal="text">{homeContent.nextProjectTitle}<span>{homeContent.nextProjectEmphasis}</span></h2>
      <div className={styles.conversation} data-scroll-reveal="fade" data-reveal-step="1">
        <p>{homeContent.nextProjectDescription}</p>
        <ul className={styles.conversationPrompts}>{homeContent.nextProjectPrompts.map((prompt) => <li key={prompt}>{prompt}</li>)}</ul>
        <Link href="#pricing" className={`${styles.textLink} ${styles.conversationLink}`}>{homeContent.nextProjectAction}</Link>
      </div>
    </section>

    <section id="work" className={styles.work} aria-labelledby="home-work-title">
      <div className={styles.workDetails} data-scroll-reveal="text">
        <h2 id="home-work-title">{homeContent.workTitle}</h2>
        <div className={styles.projectChoices} role="group" aria-label={homeContent.projectChoiceLabel}>
          {projects.map((project, index) => <button key={project.slug} type="button" className={styles.projectChoice} aria-pressed={selectedProject === index}
            onClick={() => setSelectedProject(index)} onFocus={() => setSelectedProject(index)}
            onPointerEnter={(event) => { if (event.pointerType === "mouse") setSelectedProject(index); }}>
            <span className={styles.choiceTitle}>{project.name}</span><span className={styles.choiceDescription}>{project.blurb}</span>
          </button>)}
        </div>
        <Link href="/work" className={styles.allWork}>{homeContent.allWork}</Link>
      </div>
      <div className={styles.workVisual} data-scroll-reveal="image">
        <ul className={styles.projectTags} aria-label={`${activeProject.name} services`}>{workPresentations[activeProject.slug]?.services.map((service) => <li key={service}>{service}</li>)}</ul>
        <Link href={`/work/${activeProject.slug}`} className={styles.projectLink} aria-label={`View ${activeProject.name} project`}>
          <div className={styles.previewFrame}>{projects.map((project, index) => <div key={project.slug} className={styles.previewImage} data-active={selectedProject === index} aria-hidden={selectedProject !== index}><ProjectArtwork item={project} /></div>)}</div>
          <div className={styles.projectHeading} aria-live="polite"><h3>{activeProject.name}</h3><span className={styles.textLink}>{homeContent.viewProject}</span></div>
        </Link>
      </div>
    </section>

    <section id="services" className={styles.services} aria-labelledby="home-services-title">
      <h2 id="home-services-title" data-scroll-reveal="text">{homeContent.servicesTitle}</h2>
      <ul className={styles.serviceList}>{homeContent.services.map((service, index) => <li key={service.title} data-scroll-reveal="text" data-reveal-step={index % 2}><h3>{service.title}</h3><p>{service.description}</p></li>)}</ul>
    </section>
  </div>;
}
