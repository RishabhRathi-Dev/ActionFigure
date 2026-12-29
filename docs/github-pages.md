# Hosting Studio on GitHub Pages

Studio can run as a static project site. The [standalone editor](../ActionFigure.html) contains the WebAssembly solver, JavaScript worker, renderer, pose detector, model and notices. It creates workers from local blobs and loads the embedded WASM bytes directly. The current build needs no server process, separate WASM response or cross-origin isolation headers.

Hosting applies to the browser editor. Use the Windows package for the native Lab, Godot player and Blender add-on. Studio processes footage on the visitor’s device and saves files through the browser. Hosting does not add cloud storage or synchronization. Visitors still contact GitHub for the page itself. Download the standalone HTML for offline use.

## Public address and routing

[Open Studio](https://rishabhrathi-dev.github.io/ActionFigure/) in Chrome or Edge with WebGL 2 enabled. For an offline copy, download the standalone HTML from the checkout. The online copy is close to 12.7 MB before compression, so the first visit can take a few seconds.

| Address under the project site | Result |
| --- | --- |
| [Project root](https://rishabhrathi-dev.github.io/ActionFigure/) or [index.html](https://rishabhrathi-dev.github.io/ActionFigure/index.html) | Loads the editor directly. |
| [ActionFigure.html](https://rishabhrathi-dev.github.io/ActionFigure/ActionFigure.html) | Returns to the project root. |
| [studio/](https://rishabhrathi-dev.github.io/ActionFigure/studio/) or [apps/studio/](https://rishabhrathi-dev.github.io/ActionFigure/apps/studio/) | Returns to the project root. Both directory index files work too. |
| Unknown path | A 404 page links back to Studio from any depth. |

The three small redirect files preserve the query string and fragment. They replace the current history entry so Back returns to the previous page. The checkout's original launchers still work offline. Your work stays local. Save a project or motion before refreshing and use **Open** to restore it.

## Release a change

1. For source changes, [rebuild Studio](../README.md#rebuild-studio) and include the updated `ActionFigure.html` in the commit. This keeps hosted and offline releases in sync.
2. The [Publish WASM Studio workflow](https://github.com/RishabhRathi-Dev/ActionFigure/actions/workflows/pages.yml) runs on relevant pushes to public `main`. It also supports **Run workflow** on `main`. Changes to documentation alone do not trigger a release.
3. The build reads the configured Pages path, installs the locked test dependencies, stages the editor and runs Chrome against a temporary loopback server. Only a successful build can publish. The deployment job publishes only the editor, three redirects and a custom 404 page.
4. After deployment, run `npm run test:pages:live` from the matching checkout. This checks the public build against the local editor with line endings normalized, simulates the bundled jump and checks the live routes. It uses the production address and reads the example video locally.

Keep **Settings → Pages → Build and deployment → Source** set to **GitHub Actions**. A branch source may also run Jekyll against design documents and replace the intended site. For another repository, enable [GitHub Actions as the Pages source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and update the production test address in `scripts/pages-base.mjs` and `tests/pages.mjs`.

## Stage and test locally

From the source checkout, use Node.js 24 and desktop Chrome.

```sh
npm ci
npm run test:pages
```

The test checks staging, all six rig buttons, direct loads, refresh, Back, query strings, fragments and recovery from a missing page. It opens Help, tracks a local jump, solves the landing, exports GLB and reopens a saved motion. During capture it allows a single document request and blocks additional HTTP requests from Studio.

For staging alone, run `npm run build:pages`. The command writes `dist/pages/` and rejects unexpected entries in that directory, including local recordings. The site root holds the editor itself. The checkout’s root `index.html` is a separate offline launcher.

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
- **An earlier version still opens** — check that the rebuilt HTML is committed, then reload with the browser cache disabled.
- **Simulation unavailable** — verify WebGL 2 and WebAssembly support. An additional hosting policy can block blob workers or WebAssembly compilation. Studio ships with its own content security policy.
- **Hosting limits** — [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) include a 1 GB published site and a soft bandwidth allowance of 100 GB per month. Compression and caching affect transfer.
