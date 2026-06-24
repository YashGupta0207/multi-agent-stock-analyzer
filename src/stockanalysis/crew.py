from stockanalysis.tools.custom_tool import (
    WebSearchTool,
    StockDataTool
)

from crewai import Agent, Crew, Process, Task, LLM
from crewai.project import CrewBase, agent, task, crew
from crewai.agents.agent_builder.base_agent import BaseAgent
import os
import time
import requests

from dotenv import load_dotenv

load_dotenv()


# ── Candidate free models, tried in this order ────────────────────────────
# If one is rate-limited or down, we fall through to the next.
CANDIDATE_FREE_MODELS = [
    "openai/gpt-oss-20b:free",
    "deepseek/deepseek-chat-v3-0324:free",
    "meta-llama/llama-4-scout:free",
    "mistralai/mistral-7b-instruct:free",
    "qwen/qwen3-235b-a22b:free",
]


def get_live_free_models():
    """
    Returns the set of model IDs (without 'openrouter/' prefix) that
    OpenRouter is currently offering for free (':free' suffix).
    Returns None if the API call fails (caller should fall back gracefully).
    """
    try:
        resp = requests.get(
            "https://openrouter.ai/api/v1/models",
            headers={"Authorization": f"Bearer {os.environ.get('OPENROUTER_API_KEY')}"},
            timeout=10
        )
        resp.raise_for_status()
        data = resp.json().get("data", [])
        return {m["id"] for m in data if m.get("id", "").endswith(":free")}
    except Exception as e:
        print(f"[WARN] Could not fetch live OpenRouter model list: {e}")
        return None


def pick_model():
    """Pick the first candidate that's confirmed live; else first candidate as a guess."""
    live = get_live_free_models()
    if live:
        for candidate in CANDIDATE_FREE_MODELS:
            if candidate in live:
                return f"openrouter/{candidate}"
        # none of our preferred picks are live — grab any free model
        any_free = next(iter(live), None)
        if any_free:
            return f"openrouter/{any_free}"
    # API check failed — just try the first candidate and hope
    return f"openrouter/{CANDIDATE_FREE_MODELS[0]}"


SELECTED_MODEL = pick_model()
print(f"[INFO] Using OpenRouter model: {SELECTED_MODEL}")


@CrewBase
class Stockanalysis():

    agents: list[BaseAgent]
    tasks: list[Task]

    llm = LLM(
        model=SELECTED_MODEL,
        base_url="https://openrouter.ai/api/v1",
        api_key=os.environ.get("OPENROUTER_API_KEY"),
        max_tokens=1024,
        # ── Built-in retry/backoff for transient errors (429, 5xx, timeouts) ──
        timeout=60,
        max_retries=5,
    )

    @agent
    def newsreporter(self) -> Agent:
        return Agent(
            config=self.agents_config["newsreporter"],
            tools=[WebSearchTool()],
            llm=self.llm,
            verbose=True,
            max_retry_limit=2
        )

    @agent
    def stock_reporter(self) -> Agent:
        return Agent(
            config=self.agents_config["stock_reporter"],
            tools=[StockDataTool()],
            llm=self.llm,
            verbose=True,
            max_retry_limit=2
        )

    @agent
    def stock_analyzer(self) -> Agent:
        return Agent(
            config=self.agents_config["stock_analyzer"],
            llm=self.llm,
            verbose=True,
            max_retry_limit=2
        )

    @agent
    def stock_predictor(self) -> Agent:
        return Agent(
            config=self.agents_config["stock_predictor"],
            llm=self.llm,
            verbose=True,
            max_retry_limit=2
        )

    @task
    def newsreporter_task(self) -> Task:
        return Task(
            config=self.tasks_config["newsreporter_task"]
        )

    @task
    def stock_reporter_task(self) -> Task:
        return Task(
            config=self.tasks_config["stock_reporter_task"],
            context=[self.newsreporter_task()]
        )

    @task
    def stock_analyzer_task(self) -> Task:
        return Task(
            config=self.tasks_config["stock_analyzer_task"],
            context=[
                self.newsreporter_task(),
                self.stock_reporter_task()
            ]
        )

    @task
    def stock_predictor_task(self) -> Task:
        return Task(
            config=self.tasks_config["stock_predictor_task"],
            output_file="final_stock_report.md",
            context=[
                self.newsreporter_task(),
                self.stock_reporter_task(),
                self.stock_analyzer_task()
            ]
        )

    @crew
    def crew(self) -> Crew:

        return Crew(
            agents=self.agents,
            tasks=self.tasks,
            process=Process.sequential,
            verbose=True,
            memory=False
        )