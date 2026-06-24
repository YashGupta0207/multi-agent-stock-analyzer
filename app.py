#!/usr/bin/env python
"""Flask web frontend for the Stock Analysis CrewAI pipeline."""

import sys
import io
import os
import json
import threading
import queue
import time
import markdown

# Force UTF-8 output on Windows
if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

from datetime import datetime
from flask import Flask, render_template, request, jsonify, Response, stream_with_context
from dotenv import load_dotenv

load_dotenv()

# ── Add the src directory to path so stockanalysis package is importable ──────
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "src"))

from stockanalysis.crew import Stockanalysis

app = Flask(__name__)

# ── In-memory job store (keyed by job_id) ─────────────────────────────────────
jobs: dict[str, dict] = {}

# ── How many times to retry the whole pipeline on transient failure ──────────
MAX_PIPELINE_RETRIES = 2
RETRY_BACKOFF_SECONDS = 5


def _run_analysis(job_id: str, stock_symbol: str):
    """Execute the CrewAI pipeline in a background thread, with retry on transient errors."""
    jobs[job_id]["status"] = "running"
    jobs[job_id]["log"] = []

    log_queue: queue.Queue = queue.Queue()
    jobs[job_id]["log_queue"] = log_queue

    inputs = {
        "stock_symbol": stock_symbol,
        "current_year": str(datetime.now().year),
    }

    last_error = None

    for attempt in range(1, MAX_PIPELINE_RETRIES + 2):  # +1 initial try, +retries
        try:
            result = Stockanalysis().crew().kickoff(inputs=inputs)

            raw_md = str(result)
            html_output = markdown.markdown(raw_md, extensions=["extra", "nl2br"])

            jobs[job_id]["status"] = "done"
            jobs[job_id]["result_md"] = raw_md
            jobs[job_id]["result_html"] = html_output
            jobs[job_id]["finished_at"] = datetime.now().isoformat()
            return  # success — stop retrying

        except Exception as exc:
            last_error = str(exc)
            is_rate_limit = "429" in last_error or "rate" in last_error.lower()

            if attempt <= MAX_PIPELINE_RETRIES and is_rate_limit:
                wait = RETRY_BACKOFF_SECONDS * attempt
                print(f"[WARN] Job {job_id} hit a transient error (attempt {attempt}). "
                      f"Retrying in {wait}s... Error: {last_error}")
                jobs[job_id]["status"] = "retrying"
                jobs[job_id]["error"] = f"Temporary issue, retrying (attempt {attempt})..."
                time.sleep(wait)
                continue
            else:
                # Non-rate-limit error, or out of retries — fail for good
                jobs[job_id]["status"] = "error"
                jobs[job_id]["error"] = last_error
                return


# ── Routes ────────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/analyze", methods=["POST"])
def analyze():
    data = request.get_json(force=True)
    stock_symbol = data.get("stock_symbol", "").strip().upper()

    if not stock_symbol:
        return jsonify({"error": "stock_symbol is required"}), 400

    job_id = f"{stock_symbol}_{int(time.time() * 1000)}"
    jobs[job_id] = {
        "job_id": job_id,
        "stock_symbol": stock_symbol,
        "status": "queued",
        "created_at": datetime.now().isoformat(),
        "result_md": None,
        "result_html": None,
        "error": None,
    }

    thread = threading.Thread(target=_run_analysis, args=(job_id, stock_symbol), daemon=True)
    thread.start()

    return jsonify({"job_id": job_id, "stock_symbol": stock_symbol})


@app.route("/api/status/<job_id>")
def status(job_id: str):
    job = jobs.get(job_id)
    if not job:
        return jsonify({"error": "Job not found"}), 404
    return jsonify({k: v for k, v in job.items() if k != "log_queue"})


@app.route("/api/jobs")
def list_jobs():
    result = []
    for job in jobs.values():
        result.append({k: v for k, v in job.items() if k != "log_queue"})
    result.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return jsonify(result)


if __name__ == "__main__":
    # Render (and most hosts) inject PORT via env var; fall back to 5050 for local dev
    port = int(os.environ.get("PORT", 5050))
    app.run(host="0.0.0.0", port=port, debug=False, use_reloader=False)