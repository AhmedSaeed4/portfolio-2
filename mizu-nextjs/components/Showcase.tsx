"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/PageLink";
import { allWork } from "@/data/projects";
import { homeContent } from "@/data/home";
import { workPresentations } from "@/data/work";
import ProjectArtwork from "@/components/ProjectArtwork";
import { useSceneView } from "./useSceneView";
import { ValleyFocus } from "./ValleyFocus";
import { createSpinGesture } from "./axisSpin";
import { scenePointer } from "./axisViewport";
import { createWinterAudio, winterMuted, type WinterAudio } from "./axisAudio";
import type { House } from "./axisFlight";
import styles from "./Showcase.module.css";

function AxisCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [winter, setWinter] = useState(false);
  const sound = useRef<WinterAudio | null>(null);
  const [muted, setMuted] = useState(false);
  const [visit, setVisit] = useState<House>();
  const [tripError, setTripError] = useState(false);
  const control = useRef<HTMLButtonElement>(null);
  const [scene, setScene] = useState<Awaited<ReturnType<typeof import("./axisScene").startAxis>>>();
  const [staticView, setStaticView] = useState(false);
  const [failed, setFailed] = useState(false);
  const reveal = useCallback(() => {
    sound.current?.enable(true);
    setFailed(false);
    setWinter(true);
  }, []);
  useEffect(() => {
    const canvas = ref.current!;
    const audio = createWinterAudio(canvas.parentElement!);
    sound.current = audio;
    setMuted(winterMuted());
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let controller: AbortController | undefined;
    let retry: number | undefined;
    function start(retrying: boolean) {
      clearTimeout(retry);
      controller?.abort();
      setVisit(undefined);
      setScene(undefined);
      canvas.style.opacity = "0";
      const fallback = reduced.matches || !window.WebGL2RenderingContext;
      setStaticView(fallback);
      if (fallback) return;
      controller = new AbortController();
      const { signal } = controller;
      import("./axisScene").then(async ({ startAxis }) => {
        if (signal.aborted) return;
        const live = await startAxis(canvas, signal, audio, reveal);
        if (!signal.aborted) { setVisit(undefined); setScene(live); }
      }).catch(() => {
        if (signal.aborted) return;
        controller?.abort();
        // One failed asset request shouldn't strand a capable browser on
        // the poster. Keep the accessible fallback for persistent failures.
        if (retrying) setStaticView(true);
        else retry = window.setTimeout(() => start(true), 600);
      });
    }
    const update = () => start(false);
    update();
    reduced.addEventListener("change", update);
    return () => {
      reduced.removeEventListener("change", update);
      clearTimeout(retry);
      controller?.abort();
      audio.dispose();
      sound.current = null;
    };
  }, [reveal]);
  // The still-image fallback supports the same horizontal flick without
  // playing a rotation or a camera animation.
  useEffect(() => {
    if (!staticView || winter) return;
    const canvas = ref.current!;
    const stage = canvas.parentElement!;
    const events = new AbortController();
    const options = { signal: events.signal };
    const spin = createSpinGesture();
    let id = -1, lastX = 0;
    canvas.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0) return;
      id = e.pointerId;
      const {x,y} = scenePointer(stage,e);
      lastX = x;
      spin.begin(e.timeStamp, x, y, e.pointerType==="touch");
    }, options);
    canvas.addEventListener("pointermove", e => {
      if (e.pointerId !== id) return;
      const {x,y} = scenePointer(stage,e);
      const strength = spin.move(e.timeStamp, x, y, (x-lastX)*.012);
      lastX = x;
      if (Math.abs(strength) === 1) { id = -1; reveal(); }
    }, options);
    for (const type of ["pointercancel","pointerup","pointerleave"] as const)
      canvas.addEventListener(type, () => { id = -1; }, options);
    return () => events.abort();
  }, [staticView, winter, reveal]);
  useEffect(() => {
    if (!scene) return;
    let cancelled = false;
    scene.setWinter(winter).catch(() => {
      if (!cancelled) {
        sound.current?.enable(false);
        setFailed(true);
        setWinter(false);
      }
    });
    return () => { cancelled = true; };
  }, [scene, winter]);

  useEffect(() => {
    if (scene || !winter) return;
    const stage = ref.current!.parentElement!;
    const still = stage.querySelector<HTMLImageElement>("img[data-valley-still]")!;
    const hits = stage.querySelectorAll<HTMLButtonElement>("[data-house]");
    function align() {
      const {clientWidth:w,clientHeight:h} = still;
      const [px,py]=getComputedStyle(still).objectPosition.split(" ").map(v=>parseFloat(v)/100);
      const scale=Math.max(w/3024,h/2217);
      hits.forEach((hit,i)=>{
        const x=(w-3024*scale)*px+(i ? 1886 : 1299)*scale;
        const y=(h-2217*scale)*py+(i ? 1231 : 1164)*scale;
        const width=Math.max(44,132*scale), height=Math.max(44,74*scale);
        hit.toggleAttribute("data-edge",x<0 || x>w);
        hit.style.width=width+"px";
        hit.style.height=height+"px";
        hit.style.transform="translate("+(x-width/2)+"px,"+(y-height/2)+"px)";
      });
    }
    const observer=new ResizeObserver(align);
    observer.observe(still);
    return () => observer.disconnect();
  }, [scene,winter]);

  useEffect(() => {
    if (visit) control.current?.focus({preventScroll:true});
  }, [visit]);

  function travelTo(name: House) {
    setTripError(false);
    setVisit(name);
    scene?.visit(name, (failed) => {
      setTripError(failed);
      setVisit(undefined);
    });
  }

  return <>
    {winter && !scene && (
      // eslint-disable-next-line @next/next/no-img-element
      <img data-valley-still="" className={styles.winterStill} src="/axis/winter-still.webp" alt="Mizu sculpture in a snowy valley at sunset"
          onError={() => { sound.current?.enable(false); setFailed(true); setWinter(false); }} />
    )}
    <canvas className={styles.winterFrame} data-winter-frame="" width="1" height="1" aria-hidden="true" />
    <canvas ref={ref} data-axis-live="" data-winter={winter || undefined} width="1920" height="880" tabIndex={0}
      aria-label={"MIZU sculpture. Tap the scenery or press Enter to enter fullscreen. Escape exits." +
        (staticView ? "" : " Drag to spin or tap to reverse. Arrow keys set direction. Space pauses or resumes.") +
        (winter ? "" : " Press W to reveal winter.")}
      aria-keyshortcuts={winter ? undefined : "W"}
      onKeyDown={e => {
        if (!winter && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase()==="w") reveal();
      }} />
    <div className={styles.fixtures} data-fixtures="" role="group" aria-label="House lights and front door" />
    <ValleyFocus />
    {!scene && visit && (
      // eslint-disable-next-line @next/next/no-img-element
      <img className={styles.arrival} src={`/axis/flight/${visit}.webp`} alt={visit === "cottage" ? "Red cottage" : "Timber lodge"}
        style={{objectPosition:visit === "cottage" ? "42% center" : "54% center"}}
        onError={()=>{setTripError(true);setVisit(undefined);}} />
    )}
    <span className={styles.tapHint} aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/>
      </svg>
      Tap to explore
    </span>
    <span className={styles.spinHint} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.8 10A9 9 0 0 0 5 6.4L3.5 8M3.5 4v4h4M3.2 14A9 9 0 0 0 19 17.6l1.5-1.6M20.5 20v-4h-4"/>
        <path d="M12 7.8v8.4M8.36 9.9l7.28 4.2m0-4.2-7.28 4.2"/>
      </svg>
      <span>{staticView ? "Swipe" : "Spin"} to reveal winter</span>
      <span className={styles.swipe}>{staticView ? "Swipe across" : "Swipe the sculpture"} to reveal winter</span>
      <span>Press W for winter</span>
    </span>
    {failed && <span className={styles.tripError} role="status">Winter couldn't load. Try again.</span>}
    {visit && (
      <button ref={control} type="button" className={styles.returnButton} data-visit={visit} aria-label="Back to valley"
        onClick={() => { if (scene) scene.back(); else setVisit(undefined); }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m15 5-7 7 7 7" />
        </svg>
        Back to valley
      </button>
    )}
    {winter && (
      <button type="button" className={styles.sound} data-sound=""
        aria-label={muted ? "Unmute winter sounds" : "Mute winter sounds"}
        onClick={() => { sound.current?.mute(!muted); setMuted(!muted); }}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 9h4l5-4v14l-5-4H3Z"/>
          {muted ? <path d="m16 10 5 5m0-5-5 5"/> : <path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>}
        </svg>
      </button>
    )}
    {(["cottage","lodge"] as const).map((name,index) => (
      <button type="button" key={name} className={styles.house} data-house={name}
        data-static={!scene || undefined} hidden={!winter || !!visit}
        onClick={()=>travelTo(name)} aria-label={index ? "Visit timber lodge" : "Visit red cottage"} />
    ))}
    {tripError && <span className={styles.tripError} role="status">Couldn’t load that route. Tap the house to retry.</span>}
  </>;
}

export default function Showcase() {
  const { stage, enterHint } = useSceneView();
  const projects = homeContent.projects.map((slug) => allWork.find((project) => project.slug === slug)).filter((project) => project !== undefined);
  const [selectedProject, setSelectedProject] = useState(0);
  const activeProject = projects[selectedProject];
  return <div className={styles.showcase}>
    <section className={styles.introduction} aria-labelledby="home-intro-title">
      <h2 id="home-intro-title" className="sr-only">{homeContent.title}</h2>
      <div className={styles.introMedia}>
        <div ref={stage} className={styles.stage} aria-label="MIZU interactive scene">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-garden-poster="" src="/glasshouse-front.webp" alt="Translucent MIZU sculpture filled with dark beads in front of backlit foliage" width="1920" height="880" decoding="async" />
          <AxisCanvas />
          <button type="button" className={styles.exit} aria-label="Exit fullscreen" data-exit="">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5 5 19" />
            </svg>
          </button>
        </div>
      </div>
      <span ref={enterHint} className={styles.enterHint} aria-hidden="true">Click to view the interactive scene</span>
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
