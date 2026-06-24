from crewai.tools import BaseTool
from typing import Type
from pydantic import BaseModel, Field
from crewai_tools import SerperDevTool
import yfinance as yf


class WebSearchToolInput(BaseModel):
    query: str = Field(..., description="Search query")


class WebSearchTool(BaseTool):
    name: str = "Stock News Search Tool"
    description: str = "Searches latest stock-related news"

    args_schema: Type[BaseModel] = WebSearchToolInput

    def _run(self, query: str) -> str:
        search_tool = SerperDevTool()

        search_query = f"""
        {query} stock news
        Business Standard
        Economic Times
        Moneycontrol
        LiveMint
        """

        return search_tool.run(search_query=search_query)


class StockDataToolInput(BaseModel):
    symbol: str = Field(..., description="Stock symbol")


class StockDataTool(BaseTool):
    name: str = "Stock Data Tool"
    description: str = "Fetch stock financial data"

    args_schema: Type[BaseModel] = StockDataToolInput

    def _run(self, symbol: str) -> str:
        stock = yf.Ticker(symbol)

        info = stock.info

        return f"""
        Company: {info.get('longName')}
        Current Price: {info.get('currentPrice')}
        Previous Close: {info.get('previousClose')}
        Open: {info.get('open')}
        Day High: {info.get('dayHigh')}
        Day Low: {info.get('dayLow')}
        Market Cap: {info.get('marketCap')}
        PE Ratio: {info.get('trailingPE')}
        EPS: {info.get('trailingEps')}
        52 Week High: {info.get('fiftyTwoWeekHigh')}
        52 Week Low: {info.get('fiftyTwoWeekLow')}
        Volume: {info.get('volume')}
        """