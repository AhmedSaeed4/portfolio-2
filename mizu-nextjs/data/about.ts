export const about = {
  eyebrow: "[01] Behind Mizu",
  title: "I'm the person behind Mizu.",
  introduction: [
    "I design and build websites, apps and AI agents. Mizu is the name I give that work.",
    "I started in visual design and motion in 2023. Even now, when I’m writing code, I care just as much about how something looks and feels as how it works."
  ],
  workSummary: [
    { before: "I take ", emphasis: "websites, desktop tools and mobile apps", after: " from the first sketch to launch." },
    { before: "I use ", emphasis: "MCP", after: " to connect AI agents to tools so they can check stock or route support requests." },
    { before: "As a ", emphasis: "forward-deployed engineer", after: ", I work alongside teams to build software around their daily routines." }
  ],
  workTitle: "Work I’ve done.",
  workHistory: [
    {
      name: "DropSync", href: "/work/dropsync", focus: "Web app design and development",
      image: { src: "/dropsync-workspace.svg", width: 1857, height: 970, alt: "DropSync file workspace with the assistant open" },
      points: [
        "I designed a shared workspace where people can send files, leave voice notes and join a call.",
        "I built in browser encryption and let the sender choose when each file disappears.",
      ],
      tools: ["TypeScript", "Python", "Cloudflare"],
    },
    {
      name: "Atlas", href: "/work/atlas", focus: "Software architecture and visualization",
      image: { src: "/atlas-homepage-light.png", width: 2880, height: 1800, alt: "Atlas homepage in light mode" },
      points: [
        "I built a browser workspace that turns a description of a codebase into an interactive map.",
        "You can trace connections, edit the map locally and share a read-only copy with your team.",
      ],
      tools: ["JavaScript", "HTML", "CSS", "Firestore"],
    },
    {
      name: "Stockroom", href: "/work/stockroom", focus: "Forward deployed engineering · Capstone",
      points: [
        "I built an inventory app for Claude and ChatGPT around a warehouse team’s daily question, “What can we ship today?”",
        "I separated stock on hand from incoming deliveries and tested the workflow with sample warehouse data.",
      ],
      image: { src: "/stockroom-availability.webp", width: 2021, height: 778, alt: "Stockroom inventory mockup showing available products, incoming deliveries and 128 units ready to ship" },
      tools: ["MCP", "Cloudflare Workers", "PostgreSQL"],
    },
  ],
  background: ["Visual design", "Motion", "2D & 3D", "Development"],
  experienceTitle: "Where it started.",
  experienceIntroduction: "From visual design to working software. Each step has added another way to bring an idea to life.",
  expertiseTitle: "What I work with.",
  expertiseIntroduction: "The skills and tools I use across my projects, from the first visual idea to a working app.",
  expertise: [
    { title: "Design & motion", skills: ["Visual design", "Motion graphics", "2D & 3D animation", "Composition & typography", "Compositing & VFX"] },
    { title: "Web development", skills: ["Next.js & React", "TypeScript & JavaScript", "HTML & CSS", "APIs & real-time features"] },
    { title: "AI & backend", skills: ["Python & FastAPI", "OpenAI Agents SDK", "Agent frameworks & workflows", "Integrations & automation"] },
    { title: "Desktop & mobile", skills: ["Kotlin & Android", "Python & PyQt6", "Desktop applications", "Voice & transcription tools"] },
    { title: "Tools & workflow", skills: ["Claude Code", "Codex", "Git & GitHub"] },
    { title: "Deployment", skills: ["Docker & Docker Compose", "Kubernetes & Helm", "Vercel", "Cloudflare"] }
  ],
  description: "MIZU is where my background in visual design meets the craft of development. A practice shaped by curiosity, built around making digital things feel as good as they work.",
  study: {
    label: "Type in motion",
    caption: "From a composition to an interaction.",
    index: "MIZU / Motion study 001",
    words: ["Make", "it", "move."],
    tracks: ["Type", "Motion", "Interaction"],
    time: "00:00 — 00:06",
  },
  storyLabel: "[02] The through line",
  storyTitle: "Different tools.\nThe same attention.",
  story: [
    "Before I wrote code, I worked with composition, timing and movement. For around three years, beginning in 2023, my work spanned visual design, motion graphics, 2D and 3D animation, compositing, VFX and clothing design.",
    "In 2024, I started building websites by hand. Writing the code myself taught me how an interface comes together, how to work through problems, and how to turn a visual idea into something people can actually use.",
    "Today, I bring those disciplines together. The eye of a designer, the experience of a developer, and a deliberate approach to the tools that help me build."
  ],
  chapters: [
    { year: "2023", label: "Learning to see.", discipline: "Visuals / Motion / Image-making", copy: "Composition, colour, rhythm. From a single frame to a moving sequence, learning how every detail changes the way something feels." },
    { year: "2024", label: "Learning to build.", discipline: "Websites / Code / Interaction", copy: "Moving from the canvas to the browser. Building websites by hand, understanding development workflows, and making design decisions work in code." },
    {
      year: "Now",
      label: "Bringing it together.",
      discipline: "Design / Development / Agents",
      copy: "I bring design and code together in the products I build. As a forward deployed engineer, I also work directly with teams to understand where they lose time and build software around the way they work.",
    }
  ],
  practiceLabel: "[04] How I work",
  practiceTitle: "Human direction.\nExpanded possibility.",
  practiceCopy: "Agents are part of my process. I use them to explore ideas, write code and work through complex tasks. My experience guides the brief, the architecture and the decisions along the way. Every result still needs a considered eye and a working understanding of what’s being built.",
  principles: [
    { number: "01", title: "Start with intent.", copy: "Understand what a project needs to say and do before deciding how it should look." },
    { number: "02", title: "Make movement matter.", copy: "Use motion to guide attention, explain a change, or give an interaction its character." },
    { number: "03", title: "Care past the surface.", copy: "Give the code, the small screens and the everyday interactions the same attention as the first impression." }
  ],
  invitation: "Have something\nin mind?",
  invitationCopy: "A website, an idea, a new direction. Let’s make something worth spending time with.",
  contactLabel: "Start a conversation",
  workLabel: "Explore my work",
  independent: "Independent by design",
  mindset: ["Visual thinking.", "Technical judgment."],
  storyLink: "The story",
  disciplines: "Design → Motion → Development",
  chapterLabel: "[03] A practice in progress",
  chapterTitle: "Always becoming.",
  chapterPeriod: "2023 — Today",
  invitationLabel: "[05] The next chapter",
} as const;
