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

1. Checks that the name is free on npm. If it is not, asks for another one.
2. Checks your npm account, and shows a login link if you need it.
3. Publishes a minimal `0.0.0` package: `package.json`, `README.md` and `tutorial.svg`.
4. If npm asks for approval, shows you the link and waits. Nothing is published until you approve.

npm checks the first publish of a new name. Until it is released, which can take a few minutes, npm shows its own "Temporary Holding Version" page.

## Publish from GitHub Actions

After the reservation, the command offers to connect your GitHub repository:

1. Asks for the repository and the workflow filename.
2. Adds a [Trusted Publisher](https://docs.npmjs.com/trusted-publishers) on npm, so you need no npm token.
3. If you run it inside that repository, offers to create the workflow. An existing file is never changed.

Is the package already yours? Run the same command, and only this setup starts.

To answer in advance:

```bash
npx -y reservemyname heisenberg --repo walter/heisenberg --file publish.yml
```

Add `--yes` to accept every default and create the workflow without a question. You still approve each change on npm.

You can also add the Trusted Publisher by hand at `https://www.npmjs.com/package/<name>/access`, and start from [this workflow](https://github.com/honorens/reservemyname/blob/main/.github/workflows/publish.yml).

## Check names

See which names are free without publishing anything:

```bash
npx -y reservemyname --check heisenberg walter jesse
```

The exit code is `0` only if all of them are free. npm can still refuse a name that is too similar to another package.

## License

MIT
