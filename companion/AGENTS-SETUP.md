# Local AI on macOS

Use the web workspace without a model, or connect a local model for repository questions, semantic retrieval and agent reviews. The companion needs Python 3.11 or newer, Chrome, Ollama and a compatible llama-server binary on your PATH or in the Homebrew Ollama installation. The launcher uses the local Ollama model files and runs inference on CPU.

From the repository root, with Ollama running for the downloads, run the following commands.

```sh
cd companion
ollama pull qwen2.5-coder:3b
ollama pull nomic-embed-text
python3 -m venv .agents-env
.agents-env/bin/python -m pip install -r requirements-agents.txt
python3 -B companion.py
```

Open [IntentVault](https://intentvault-sai27031.lyricalboar8.chatgpt.site/) in Chrome on the same Mac. Choose **Connect Mac** and enter the temporary code printed in Terminal. Keep Terminal open during use. Press Control+C to stop the companion.

To use the [local preview](http://127.0.0.1:4173/workspace) instead, start `npm start` in the repository root and run `INTENTVAULT_PREVIEW=1 python3 -B companion.py` in a second terminal inside `companion/`. Connect through that preview. Only one origin is accepted per run.

The browser sends selected code, excerpts and relevant questions to the local services. Keep pairing codes and generated session files private. Only test trusted code. Python verification supports a limited subset of pure functions with JSON inputs. It is not a general-purpose sandbox.

## Tests

From the companion directory after installing the Python dependencies, run

```sh
.agents-env/bin/python -B -m unittest -v test_agents test_verification test_companion
```

The live integration test runs when the local services are ready. Without them it skips model inference and runs the remaining checks.
