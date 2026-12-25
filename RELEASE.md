# Releases

The release workflow runs on pushes to `main` after the UI builds. Allow GitHub Actions to write repository contents, issues and pull requests. The workflow uses the built-in `GITHUB_TOKEN` to create version tags and GitHub releases. Deployment runs in a separate workflow.

Every push to `main` containing commits since the last release produces a release. Conventional commit messages select the version: `feat: ...` triggers a minor release, and a breaking change marked with `!` or a `BREAKING CHANGE:` footer triggers a major release. All other changes produce at least a patch release. The first release is version 1.0.0. Release notes list the included commit subjects and live in GitHub Releases alongside the tags; no changelog file or version commit is created, and the UI package version is not updated.

The repository currently has no commits. The workflow can run after it is committed and pushed to GitHub.
