# Publishing Helm to your personal GitHub

Nothing here has been pushed. Every command below is yours to run, from this folder, after the checks in the first section.

## Before the first push

1. Settled by the owner on 2026-11-02: the GitHub username is `mpmodrak`, the license is MIT with "MoDrak" as the holder, and no employer policy applies.
2. Check the history. Every commit here is authored as `MoDrak <mpmodrak@users.noreply.github.com>`, so no work address is in the history, and the earlier commits are named for the plugin's earlier names (Cuebar, Commandry). Push the history as it is, or publish one commit instead:

```sh
git checkout --orphan fresh
git add -A && git commit -m "Helm 0.6.0"
git branch -D main
git branch -m main
```

   Set `git config user.name` and `git config user.email` first if you want the single commit under another identity.
3. Read `README.md` once as a stranger would.

## Create the repository and push

With the GitHub CLI, signed in as the personal account (`gh auth status` should show it):

```sh
cd helm-obsidian
gh repo create mpmodrak/obsidian-helm --public --source=. --remote=origin --description "One omni search box for Obsidian, with Alfred-style customization" --push
```

Without the CLI: create an empty repository named `obsidian-helm` on github.com under your account, then:

```sh
git remote add origin https://github.com/mpmodrak/obsidian-helm.git
git branch -M main
git push -u origin main
```

Use `--private` instead of `--public` to start private. BRAT can install from a private repository only with a personal access token.

## Cut release 0.6.0

The release workflow is saved as `docs/release-workflow.yml` because the tool that prepared this folder cannot write into a `.github` folder. To switch it on, move it before the first push:

```sh
mkdir -p .github/workflows
mv docs/release-workflow.yml .github/workflows/release.yml
git add -A && git commit -m "Add release workflow"
```

It runs when a tag matching the manifest version is pushed. The tag has no leading `v`.

```sh
git tag 0.6.0
git push origin 0.6.0
```

It builds, checks the tag against `manifest.json`, and attaches `main.js`, `manifest.json` and `styles.css` to a GitHub release. If you would rather do it by hand: `gh release create 0.6.0 plugin/main.js manifest.json plugin/styles.css --title "Helm 0.6.0" --notes-file CHANGELOG.md`.

## Install it from the repository

BRAT, the Obsidian beta installer: install BRAT, choose Add beta plugin, and paste `mpmodrak/obsidian-helm`. By hand: copy `plugin/main.js`, `manifest.json` and `plugin/styles.css` into `<vault>/.obsidian/plugins/helm/`.

## Later releases

1. Change the version in `plugin/manifest.json`, `package.json` and `versions.json` (add a line for the new version).
2. Add a section to `CHANGELOG.md`.
3. `npm test`, then commit, tag with the bare version number and push the tag.

## Listing it in Obsidian's community plugins (optional)

That is a separate review run by Obsidian: you submit a pull request to their `obsidian-releases` repository. The requirements and review rules change, so read the current "Submit your plugin" page in the Obsidian developer docs first. This folder already has the files that process asks for: a root `manifest.json`, `versions.json`, a `README.md`, a `LICENSE` and a tagged release with `main.js`. Not checked against the current rules: the plugin name, the description wording and the `isDesktopOnly` flag.

## What is in the repository

| Path | What it is |
| --- | --- |
| `src/` | Source, five files joined in order by `build.sh` |
| `plugin/` | The built `main.js`, `styles.css` and `manifest.json` that Obsidian loads |
| `manifest.json`, `versions.json` | Read by BRAT and the community directory |
| `harness/` | 292 checks run against a mocked Obsidian in headless Chromium |
| `docs/screenshots/` | The images the README shows |
| `docs/release-workflow.yml` | Builds and attaches the release files when a version tag is pushed. Move it to `.github/workflows/release.yml` to switch it on |
