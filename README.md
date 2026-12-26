# Sameko themes

The community themes of [Sameko Dev C++](https://github.com/QuangquyNguyenvo/Sameko-Dev-CPP). In the app, they are what the **Theme Marketplace** opens with.

## Share a theme

1. In the Theme Marketplace, press **Share a theme**, pick one you made and save the file.
2. [Send it in](../../issues/new?template=submit-theme.yml): drop the file into the form.

A program checks the file first and answers in the issue. Then a person looks at the theme, and once they approve it, everyone has it in the app.

To change a theme of yours that is already here, send the new file under the same name from the same GitHub account. To have it taken down, [say so](../../issues/new?template=report-theme.yml).

## What a theme can hold

Colours, numbers, a name, an author, a short description, one to three tags from a fixed list, and up to two still pictures (WebP). No code, no links, no fonts, and no address of any other computer.

A theme is never passed on as it came. The check builds a new one from the values it recognises and refuses the file if anything is left over. It runs when a theme is shared, when it is sent in, before the site is published, and again in every app that installs it. The rules are in [`tools/gate/theme-package.js`](tools/gate/theme-package.js), which is the app's own file.

## For the maintainer

### Once, when this repository is made

1. **Settings → General → Features → Pull requests**: *Collaborators only*. A stranger's pull request could change the check itself, and themes only need the form.
2. **Settings → Pages → Source**: GitHub Actions.
3. **Settings → Actions → General → Workflow permissions**: tick *Allow GitHub Actions to create and approve pull requests*. Leave the rest on *Read repository contents*.
4. **Issues → Labels**: add `theme` and `report`.
5. **Settings → Rules**: for `main`, require a pull request before merging, with yourself on the bypass list. Do not require the *Check* workflow there: it does not run on the pull requests a workflow opens, and those were checked already.
6. **Actions → Publish → Run workflow**. The site's address must be the one the app reads, `THEME_STORE` in its `app/shared/constants.js`.
7. Send in a theme of your own with the form and approve it, to see every step work once.

### Approving a theme

Each theme that passes the check becomes a pull request by *github-actions*, with pictures of it. Merge no others, apart from your own. The check has settled that it is safe; what is left to judge is written there: the picture, the name, the looks. **Merging publishes it**: the app shows it within about ten minutes. **Closing refuses it**; say why in the issue.

If the person sends another file while you are looking, the pull request closes and a new one opens, so what you merge is what you saw.

### Taking a theme down

Delete its folder in `themes/`. The app stops showing it the next time somebody opens the page. Whoever installed it keeps their copy.

### Working on it

```
node tools/check.js             # every theme again; --write draws the previews anew
node tools/build.js <folder>    # the site
node tools/submission.js <file> # add a theme of our own from a shared file
```

Everything outside `themes/` is written in the app's repository, in `theme-store/`, and brought here with its `node scripts/export-theme-store.js <this folder>`. Do that after a change to the check, to the theme colours or to the backgrounds that come with the app.
