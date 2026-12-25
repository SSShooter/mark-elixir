# VS Code Extension Publish Guide (Mark Elixir)

How to release a new version of the **Markdown MindMap (`mark-elixir`)** extension via the manually triggered GitHub Actions workflow.

The workflow (`.github/workflows/release.yml`) handles everything: build → publish to VS Code Marketplace & Open VSX → create tag + GitHub Release.

---

## Pre-requisites

- **VS Code Marketplace**: `vsce publish --oidc` uses OIDC Trusted Publishing; no Personal Access Token is required. The repository's GitHub Actions workflow must be trusted by the Marketplace publisher.
- **Open VSX**: the repository secret `OVSX_PAT` must be set to a valid Open VSX token with publish permission for the `MindElixir` namespace.
- Local `.vsce-token`, `.ovsx-token`, `.env` files must stay excluded from Git and from the packaged extension. They are not used by this workflow.

---

## Release Workflow

### 1. Update Version & Changelog
- Update `"version"` in [`package.json`](package.json) (e.g., `1.2.0`).
- Add a matching section to [`CHANGELOG.md`](CHANGELOG.md) using either:
  - `## 1.2.0 - YYYY-MM-DD`
  - `## [1.2.0] - YYYY-MM-DD`

  The workflow extracts this section as the release notes and fails if it is missing.

```markdown
## [1.2.0] - 2026-12-25
- Your release notes here.
```

- Ensure dependencies are installed:
  ```bash
  pnpm install
  ```

### 2. Verify Locally
Build and package the extension locally:

```bash
pnpm run build
```

This runs type checking (`tsc`), linting (`eslint`), bundles with `esbuild`, and produces `mark-elixir-<version>.vsix`.

Make sure the version tag does not already exist:

```bash
git ls-remote --tags origin "refs/tags/v<version>"
```

### 3. Commit & Push
```bash
git add package.json CHANGELOG.md
git commit -m "chore: release v<version>"
git push origin master
```

### 4. Trigger the Release Workflow
```bash
gh workflow run release.yml --ref master
```

Watch the run and confirm all steps succeed:

```bash
gh run list --workflow=release.yml --limit 1
gh run watch <run-id> --exit-status
```

The workflow performs, in order:

1. Reads `package.json` version and verifies tag `v<version>` does not exist.
2. Extracts the matching `CHANGELOG.md` section as release notes.
3. Packages the extension (`pnpm run build`).
4. Publishes to VS Code Marketplace via OIDC (`vsce publish --oidc`).
5. Publishes `mark-elixir-<version>.vsix` to Open VSX with `secrets.OVSX_PAT`.
6. Creates tag `v<version>` and a GitHub Release with the release notes and `.vsix` asset.

Publishing happens before tagging, so a failed publish never leaves a tag behind.

### 5. Verify the Release
```bash
gh release view v<version>
```

---

## Useful Links
- **VS Code Marketplace**: [MindElixir.mark-elixir](https://marketplace.visualstudio.com/items?itemName=MindElixir.mark-elixir)
- **Publisher Dashboard (VS Code)**: [Marketplace Publisher Hub](https://marketplace.visualstudio.com/manage/publishers/MindElixir/extensions/mark-elixir/hub)
- **Open VSX Registry**: [Open VSX Home](https://open-vsx.org/)
- **Publisher Namespace (Open VSX)**: [Open VSX Publisher Hub](https://open-vsx.org/manage)
- **Release Workflow**: [`.github/workflows/release.yml`](.github/workflows/release.yml)
