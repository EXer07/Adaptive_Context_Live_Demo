# Context Lab

An interactive demo of adaptive context selection with verification. Follow how a system ranks sentences, chooses a text budget, checks for missing clues, and prepares the final input for Qwen.

## Run locally

Requires Python 3.10 or newer. No Python packages, GPU, or model downloads are needed.

```sh
python3 server.py
```

Open **http://127.0.0.1:8765**. On Windows, use `python server.py` or `start_demo.bat`.

Choose a question, press **Start** in each step, and continue with **Next**. Visualizations illustrate the computed selection trace. Replay mode uses recorded answers for 200 HotpotQA questions and works offline.

## Optional live answers

Copy `.env.example` to `.env`, enter your Qwen API key locally, and restart the server. Under **Demo settings**, select **New Qwen answer**. Only the final answer step makes an API request; usage is billed to your API account.

Local environment files are ignored by Git. The example file contains no credentials.

## Checks

```sh
python3 -m unittest discover -s tests -v
node tests/test_ui.cjs
```

Node.js is only needed for the UI checks. These checks use mocked answer requests.

See [the Thai guide](README_TH.md) for the algorithm, experiment results, dataset provenance, and presentation walkthrough.
