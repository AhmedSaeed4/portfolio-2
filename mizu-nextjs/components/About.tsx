"use client";

import Image from "next/image";
import Link from "@/components/PageLink";
import { about } from "@/data/about";
import { gmailComposeUrl } from "@/lib/contact";
import styles from "./About.module.css";
import GithubActivity from "./GithubActivity";
import SkillIcon from "./SkillIcon";

export default function About() {
  return <main className={styles.page}>
    <section className={styles.opening} aria-labelledby="about-title">
      <h1 id="about-title" className="ink-enter">{about.title}</h1>
      <div className={styles.introduction}>
        {about.introduction.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        <ul className={styles.points}>
          {about.workSummary.map(item => (
            <li key={item.emphasis}>{item.before}<strong>{item.emphasis}</strong>{item.after}</li>
          ))}
        </ul>
        <a href={gmailComposeUrl()} target="_blank" rel="noopener noreferrer" className={styles.textLink}>{about.contactLabel}</a>
      </div>
    </section>

    <section className={styles.journey} aria-label="Experience">
      <div className={styles.journeyStart} data-scroll-reveal="fade">
        <ul className={styles.tags} aria-label="Creative background">{about.background.map((item) => <li key={item}>{item}</li>)}</ul>
        <div>
          <p className={styles.startYear}>{about.chapters[0].year}</p>
          <h2>{about.experienceTitle}</h2>
          <p className={styles.journeyCaption}>{about.chapters[0].copy}</p>
        </div>
      </div>
      <div className={styles.journeyDetails} data-scroll-reveal="text" data-reveal-step="1">
        <p className={styles.journeyLead}>{about.experienceIntroduction}</p>
        <div>{about.chapters.slice(1).map((chapter) => <article key={chapter.year} className={styles.chapter}>
          <span className={styles.year}>{chapter.year}</span>
          <div><h3>{chapter.label}</h3><p>{chapter.copy}</p></div>
        </article>)}</div>
      </div>
    </section>

    <section className={styles.history} aria-labelledby="history-title">
      <h2 id="history-title" className={styles.sectionTitle} data-scroll-reveal="text">{about.workTitle}</h2>
      {about.workHistory.map(item => (
        <article key={item.href} data-scroll-reveal="fade">
          <header>
            <h3>{item.href.startsWith("/") ? (
              <Link href={item.href}>{item.name}</Link>
            ) : (
              <a href={item.href} target="_blank" rel="noopener noreferrer">{item.name}</a>
            )}</h3>
            <p>{item.focus}</p>
          </header>
          <Image className={styles.workPreview} {...item.image} unoptimized />
          <ul className={styles.points}>
            {item.points.map(point => <li key={point}>{point}</li>)}
          </ul>
          <ul className={styles.tags} aria-label={`Tools used for ${item.name}`}>
            {item.tools.map(tool => <li key={tool}>{tool}</li>)}
          </ul>
        </article>
      ))}
      <Link href="/work" className={styles.workLink}>{about.workLabel}</Link>
    </section>
    <GithubActivity />
    <section className={styles.expertise} aria-labelledby="expertise-title">
      <header data-scroll-reveal="text"><h2 id="expertise-title" className={styles.sectionTitle}>{about.expertiseTitle}</h2><p>{about.expertiseIntroduction}</p></header>
      <div className={styles.expertiseGrid}>{about.expertise.map((group, index) => <article key={group.title} data-scroll-reveal="text" data-reveal-step={index % 3}>
        <h3>{group.title}</h3><ul>{group.skills.map((skill) => <li key={skill}><SkillIcon skill={skill} /><span>{skill}</span></li>)}</ul>
      </article>)}</div>
    </section>

    <section className={styles.practice} aria-labelledby="practice-title">
      <div className={styles.practiceIntro} data-scroll-reveal="text"><h2 id="practice-title" className={styles.sectionTitle}>{about.practiceTitle}</h2><p>{about.practiceCopy}</p></div>
      <div className={styles.principles}>{about.principles.map((principle, index) => <article key={principle.title} data-scroll-reveal="fade" data-reveal-step={index % 2}><h3>{principle.title}</h3><p>{principle.copy}</p></article>)}</div>
    </section>
    <section className={styles.invitation} aria-labelledby="invitation-title" data-scroll-reveal="text">
      <h2 id="invitation-title">{about.invitation}</h2>
      <div><p>{about.invitationCopy}</p><a href={gmailComposeUrl()} target="_blank" rel="noopener noreferrer" className={styles.contact}>{about.contactLabel}</a></div>
    </section>
  </main>;
}
