# 📈 StockSense AI

**Multi-agent AI system for intelligent stock analysis — built with CrewAI, Flask, and free-tier LLMs via OpenRouter.**

StockSense AI orchestrates four specialised AI agents that collaborate sequentially to research, analyse, and forecast Indian stock movements — delivering a structured investment report through a polished web interface.

![Status](https://img.shields.io/badge/status-active-brightgreen)
![Python](https://img.shields.io/badge/python-3.10%2B-blue)
![CrewAI](https://img.shields.io/badge/CrewAI-multi--agent-7c3aed)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

---

## 🧠 How It Works

Four agents pass enriched context to one another in sequence, each building on the last:

| Step | Agent | Role | Tooling |
|------|-------|------|---------|
| 1 | **News Reporter** | Gathers the latest news and sentiment for the stock | Web search (Serper) across Business Standard, Economic Times, Moneycontrol, LiveMint |
| 2 | **Stock Reporter** | Pulls live financial metrics | Yahoo Finance (`yfinance`) — price, P/E, EPS, market cap, 52-week range |
| 3 | **Stock Analyst** | Synthesises news + financials into trend insights | LLM reasoning over prior agent outputs |
| 4 | **Stock Predictor** | Issues a buy / sell / hold call with price targets | Final structured report, all context combined |