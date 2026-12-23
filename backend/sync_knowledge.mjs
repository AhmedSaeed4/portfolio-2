// Run with Node 22.18+ from the backend. Only export public portfolio content.
import { readFileSync, writeFileSync } from "node:fs";
import { allWork } from "../mizu-nextjs/data/projects.ts";
import { projectBuilds, caseStudies } from "../mizu-nextjs/data/caseStudies.ts";
import { about } from "../mizu-nextjs/data/about.ts";
import { homeContent } from "../mizu-nextjs/data/home.ts";
import { CONTACT_EMAIL, recurringPlans, customPlan } from "../mizu-nextjs/data/pricing.ts";
import { footerCopy } from "../mizu-nextjs/data/footer.ts";
import { privacySections } from "../mizu-nextjs/data/privacy.ts";

const data = {
  profile: [...about.introduction, ...about.workSummary.map(p => p.before + p.emphasis + p.after),
    ...about.story, about.practiceCopy, ...about.principles.map(p => p.copy)],
  skills: about.expertise.map(p => p.title + " - " + p.skills.join(", ")),
  services: homeContent.services.map(s => s.title + " - " + s.description),
  contact: [CONTACT_EMAIL, ...footerCopy.social.map(s => s.label + " " + s.href)],
  plans: [...recurringPlans.map(p => [p.name, p.price + "/month USD", p.desc.replace(/[.]$/, ""), ...p.features].join(". ")), customPlan.desc],
  privacy: privacySections.flatMap(s => s.paragraphs),
  projects: allWork.map(({ slug, name, aliases, blurb, year, category, overview, github, liveUrl, demo }) => ({
    slug, name, aliases, blurb, year, category, overview, github, liveUrl, map: demo?.url,
    build: projectBuilds[slug].summary,
    features: caseStudies[slug].features.map(f => f.title + " - " + f.text),
  })),
};
const file = new URL("./knowledge/portfolio.json", import.meta.url);
const output = JSON.stringify(data, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== output)
    throw new Error("Portfolio changed. Run node sync_knowledge.mjs and review the diff.");
} else {
  writeFileSync(file, output);
}
