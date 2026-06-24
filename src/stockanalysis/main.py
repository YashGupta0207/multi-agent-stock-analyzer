#!/usr/bin/env python
import sys
import io

# Force UTF-8 output on Windows to handle ₹ and emoji characters
if sys.stdout.encoding != 'utf-8':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

from datetime import datetime
from stockanalysis.crew import Stockanalysis


def run():

    stock_symbol = input(
        "Enter Stock Symbol (e.g. RELIANCE.NS, TCS.NS): "
    )

    inputs = {
        "stock_symbol": stock_symbol,
        "current_year": str(datetime.now().year)
    }

    result = Stockanalysis().crew().kickoff(
        inputs=inputs
    )

    # Safe print — replaces any character that can't be encoded
    output = str(result)
    sys.stdout.write(output + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    run()