# IntentVault

Explore a repository, trace a function back to its source, and review a proposed fix before changing your code. IntentVault keeps files, questions and handoff notes together for each project.

[Open IntentVault](https://intentvault-sai27031.lyricalboar8.chatgpt.site/) · [Try the guest demo](https://intentvault-sai27031.lyricalboar8.chatgpt.site/demo) · [Set up local AI](companion/AGENTS-SETUP.md)

## Try it with Sample shop

1. Open the guest demo and load **Sample shop**. Select **orders.py**.
2. Ask **What happens when the subtotal reaches 5000 cents?** Look for the threshold in `apply_discount`. The intended result is 4500 cents.
3. Check the definition of `total`. The example deliberately leaves out a colon so you can try reviewing a fix.
4. Import a public GitHub repository or add files from your device. Switch between projects with the project menu.

## Run locally

Use Node.js 22 or newer, npm and Bash. The web app has no npm dependencies.

```sh
git clone https://github.com/sai27031/IntentVault.git
cd IntentVault
npm start
```

Open [the local workspace](http://127.0.0.1:4173/workspace). This development server uses a single simulated account. Refresh keeps your work while the server is running. Stopping the server clears it. Use **Export workspace** to keep a copy. Run `npm test` to rebuild and check the app.

## What runs where

| Mode | Storage | Capabilities |
| --- | --- | --- |
| Guest demo | Current tab, cleared on refresh | Project imports, source navigation and browser analysis |
| Hosted workspace | Separate 12 MiB snapshot per signed-in account | Project history, guide progress, saved files, export and restore |
| Local preview | In memory, shared by tabs on this machine | Test the workspace and tour without hosted sign-in |
| Optional Mac companion | Models and temporary connection keys stay on the Mac | Qwen answers, Nomic embeddings, LangGraph reviews and limited Python tests |

Browser analysis uses code structure and rules. With the companion connected, semantic search can retrieve relevant excerpts for the model. Review suggestions against the source and your own tests. The companion does not change where the workspace saves files and conversations.

## Source map

- [src/app.html](src/app.html) contains the editor, project import, search, review and handoff tools.
- [src/explain.js](src/explain.js) handles browser explanations. [src/guide.js](src/guide.js) controls onboarding and replay.
- [src/cloud.js](src/cloud.js) and [src/server.js](src/server.js) handle versioned saves and account isolation.
- [companion/](companion/) contains the optional Python services and their tests.
- [scripts/](scripts/) contains the build, local server and tests.

## Hosting

`npm run build` produces the module in `dist/server/index.js`. The hosted app requires a trusted identity gateway and an R2-compatible `BUCKET` binding that supports conditional writes. The gateway must remove any incoming `oai-authenticated-user-id` header and supply a verified identity after authentication. It must also implement the sign-in and sign-out routes in [src/server.js](src/server.js). Keep the worker accessible only through that gateway. The preview server is for loopback development only.

When building for your own host, supply your own project configuration in `.openai/hosting.json`. The default build uses a generic storage manifest. Pushing to this repository does not deploy to the hosted site.

## Contributing

Run `npm test` and include a small example that reproduces the issue in your pull request. For companion changes, run the [Python tests](companion/AGENTS-SETUP.md#tests). Avoid secrets, private source files and workspace exports in issues or commits. Run code only from projects you trust.

## License

[MIT](LICENSE) © 2026 Talanki Sai Sujan. The bundled Babel parser retains its own MIT notice in [src/app.html](src/app.html). Model weights are downloaded separately and have their own licenses.
