# Hosting Studio on GitHub Pages

Studio can run as a static project site. The [standalone editor](../ActionFigure.html) contains the WebAssembly solver, JavaScript worker, renderer, pose detector, model and notices. It creates workers from local blobs and loads the embedded WASM bytes directly. The current build needs no server process, separate WASM response or cross-origin isolation headers.

Hosting applies to the browser editor. Use the Windows package for the native Lab, Godot player and Blender add-on. Studio processes footage on the visitor’s device and saves files through the browser. Hosting does not add cloud storage or synchronization. Visitors still contact GitHub for the page itself. Download the standalone HTML for offline use.

## Stage and test locally

Use the repository checkout for these commands. To include changes to the source, [rebuild Studio](../README.md#rebuild-studio) first. Staging alone copies the current standalone file.

```sh
npm run build:pages
```

The output is **dist/pages/index.html**. It contains the editor itself. The checkout’s root index is a redirect that depends on a second file. The staging command refuses unexpected files in the destination. Keep local videos, build logs and saved motions outside the publication directory.

With the project’s Node dependencies and Chrome installed, run the hosted smoke test.

```sh
npm run test:pages
```

This stages the editor, checks the bytes against the standalone build and serves it under `/ActionFigure/` on a temporary loopback port. Chrome can fetch the initial page. The test rejects further HTTP requests from Studio while it searches Help, tracks a local jump, runs the physics worker, exports a GLB and reopens the saved recording. The server closes after the test.

## Before publishing

No repository setting, deployment workflow or public site is created by these commands. The expected default project address would be `https://rishabhrathi-dev.github.io/ActionFigure/`. A local smoke test cannot establish account eligibility, access permissions or live availability.

1. Check **Settings → Pages** and confirm the intended audience. [GitHub Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) depends on the account plan and repository visibility. A site built from private source can still be public. Confirm permission to distribute the embedded editor and dependencies.
2. If approved, use a [custom Pages workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) with GitHub Actions as the publishing source. Check out the intended revision, run `npm run build:pages` and upload only **dist/pages** as the Pages artifact. Keep publication manual until the release process is agreed.
3. Verify the deployed project URL in a fresh browser session. Open **Help**, search for **Video to rig** and use a local clip to check tracking, physics playback, export and reopening. The example videos are in the checkout and Windows package. They are excluded from the single-file site.
4. Monitor [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). The current editor is about 12.7 MB before compression. GitHub lists a 1 GB published site limit and a soft bandwidth limit of 100 GB per month. Compression and caching affect actual transfer.

If a deployment displays source text or a 404, verify the publishing source, project path and the lowercase top-level `index.html` inside the artifact. If the editor loads but simulation fails, check WebGL 2, WebAssembly support and whether an additional hosting policy blocks blob workers or WASM compilation. The shipped HTML includes its own content security policy.
