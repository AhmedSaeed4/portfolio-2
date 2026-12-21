"""Local retrieval over reviewed portfolio data. Never open a visitor-supplied path."""
import json
import math
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).with_name("knowledge")
DATA = json.loads((ROOT / "portfolio.json").read_text(encoding="utf-8"))
PROJECTS = {p["slug"]: p for p in DATA["projects"]}
MAX_CONTEXT = 2000
EXTRA_NAMES = {
    "dropsync": ["drop sync"], "game-cam": ["gamecam"],
    "stockroom": ["stock room", "learn mcp", "learn-mcp"],
    "digital-fte": ["tech flow", "fte"],
}
STOP = set("""a about ahmed all am an and any are as at be brand built build by can
could did do does for from get give had has have he help her him his how i if in into
is it its just know like m me more mizu my of on one or our please project projects
s show so some tell that the their them these they this to use used uses using was
we what when where which who why will with work works would you your""".split())


def tokens(text):
    return set(re.findall(r"[a-z0-9]+", text.lower())) - STOP


def mentions(text):
    text = text.lower()
    found = []
    for slug, p in PROJECTS.items():
        names = [slug, p["name"], *p.get("aliases", []), *EXTRA_NAMES.get(slug, [])]
        if any(re.search(r"\b" + re.escape(name.lower()) + r"\b", text) for name in names):
            found.append(slug)
    if "promptly" in found:
        if "promptly-mobile" in found and not re.search(r"windows|desktop|both|compare| vs ", text):
            found.remove("promptly")
        elif "promptly-mobile" not in found and not re.search(r"windows|desktop|pc\b", text):
            if re.search(r"android|mobile|phone", text):
                found.remove("promptly")
            found.append("promptly-mobile")
    return found


def passages(slug, project):
    yield "Build", project["build"]
    yield "Features", " ".join(project["features"])
    # DropSync's marketing copy generalizes file encryption. Use the detailed limits.
    if slug != "dropsync":
        for paragraph in project["overview"]:
            yield "Overview", paragraph
    path = ROOT / (slug + ".md")
    if not path.exists():
        return
    doc = re.sub(r"<!--.*?-->|```.*?```", "", path.read_text(encoding="utf-8"), flags=re.S)
    heading = "Overview"
    chunk = ""
    for line in doc.splitlines():
        if line.startswith("#") or len(chunk) + len(line) > 560:
            if chunk:
                yield heading, chunk
            chunk = ""
        if line.startswith("#"):
            heading = line.strip("# ")
        elif line.strip():
            chunk = (chunk + " " + line.strip()).strip()
    if chunk:
        yield heading, chunk


def index():
    for slug, p in PROJECTS.items():
        for heading, body in passages(slug, p):
            yield slug, heading, body, tokens(heading), tokens(body)


INDEX = list(index())
FREQUENCY = Counter(word for _, _, _, h, b in INDEX for word in h | b)


def ranked(query, scope):
    words = tokens(query)
    for slug in scope:
        words -= tokens(PROJECTS[slug]["name"])
    if scope:
        words -= {"android", "windows", "desktop", "mobile"}
    if words & {"stack", "tech", "technology", "technologies", "language", "languages", "framework"}:
        words.update(["build", "tech", "stack", "engineering"])
    weights = {w: math.log(1 + len(INDEX) / (1 + FREQUENCY[w])) for w in words}
    matches = []
    for slug, heading, body, title, content in INDEX:
        if scope and slug not in scope:
            continue
        score = sum(weights[w] * (3 if w in title else 1) for w in words & (title | content))
        if heading == "Build" and not scope:
            score *= 2
        if score:
            matches.append((score, slug, heading, body))
    return sorted(matches, key=lambda result: (-result[0], result[2] == "Overview"))


def summary(slug):
    p = PROJECTS[slug]
    detail = p["build"]
    if slug == "stockroom":
        detail = ("This capstone uses sample warehouse data. The demo shows which items "
                  "can ship today and which are still on the way. It is not a live inventory feed. "
                  "Built with MCP, Cloudflare Workers and PostgreSQL.")
    if slug == "dropsync":
        detail = ("Browser encryption covers files under 10 MB. Files of 10 MB or more "
                  "are stored unencrypted, with HTTPS in transit. Live calls are desktop only.")
    return f"{p['name']} ({p['category']}, {p['year']}) - {p['blurb'].rstrip('.')}. {detail}"


# Rank examples independently of the carousel's display order.
PRIORITY = ("dropsync", "stockroom", "atlas", "digital-fte",
            "warda", "promptly", "promptly-mobile", "game-cam")
INTERESTS = (
    (r"warehouse|stock|inventory|shipping|fulfilment|mcp", ("stockroom",)),
    (r"customer support|crm|support tickets?|chatbot|automation|ai agents?|whatsapp", ("digital-fte",)),
    (r"file sharing|collaboration|workspaces?|encrypted files", ("dropsync",)),
    (r"android|mobile|phone", ("promptly-mobile",)),
    (r"windows|desktop|dictation|transcription|voice.to.text", ("promptly",)),
    (r"after effects|plugins?|camera|keyframes?", ("game-cam",)),
    (r"architect(?:ure|ing)?|system design|codebase", ("atlas",)),
    (r"web ?sites?|web design|landing page|web apps?|products?|e.commerce|stores?|saas",
     ("warda", "digital-fte", "stockroom")),
)


def preferences(text):
    return list(dict.fromkeys(
        slug for pattern, choices in INTERESTS
        if re.search(r"\b(?:" + pattern + r")\b", text, re.I)
        for slug in choices
    ))


def recommendations(query, history):
    current = preferences(query)
    prior = []
    seen = set()
    for turn in reversed(history):
        if turn["role"] == "assistant":
            # A desktop mention alone doesn't count as showing the mobile app.
            for slug, project in PROJECTS.items():
                name = re.escape(project["name"])
                if slug == "promptly":
                    name += r"(?!\s+Mobile)"
                if re.search(r"\b" + name + r"\b", turn["content"], re.I):
                    seen.add(slug)
        elif not prior:
            prior = preferences(turn["content"])
    if current and prior and current[0] == "warda" and prior[0] in ("stockroom", "digital-fte", "atlas"):
        current = prior + current
    order = list(dict.fromkeys([*(current or prior), *PRIORITY, *PROJECTS]))
    return [slug for slug in order if slug not in seen]


def search(query, history=()):
    """Return only source text. Visitor terms select records but never enter instructions."""
    q = query.lower()[:4000]
    if "../" in q or "..\\" in q:
        return ""
    scope = mentions(q)
    parts = []

    def asks(pattern):
        return re.search(r"\b(?:" + pattern + r")\b", q)

    # The starter chip is an invitation to explore, not a project brief.
    if q.strip(" .!?") in {
        "where should i start", "where do i start", "where should i begin",
        "what should i look at first", "what should i check out", "just browsing",
    }:
        picks = recommendations(q, history)[:2]
        if not picks:
            return "The visitor has seen every project. Offer to explore a favorite in more depth."
        return "\n".join(["Portfolio tour. Invite the visitor to explore these projects in order:",
                          *(summary(slug) for slug in picks)])

    # Keep staffing questions out of project search ("team" also matches workspaces).
    if not scope and asks(
        r"solo or (?:as )?(?:a )?team|(?:work|working) (?:as |in )?(?:a )?"
        r"(?:solo|alone|independently|on your own|on his own|team)|"
        r"(?:are you|is (?:he|mizu|ahmed)) (?:a |an )?(?:solo|agency|team|freelancer)|"
        r"(?:do you|does (?:he|mizu|ahmed)) have a team|how (?:big|large) is your team|"
        r"who (?:are you|is behind mizu|runs mizu|will i work with|handles my project)"
    ):
        return ("I'm Nami, Ahmed's AI assistant. He is the independent designer "
                "and developer behind Mizu. He works solo and handles projects directly "
                "with clients from design through launch.")

    three_d = r"\b(?:3[ -]?d|three[ -]dimensional|three[. ]?js|webgl|360[ -]?(?:degree|view|product))\b"
    reference = asks(
        r"references?|examples?|demos?|portfolio|past work|previous work|show me|"
        r"where can i see|can i see|what .*built|which projects|homepage"
    )
    last_question = next((t["content"] for t in reversed(history) if t["role"] == "user"), "")
    interactive_3d = not scope and (
        re.search(three_d, q) or
        (reference and not preferences(q) and re.search(three_d, last_question, re.I))
    )
    if interactive_3d:
        parts.append(
            "Services include building new 3D websites and integrating custom 3D work into existing "
            "sites, including interactive products, objects, scenes and animations. "
            "Prior experience includes 3D animation, compositing and visual effects."
        )
        if reference:
            parts.append("On the Mizu homepage, visitors can interact with a rotating 3D object built with Three.js.")

    examples = asks(
        "projects|portfolio|examples?|best project|favorite project|favourite project|showcase|recommendations?|recommend|what .*built|show .*work|"
        "list .*work|what .*made|worked on|what .*done|what else|anything else|another one|"
        "what do you do|what does ahmed do|i have a project"
    ) or (q.strip(" ?.!") in {"more", "more please", "show me more"} and history)
    brief = preferences(q) and asks(
        "build|building|make|create|creating|want|need|looking|design|redesign|develop|architect|help|interested"
    )
    if not scope and not interactive_3d and (examples or brief) and not asks("pricing|cost|quote|how much|budget|contact"):
        complete = asks("all|every|how many|(?:full|entire|complete) (?:portfolio|list|catalog)")
        order = recommendations(q, () if complete else history)
        if not order:
            return "All portfolio examples have already been mentioned."
        if complete:
            return "\n".join(PROJECTS[k]["name"] + " - " + PROJECTS[k]["blurb"] for k in order)[:MAX_CONTEXT]
        if not asks("python|javascript|typescript|react|kotlin|cloudflare|fastapi|postgresql"):
            parts.append("Recommended examples in order of fit:")
            parts.extend(summary(k) for k in order[:3])

    # Resolve follow-ups before broad words like "stack" or "work".
    follow_up = asks(
        "it|its|that|this|they|them|both|there|more|also|what about|how about|"
        "details|continue|android|windows|stack|source code|repo|download|link"
    )
    if not scope and not parts and follow_up and not asks("ahmed|mizu|your|services|pricing|contact|projects"):
        for turn in reversed(history):
            previous = mentions(turn["content"])
            if previous and len(previous) <= 2:
                scope = previous
                break
            if turn["role"] == "user" and re.search(r"\b(pricing|services|contact|background)\b", turn["content"], re.I):
                break
    if not scope:
        if asks("nami|chatbot|this assistant"):
            parts.append("Nami is Mizu's portfolio assistant. The Python backend uses FastAPI, the OpenAI Agents SDK, Gemini and local portfolio search.")
        if asks("privacy|private chat|cookies|chat history|my data|gemini|messages stored"):
            parts.extend(sorted(DATA["privacy"], key=lambda s: -len(tokens(s) & tokens(q)))[:3])
        if asks("pricing|prices?|rates?|budget|costs?|how much|quote|estimates?|monthly|recurring|retainer|plans?|standard|extended|charge"):
            parts.append("Single projects are quoted individually. Pricing opens a Gmail draft with service, scope and optional notes. Monthly engagements:")
            parts.extend(DATA["plans"])
        if asks("contact|email|hire|hiring|available|availability|meeting|reach|linkedin|social|twitter|github|talk to"):
            parts.extend(DATA["contact"])
        if asks("who|background|experience|years?|start|started|story|about (you|him|ahmed|mizu)|based|location|live|pakistan|forward.deployed|fde|process|approach|how .*work|about ahmed|ahmed saeed|what does ahmed do|motion|visual design|designer|career"):
            parts.extend(DATA["profile"][:5])
            parts.extend(sorted(DATA["profile"][5:], key=lambda s: -len(tokens(s) & tokens(q)))[:2])
        if asks("codex|claude code|skills?|stack|tools|languages?|frameworks?|expertise|technologies|deployment|coding|programming"):
            parts.extend(DATA["skills"])
        if asks("services?|offer|can (you|ahmed|mizu) (build|design|make|create|help|develop)|what do you do|what does .*do|e.?commerce|shop|store|saas|consultation|website|automation|branding"):
            parts.extend(sorted(DATA["services"], key=lambda s: -len(tokens(s) & tokens(q))))
    if scope and set(scope) <= {"promptly", "promptly-mobile"}:
        if asks("android|phone|mobile") and not asks("windows|desktop|both|compare|vs"):
            scope = ["promptly-mobile"]
        elif asks("windows|desktop") and not asks("android|mobile|both|compare|vs"):
            scope = ["promptly"]
    if scope:
        if len(scope) > 4:
            return "\n".join(PROJECTS[s]["name"] + " - " + PROJECTS[s]["blurb"] for s in scope)[:MAX_CONTEXT]
        for slug in scope:
            p = PROJECTS[slug]
            parts.append(summary(slug))
            if asks("link|links|url|source|github|repo|repository|map|demo|try|open|download|live"):
                parts.append(" ".join(f"{k} {p[k]}" for k in ("github", "liveUrl", "map") if k in p))
    if scope or not parts:
        results = ranked(q, scope)
        if not scope:
            seen = set()
            for _, slug, _, _ in results:
                if slug not in seen:
                    parts.append(summary(slug))
                    seen.add(slug)
                if len(seen) == 3:
                    break
        for _, slug, title, body in results[:3]:
            if body != PROJECTS[slug]["build"]:
                parts.append(f"{PROJECTS[slug]['name']} / {title} - {body}")
    # Keep complete passages so qualifiers aren't cut off.
    selected = []
    remaining = MAX_CONTEXT
    for part in parts:
        if part and len(part) <= remaining:
            selected.append(part)
            remaining -= len(part) + 1
    return "\n".join(selected)
