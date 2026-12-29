# Hosting Studio on GitHub Pages

Studio runs as a static project site. The [standalone editor](https://rishabhrathi-dev.github.io/ActionFigure/index.html) contains the WebAssembly solver, JavaScript worker, renderer, pose detector, model and notices. It creates workers from local blobs and loads the embedded WASM bytes directly. The current build needs no server process, separate WASM response or cross-origin isolation headers.

Hosting applies to the browser editor. Use the Windows package for the native Lab, Godot player and Blender add-on. Studio processes footage on the visitor’s device and saves files through the browser. Hosting does not add cloud storage or synchronization. Visitors still contact GitHub for the page itself. Download the standalone HTML for offline use.

## Download Studio

Open [Studio](https://rishabhrathi-dev.github.io/ActionFigure/) and select **Help → Choose an editor → Download Studio for offline use**. Open the saved `ActionFigure.html` in Chrome or Edge. The download contains the editor. Save projects and recordings separately.

You can also download the published build from a terminal. Use the site's `index.html` because the hosted `ActionFigure.html` is a compatibility redirect.

```sh
curl -fSL https://rishabhrathi-dev.github.io/ActionFigure/index.html -o ActionFigure.html
```

## Public address and routing

[Open Studio](https://rishabhrathi-dev.github.io/ActionFigure/) in Chrome or Edge with WebGL 2 enabled. The online copy is close to 12.7 MB before compression, so the first visit can take a few seconds.

| Address under the project site | Result |
| --- | --- |
| [Project root](https://rishabhrathi-dev.github.io/ActionFigure/) or [index.html](https://rishabhrathi-dev.github.io/ActionFigure/index.html) | Loads the editor directly. |
| [ActionFigure.html](https://rishabhrathi-dev.github.io/ActionFigure/ActionFigure.html) | Returns to the project root. |
| [studio/](https://rishabhrathi-dev.github.io/ActionFigure/studio/) or [apps/studio/](https://rishabhrathi-dev.github.io/ActionFigure/apps/studio/) | Returns to the project root. Both directory index files work too. |
| Unknown path | A 404 page links back to Studio from any depth. |

The three small redirect files preserve the query string and fragment. They replace the current history entry so Back returns to the previous page. Your work stays local. Save a project or motion before refreshing and use **Open** to restore it.

## Release a change

Push source changes to `main`. The [Publish WASM Studio workflow](https://github.com/RishabhRathi-Dev/ActionFigure/actions/workflows/pages.yml) runs on every push to public `main` and supports **Run workflow** on that branch. Git ignores the generated editor and both local launchers. The workflow never commits build output.

1. The Ubuntu runner installs Node 24 and the locked npm dependencies. It checks the [WASI SDK 27 Linux x86-64 archive](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-27) against a pinned SHA-256 digest before extracting it.
2. `npm run build` compiles the C++ solver, checks that the WASM module has no host imports, verifies the pose model and embeds the solver, assets and source commit ID in the editor.
3. `npm test` exercises all six rigs with and without props. Chrome tests the offline editor, the staged Pages site, video capture, routes and the downloadable HTML. A failed build or test prevents deployment.
4. A separate deployment job publishes only the tested editor, three redirects and a 404 page. It checks the public HTML against the SHA-256 digest of the tested editor, retrying while the site updates.

To check a release from a matching Git checkout with Chrome and Node 24 installed, run `npm ci --ignore-scripts` and `npm run test:pages:live`. This checks the public revision against `git rev-parse HEAD`, simulates the bundled jump, downloads Studio and exercises the routes. It needs no local compiler or generated editor.

Keep **Settings → Pages → Build and deployment → Source** set to **GitHub Actions**. A branch source may also run Jekyll against design documents and replace the intended site. For another repository, enable [GitHub Actions as the Pages source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and update the production test address in `scripts/pages-base.mjs` and `tests/pages.mjs`.

## Stage and test locally

For a local build, follow the [Studio toolchain setup](../README.md#rebuild-studio) and install desktop Chrome.

```sh
npm ci --ignore-scripts
npm run build
npm run test:pages
```

The test checks staging, all six rig buttons, direct loads, refresh, Back, query strings, fragments and recovery from a missing page. It opens Help, tracks a local jump, solves the landing, exports GLB and reopens a saved motion. During capture it allows a single document request and blocks additional HTTP requests from Studio.

After building, run `npm run build:pages` for staging alone. It writes `dist/pages/` and rejects unexpected entries in that directory, including local recordings. The site root holds the editor itself. Local builds generate two offline launchers at `index.html` and `apps/studio/index.html` pointing to `ActionFigure.html`.

The default local base is `/ActionFigure/`. In PowerShell use the following to test a renamed project, a domain root and then the original address.

```powershell
$env:PAGES_BASE_PATH = '/Another-Project'
npm run test:pages
$env:PAGES_BASE_PATH = '/'
npm run test:pages
Remove-Item Env:PAGES_BASE_PATH
npm run test:pages
```

## Troubleshooting

- **404 at the project root** — check the exact project path, the source setting and the latest deployment status. Allow time for the site to update after a release.
- **An earlier version still opens** — check that the workflow for the expected commit finished successfully. Reload with the browser cache disabled or download the new offline copy.
- **Simulation unavailable** — verify WebGL 2 and WebAssembly support. An additional hosting policy can block blob workers or WebAssembly compilation. Studio ships with its own content security policy.
- **Hosting limits** — [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) include a 1 GB published site and a soft bandwidth allowance of 100 GB per month. Compression and caching affect transfer.
