---
name: verify-tsbird
description: Drive the real tsbird Chrome extension in a private headless Chromium and capture proof. Use after changing anything under entrypoints/, lib/ or assets/, when asked to verify, reproduce or screenshot behaviour of tsbird (translation on web pages, toolbar, card, word marks, popup, side panel, review, dictionary, video captions), or before saying that a UI change works.
---

# Verify tsbird

tsbird is a Chrome extension. Its users touch it in web pages (content script), in the popup and side panel, and on the review page. The interface is in Traditional Chinese, and accessible names are the stable handles.

`scripts/tsbird.ts` builds this checkout into a temporary folder, loads it in its own Chromium with an empty profile, and keeps it running while you drive it with Playwright code. Run all commands from the repo root.

```sh
T=.claude/skills/verify-tsbird/scripts/tsbird.ts
$T launch my-check                     # build, start, wait until usable, run doctor
$T feature my-check look-up-word       # run every step of features/look-up-word.md
$T run my-check <<'JS'                 # or drive it yourself
await article.locator('#word').dblclick();
await toolbar.getByRole('button', { name: '翻譯', exact: true }).click();
await article.getByRole('button', { name: '進行', exact: true }).waitFor();
return shot(article, 'conduct');
JS
$T stop my-check                       # always, also after a failure
```

Shell variables do not last between tool calls, so set `T` in each one.

## Launch

- Needs Node 22.18 or newer, `pnpm install`, and once `pnpm exec playwright install chromium`.
- `launch <run>` takes about 5 seconds. Choose a run name that says what you check. It is ready when it prints `ready.` and all four doctor lines say `ok`.
- The first launch in a new checkout downloads 116 MB of translation files. Run `pnpm assets` before it, since other launches wait at most a minute for the build.
- The dictionary starts empty. `await save('#word')` adds a word the way a reader does.
- The network is off, so nothing can be sent anywhere. `launch <run> --online` turns it on for a real website. Ask the user first if the page needs an account.
- A run closes itself after an hour without commands.

Every run has its own build, profile and ports, so runs can go side by side. Each uses 1 to 2 GB once the model is loaded, so keep it to three at a time. Never drive a run that you did not launch. Nothing here touches the user's Chrome or `.output`, which the user may have loaded there.

## Doctor

`$T doctor <run>` changes nothing. It checks that the process is this run's, that it belongs to this checkout, that the build matches the source as it is now, and that the service worker, the fixture page and the content script answer. Run it first when anything looks off. After an edit, `build matches source` fails: stop and launch again.

## Drive

The code is the body of an async function. Return or `console.log` what you want to see. These names are in scope:

| Name | What it is |
| --- | --- |
| `article` | Playwright page with `e2e/article.html`. `#word` conduct, `#second` meticulous, `#third` reluctant, `#inflection` ran, `#unknown` agentic, `#linked` library, `#sentence`, `#input`, `#editor`, `#chinese`, `#corner` |
| `toolbar`, `card` | Locators on `article`: the group `tsbird` and the dialog `翻譯` |
| `save(selector)` | Alt-clicks a word on `article` and presses 加入字典 |
| `popup(page)` | Opens the popup as it would appear over `page` |
| `open(file, size?)` | Opens an extension page: `review.html#review`, `#dictionary`, `#settings`, or `sidepanel.html` |
| `video(name)` | Opens a stand-in `'YouTube'` or `'Netflix'` player with an English caption |
| `shot(page, name)` | Writes a screenshot to the evidence folder and returns its path |
| `words()`, `reviews()`, `storage()` | Read the database and `chrome.storage.local`, for side effects |
| `spoken(page)` | What would have been read aloud. Runs make no sound |
| `state` | An object that lasts between `run` calls. Pages last too |
| `context`, `worker()`, `articleUrl`, `evidence`, `assert`, `sleep` | Playwright context, service worker, address, evidence folder, `node:assert/strict`, wait in ms |

Wait for the text or element that you expect. Playwright waits up to 10 seconds by itself. A script stops being waited for after 90 seconds, but it keeps running, so stop the run after that.

Read [features/README.md](features/README.md), then the file of the feature you changed. For a new behaviour, add a step to that file and run it with `feature`.

## Evidence

Everything goes to `.cache/verify/<run>/`, which git ignores. `transcript.md` records every script with its output, and failures add a screenshot of each open page. Launching with the same name later adds to the same folder, so use a new name for a new proof.

- Use the path a reader uses: click, select, type. Do not write to `chrome.storage` or the database to reach the state you are proving.
- Capture the action and its result, and look at the screenshots. An assertion does not see a card that covers its own word.
- Check the side effect too: `words()` after saving, `reviews()` after grading, `storage()` after a setting.
- The dictionary and the model are the real ones. Only the video players are stand-ins.
- Say which entry points you did not drive, and why.

`pnpm e2e` is the regression suite. It also covers damaged files, the Claude engine against a fake server, fullscreen, the reload of the extension, and that nothing is sent over the network. It writes `.output`, so tell the user before you run it: they may have that folder loaded in Chrome.

## Cleanup

`$T stop <run>` ends only the process that this run started, and deletes its build and profile. It keeps the evidence and prints where it is. Run it after a failure too. If a launch was killed, `stop` still cleans up, and the next launch says which lock file to delete if one is left.
