# tsbird verification map

This folder is the maintained source for checking what a reader of tsbird sees. Read this index, then use the file of the feature as the recipe. [SKILL.md](../SKILL.md) explains the commands.

## Baseline preconditions

- `launch <run>` with a new name, and every doctor line is `ok`.
- The dictionary is empty and all settings are the defaults.
- `article` shows `e2e/article.html` with nothing selected.

## Driving conventions

- Each file starts from the baseline. Its steps run in order and build on each other, so use one run per file.
- `tsbird.ts feature <run> <name>` runs the `js` block of every step. Keep one block per step, after a bullet that starts with a bold name.
- Use roles and accessible names. Add `exact: true` where one name contains another.
- To check all files, launch one run per file and keep it to three at a time.

## Proof and skip reporting

- Every step ends with a screenshot, a check of stored data, or both.
- Name the feature ID and the entry point with each artifact.
- Report an entry point that cannot be driven, with the reason. Another entry point does not prove it.
- If a step fails because the product changed on purpose, change the step. Never loosen it to make it pass.

## Feature entry contract

Each file has an H1, one paragraph, and exactly four H2 sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with tsbird.ts`, and `Gotchas`. The driving section starts with `Preconditions:`.

## Features

- [Look up a word or sentence](./look-up-word.md): toolbar, inline translation, card, Alt-click, keyboard, speech, saving.
- [Translate a page](./translate-page.md): the whole page from the popup, later text, one paragraph.
- [See saved words on every page](./word-marks.md): marks, inflections, 我學會了, the switch.
- [Review words](./review.md): quiz, flashcards, grades, the empty state.
- [Manage the dictionary](./dictionary.md): search, filter, edit, delete and undo, CSV, side panel.
- [Read video captions](./subtitles.md): clicking a word, Chinese captions, size, position.

## Not mapped yet

`pnpm e2e` covers these. Give one a file here when you change it.

- Style settings for marks and page translations.
- Rules for which websites tsbird runs on.
- The translation engines: Chrome's own and Claude.
