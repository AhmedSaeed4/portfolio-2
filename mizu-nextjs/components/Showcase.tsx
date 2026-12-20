"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/PageLink";
import { allWork } from "@/data/projects";
import { homeContent } from "@/data/home";
import { workPresentations } from "@/data/work";
import ProjectArtwork from "@/components/ProjectArtwork";
import styles from "./Showcase.module.css";

function AxisCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let controller: AbortController | undefined;
    function update() {
      controller?.abort();
      canvas.style.opacity = "0";
      canvas.tabIndex = -1;
      if (reduced.matches || !window.WebGL2RenderingContext) return;
      controller = new AbortController();
      const { signal } = controller;
      import("./axisScene").then(async ({ startAxis }) => {
        if (signal.aborted) return;
        await startAxis(canvas, signal);
        if (!signal.aborted) canvas.tabIndex = 0;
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
  return <canvas ref={ref} width="1920" height="880" tabIndex={-1}
    aria-label="MIZU sculpture. Drag to spin or tap to reverse. Arrow keys set direction. Space pauses or resumes." />;
}

export default function Showcase() {
  const projects = homeContent.projects.map((slug) => allWork.find((project) => project.slug === slug)).filter((project) => project !== undefined);
  const [selectedProject, setSelectedProject] = useState(0);
  const activeProject = projects[selectedProject];
  return <div className={styles.showcase}>
    <section className={styles.introduction} aria-labelledby="home-intro-title">
      <h2 id="home-intro-title" className="sr-only">{homeContent.title}</h2>
      <div className={styles.introMedia}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/glasshouse-front.webp" alt="Translucent MIZU sculpture filled with dark beads in front of backlit foliage" width="1920" height="880" decoding="async" />
        <AxisCanvas />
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
