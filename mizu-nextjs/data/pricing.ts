/* Pricing section content — copy lives here, not in the JSX (AGENTS.md).
   The Single-project tab is a short service-and-scope brief: the picks are assembled
   into a pre-filled email draft, so "pricing" ends in a real conversation
   (we read it and answer with a real number) instead of a dead form or a
   fake instant price. */

/* THE contact address for the whole site. Every surface that shows or sends
   mail reads this — the pricing brief's Gmail draft, the footer link, and
   the chat widget's contact view + error copy. Change it here and nowhere
   else; the components import it precisely so a new address can never be
   missed in one of them. (The backend's Nami prompt has its own copy of the
   address — see backend/main.py, update both together.) */
export const CONTACT_EMAIL = "mizuedit3@gmail.com";

export type BriefStep = {
  label: string;
  placeholder: string;
  options: string[];
  hint?: string;
};

export const serviceChoices = {
  other: "Something else",
  unsure: "I'm not sure yet",
} as const;

export type ProjectPicks = [service: string, scope: string];

/* Only service and scope are required; visitors can explicitly be unsure. */
export const briefSteps: BriefStep[] = [
  {
    label: "Service",
    placeholder: "What do you need?*",
    options: ["Web Development", "Web Design", "Branding", "E-commerce", serviceChoices.other, serviceChoices.unsure],
  },
  {
    label: "Project scope",
    placeholder: "Choose the scope*",
    options: [
      "Landing page (1–3 sections)",
      "Small site (4–8 pages)",
      "Full site (9–20 pages)",
      "Web app / custom build",
      "Not sure yet",
    ],
  },
];

/** Service-specific scope choices; website design and development use the page sizes above. */
export const serviceScopeOptions: Record<string, string[]> = {
  Branding: ["Logo & visual identity", "Brand guidelines", "Full brand identity", "Not sure yet"],
  "E-commerce": ["New online store", "Store redesign", "Store features / integrations", "Not sure yet"],
  [serviceChoices.other]: ["Small project", "Larger project", "Not sure yet"],
  [serviceChoices.unsure]: ["Small project", "Larger project", "Not sure yet"],
};

export const quoteCopy = {
  cta: "Let's discuss your project",
  description: "Tell me what you need. I’ll review your brief and reply with an estimate and next steps.",
  otherServiceLabel: "What would you like help with?",
  otherServicePlaceholder: "An app, an AI assistant, or something else...",
  notesLabel: "Project details — optional",
  notesPlaceholder: "Your goal, existing website, or anything else I should know",
  draftHint: "Opens a draft in Gmail. Review the details, add any context, then send it to me.",
  missingService: "Choose a service above. If you're unsure, select I'm not sure yet.",
  missingCustomService: "Tell me briefly what you'd like help with above.",
  missingScope: "Choose a project scope above. You can select Not sure yet.",
  emailSuffix: "Sent from the project enquiry form on mizu.studio.",
} as const;

export function buildQuoteDraft(picks: ProjectPicks, notes: string, customService = "") {
  const [choice, scope] = picks;
  const service = choice === serviceChoices.other ? customService.trim() || serviceChoices.other : choice;
  const lines = [
    "Hi MIZU,",
    "",
    "I'd like to work with you on a project. Here is the brief I put together on your website:",
    "",
    "PROJECT BRIEF",
    `Service: ${service || "To be discussed"}`,
    `Scope: ${scope || "To be discussed"}`,
  ];
  if (notes.trim()) lines.push("", "PROJECT DETAILS", notes.trim());
  lines.push(
    "",
    "Could you share an estimated cost, a likely timeline and your availability based on this brief? Please let me know what other information you need and the best next step.",
    "",
    "Thanks,",
    "[Your name]",
    "",
    quoteCopy.emailSuffix,
  );
  return {
    subject: `Project enquiry — ${service || "New project"} / ${scope || "Scope to discuss"}`,
    body: lines.join("\n"),
  };
}

export type RecurringPlan = {
  price: string;
  name: string;
  desc: string;
  features: string[];
  cta: string;
  /* email draft the CTA opens */
  subject: string;
  bodyIntro: string;
};

export const recurringIntro =
  "Work directly with me on one project at a time. Choose how many hours you need each month. All prices are in USD.";

export const recurringPlans: RecurringPlan[] = [
  {
    name: "Standard",
    price: "$599",
    desc: "For steady improvements to your website or app.",
    features: [
      "Up to 40 hours per month",
      "One active project",
      "Design and development",
      "Weekly progress updates",
      "Direct communication",
    ],
  },
  {
    name: "Extended",
    price: "$999",
    desc: "For a larger build or a project with a tighter timeline.",
    features: [
      "Up to 70 hours per month",
      "One active project",
      "Design and development",
      "Progress updates twice a week",
      "Priority communication",
    ],
  },
].map(plan => ({
  ...plan,
  cta: "Start a conversation",
  subject: `Recurring plan \u2014 ${plan.name} (${plan.price}/month)`,
  bodyIntro: `I'm interested in the ${plan.name} recurring plan (${plan.price}/month). A few lines about my project:`,
}));

/* third card — catches everyone the two fixed plans don't fit */
export const customPlan = {
  name: "Custom flow",
  desc: "Need something shaped differently — lighter, heavier, project-based retainer? Tell me your workload and I’ll shape the engagement around it.",
  cta: "Tell me your flow",
  subject: "Recurring — custom engagement",
  bodyIntro:
    "I'm looking for a recurring setup that doesn't fit the fixed plans. A few lines about our needs:",
};
