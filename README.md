<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/reservemyname/tutorial.svg" alt="Reserve My Name" width="700">
</p>

Reserve an npm package name with one command.

```bash
npx -y reservemyname heisenberg
```

Or run it without a name, and it will ask for one:

```bash
npx -y reservemyname
```

## How it works

1. Checks that the name is free on npm.
2. Checks your npm account, and shows a login link if you need it.
3. Publishes a minimal `0.0.0` package: `package.json`, `README.md` and `tutorial.svg`.
4. If npm asks for approval, shows you the link and waits. Nothing is published until you approve.

npm checks the first publish of a new name. Until it is released, which can take a few minutes, npm shows its own "Temporary Holding Version" page.

## Publish from GitHub Actions

Open `https://www.npmjs.com/package/<name>/access` and add a Trusted Publisher:

| Field | Value |
| --- | --- |
| Publisher | GitHub Actions |
| Organization or user | your GitHub user |
| Repository | your GitHub repository |
| Workflow filename | `publish.yml` |
| Allowed actions | Allow `npm publish` |

Then add the workflow to your repository. You can start from [this one](https://github.com/honorens/reservemyname/blob/main/.github/workflows/publish.yml). It needs no npm token.

The package is always public and always goes to the npm registry. Requires Node.js 20 or newer.

## License

MIT
