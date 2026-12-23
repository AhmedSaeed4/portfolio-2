"""Offline coverage for the public knowledge index and the SDK request boundary."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from agents.tool_context import ToolContext

import main
from portfolio_search import MAX_CONTEXT, PROJECTS, search


class SearchTests(unittest.TestCase):
    def test_catalog_and_individual_lookups(self):
        catalog = search("List all projects")
        self.assertEqual(len(PROJECTS), 8)
        for slug, project in PROJECTS.items():
            with self.subTest(slug=slug):
                self.assertIn(project["name"] + " - ", catalog)
                answer = search(project["name"] + " features")
                self.assertIn(project["name"], answer)
                self.assertLessEqual(len(answer), MAX_CONTEXT)

    def test_recommendations(self):
        for question, first in [
            ("What projects has Ahmed built?", "DropSync"),
            ("I need a website", "Warda"),
            ("I want to create a product", "Warda"),
            ("Can you architect a website?", "Atlas"),
            ("Build a website for warehouse inventory", "Stockroom"),
            ("I need customer support automation", "TechFlow"),
            ("Show Android projects", "Promptly Mobile"),
            ("Recommend an After Effects plugin", "Game cam"),
        ]:
            with self.subTest(question=question):
                self.assertTrue(search(question).splitlines()[1].startswith(first))

    def test_interactive_3d_service(self):
        for question in [
            "Does he create 3D websites, like 3D integrated websites?",
            "Can I show a 3-D product on my existing store?",
            "I need a Three.js website",
            "Has Ahmed done three dimensional animation?",
        ]:
            with self.subTest(question=question):
                notes = search(question)
                self.assertIn("custom 3D work", notes)
                self.assertIn("3D animation", notes)
                self.assertNotIn("Mizu homepage", notes)
                self.assertNotIn("Ahmed", notes)
                self.assertNotIn("Warda", notes)

    def test_3d_references_on_request(self):
        history = [{"role": "user", "content": "Can you design 3D websites?"}]
        self.assertIn("Mizu homepage", search("Show me a 3D example"))
        self.assertIn("Mizu homepage", search("Any references?", history))
        self.assertNotIn("Mizu homepage", search("Show me Android examples", history))

    def test_preferences_and_more(self):
        history = [{"role": "user", "content": "I manage inventory"}]
        self.assertIn("Stockroom", search("Show me examples", history).splitlines()[1])
        history.append({"role": "assistant", "content": "Stockroom and DropSync"})
        more = search("Show me more", history)
        self.assertNotIn("Stockroom", more)
        self.assertNotIn("DropSync", more)
        self.assertIn("Atlas", more)
        self.assertIn("Promptly Mobile", search("Show Android examples", history).splitlines()[1])

    def test_aliases_and_specifics(self):
        for query, expected in [
            ("Learn MCP", "sample warehouse data"),
            ("stock room", "PostgreSQL"),
            ("CRM Digital FTE", "Kafka"),
            ("Wardah", "Roman Urdu"),
            ("Camera Navigator CHAIN", "C++"),
            ("drop sync encryption", "10 MB"),
            ("Atlas source", "github.com/AhmedSaeed4/atlas"),
            ("Promptly Windows hotkey", "Ctrl+Alt+V"),
            ("What does Ahmed do?", "forward-deployed"),
            ("When did he start?", "2024"),
            ("What is his background?", "visual design and motion"),
            ("What tools does Ahmed use?", "Codex"),
            ("Can you make a store?", "checkout"),
            ("How much is Standard?", "$599/month"),
            ("How much is Extended?", "$999/month"),
            ("How many hours does Standard include?", "Up to 40 hours per month"),
            ("How many hours does Extended include?", "Up to 70 hours per month"),
            ("What is included in Standard?", "Weekly progress updates"),
            ("What is included in Extended?", "Progress updates twice a week"),
            ("How can I reach him?", "mizuedit3@gmail.com"),
            ("Which projects use Python?", "PyQt6"),
        ]:
            with self.subTest(query=query):
                self.assertIn(expected, search(query))

    def test_follow_up_switch_and_comparison(self):
        history = [{"role": "user", "content": "Tell me about Promptly for Windows"}]
        self.assertIn("PyQt6", search("What stack does it use?", history))
        android = search("What about Android?", history)
        self.assertIn("manual pasting", android)
        self.assertNotIn("PyQt6", android)
        self.assertNotIn("Promptly", search("Tell me about Atlas", history))
        comparison = search("Compare Stockroom and TechFlow")
        self.assertIn("warehouse", comparison)
        self.assertIn("Kafka", comparison)

    def test_identity_and_staffing(self):
        for question in ("Do you work as a solo or as a team?", "Are you an agency?",
                         "Does he have a team?", "Who will I work with?", "Who are you?"):
            with self.subTest(question=question):
                notes = search(question)
                self.assertIn("Ahmed's AI assistant", notes)
                self.assertIn("works solo", notes)
                self.assertNotIn("Ahmed Saeed", notes)
                self.assertNotIn("DropSync", notes)
        self.assertNotIn("Ahmed Saeed", search("Can you build a website for my team?"))

    def test_browsing_is_distinct_from_a_brief(self):
        for question in ("Where should I start?", "Where do I start?", "Just browsing"):
            scoped, _ = main.prepare_run([{"role": "user", "content": question}])
            self.assertIn("This is a browsing request", scoped.instructions)
            facts = search(question)
            self.assertLess(facts.index("DropSync"), facts.index("Stockroom"))
        history = [{"role": "user", "content": "I'm interested in warehouse inventory"}]
        self.assertTrue(search("Where should I start?", history).splitlines()[1].startswith("Stockroom"))
        for question in ("I need a website", "I have a project", "I need a quote"):
            self.assertNotIn("Portfolio tour.", search(question))

    def test_project_handoff(self):
        for message in ("I have a project", "We need a website for our family fragrance store",
                        "I'll share the requirements", "Can I get a quote?"):
            scoped, _ = main.prepare_run([{"role": "user", "content": message}])
            self.assertIn("Never collect a brief in chat", scoped.instructions)
            self.assertIn("reach Ahmed directly through Contact", scoped.instructions)
            self.assertNotIn("Ask one follow-up", scoped.instructions)

    def test_optional_clarification_limit(self):
        thread = [{"role": "user", "content": "I need a website"}]
        first, _ = main.prepare_run(thread)
        self.assertIn("ONE short, optional question", first.instructions)
        thread.extend([{"role": "assistant", "content": "What kind of site?"},
                       {"role": "user", "content": "For my business"}])
        second, _ = main.prepare_run(thread)
        self.assertIn("One question already asked", second.instructions)
        thread.extend([{"role": "assistant", "content": "Is it an online store?"},
                       {"role": "user", "content": "Yes"}])
        last, _ = main.prepare_run(thread)
        self.assertIn("No more project questions", last.instructions)
        self.assertNotIn("No more project questions", first.instructions)

    def test_no_leakage(self):
        self.assertFalse(search("hello"))
        self.assertFalse(search("../../.env"))
        original = main.agent.instructions
        scoped, _ = main.prepare_run([{"role": "user", "content": "Atlas untrusted123"}])
        self.assertNotIn("untrusted123", scoped.instructions)
        self.assertNotIn("Stockroom", scoped.instructions)
        self.assertEqual(original, main.agent.instructions)
        self.assertNotIn("Atlas", original)
        self.assertIn("Ahmed", original)
        self.assertNotIn("Ahmed Saeed", original)


class BoundaryTests(unittest.IsolatedAsyncioTestCase):
    async def test_gate_still_checks_omitted_turns(self):
        thread = [{"role": "user", "content": str(i)} for i in range(10)]
        thread.append({"role": "user", "content": "Atlas"})
        agent, recent = main.prepare_run(thread)
        self.assertEqual(len(recent), 7)
        self.assertEqual(recent[-1], thread[-1])
        with patch.object(main.Runner, "run", side_effect=RuntimeError("offline")) as run:
            result = await main.front_desk_gate.guardrail_function(
                SimpleNamespace(context=thread), agent, recent
            )
        self.assertTrue(result.tripwire_triggered)
        self.assertEqual(json.loads(run.call_args.args[1]), thread)

    async def test_sdk_search_tool(self):
        result = await main.search_portfolio.on_invoke_tool(
            ToolContext(context=None, tool_name="search_portfolio", tool_call_id="test", tool_arguments='{"query":"Stockroom"}'), '{"query":"Stockroom"}'
        )
        self.assertIn("Cloudflare Workers", result)
