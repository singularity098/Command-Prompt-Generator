# CLAUDE.md

Guidance for Claude (and other contributors) working on **Command Prompt Generator**: a browser-based visual builder for shell prompts (bash, zsh, fish, PowerShell). Live at https://singularity098.github.io/command-prompt-generator/.

**Keep this file current.** When a change adds a convention, a compatibility promise, a gotcha or a workflow step, update this file in the same commit. Also keep `README.md` (user-facing features) and `docs/DESIGN.md` (requirement mapping and shell notes) in sync with behavior changes.

## Hard constraints

- **No dependencies, no build step.** Plain HTML/CSS/JS. No npm packages, CDNs, web fonts or network requests at runtime.
- **Must work from `file://`.** Scripts are classic `<script>` tags sharing a global `PG` namespace, not ES modules (modules don't load over `file://`). Load order in `index.html` matters: `version → color → fields → generate → importer → tools → presets → app`.
- **Desktop and mobile.** Drag and drop uses Pointer Events (tap to add, long-press to drag on touch). Check phone width for horizontal overflow after layout changes.
- **Dark theme only in the UI.** The header has no theme toggle (owner, 2026-12-22) and a `theme` saved by older versions is ignored. The light styles (`data-theme="light"`) are still in the CSS but nothing switches to them. Colors are CSS variables in `css/style.css`.
- `REQUIREMENTS.md` is the owner's original requirements file. Don't edit it.

## Layout

```
index.html        page shell (header, palette, editor, preview, inspector, output, modals)
manifest.webmanifest  PWA manifest (relative start_url/scope for the Pages subpath)
sw.js             service worker: precache APP_FILES, network first with cache fallback
icons/            app icons; icon.svg and icon-maskable.svg are the masters, PNGs are rendered from them
css/style.css     all styles
js/color.js       color math: HSL/OKLab, hue/saturation/brightness, gradients, 256/16-color quantization
js/fields.js      element model (PG.model), field catalogue + preview samples, palette, symbols, strftime
js/generate.js    shell code generators (PG.gen.generate(shell, left, mode, right))
js/importer.js    PS1/PROMPT/snippet parser (PG.importer.importPrompt)
js/tools.js       hue/saturation/brightness adjust + gradient tools, gradient presets
js/presets.js     built-in presets (build() returns a list or { left, right })
js/app.js         UI: state, undo/redo, rendering, drag and drop, inspector, import/export
tests/load.js     loads the browser scripts into Node
tests/run.js      the test suite
docs/DESIGN.md    design doc and requirement mapping
docs/logo/        README logo lockups (dark and light)
.github/workflows test.yml (CI) and pages.yml (deploy)
```

Element model: `{ id, kind: 'text'|'field'|'newline', text?, field?, props?, fg, bg, bold, dim, italic, underline, blink, reverse, strike }`. Right prompts are single-line (no newlines).

## Commands

```
node tests/run.js                              # full suite; skips shells that aren't installed
PWSH=/path/to/pwsh node tests/run.js           # include PowerShell when it isn't on PATH
```

Tests need bash, zsh and fish (and ideally PowerShell) installed: the cross-shell tests source the generated code in each real shell and require **byte-identical** left and right output for every preset plus a stress prompt, in all three color modes. In a fresh container: `apt-get install -y zsh fish`. PowerShell can be fetched as the official Linux tarball from the PowerShell GitHub releases page and pointed to with `PWSH=`.

For UI changes, also drive the page with the preinstalled Playwright/Chromium (open `file:///.../index.html`), check for page errors, and take a screenshot. **Write scratch screenshots outside the repo**; `/*.png` at the repo root is git-ignored for this reason. README screenshots live in `docs/screenshots/`.

## Shell generator rules (hard-won; don't regress)

- **Every element starts with a full SGR reset** (`0;...`) whenever its look changes, so styles never leak between elements.
- **Bash text escaping inside `PS1='...'`:** `\` → `\\\\`, `$` → `\\$`, `` ` `` → ``\\` ``, `'` → `'\''`. Prompt decoding runs first, then expansion; verified with `${PS1@P}`.
- **Bash non-printing sequences** go in `\[ \]`. Dynamic fields are small generated functions `__pg_fN() { ...; }` called as `$(__pg_fN)`, so their arguments use normal shell quoting instead of PS1 decoding.
- **The bash snippet ends with `export -n PS1`.** Without it, an older `export PS1` leaks the prompt into `su` and child shells, which lack the `__pg_*` functions (`__pg_f1: command not found`).
- **`PROMPT_COMMAND`** may be a string or an array and often ends in `;`: join with a newline, never `;`. `__pg_save_status` and `__pg_timer_reset` are checked for separately, because people re-source `~/.bashrc` after changing the prompt. It is un-exported too, for the same reason as `PS1`.
- **The DEBUG trap passes `"$_"`** to `__pg_timer_start`, otherwise the user's `$_` is lost after every command.
- **Zsh:** `PROMPT=$'...'` with `PROMPT_SUBST`. Text is escaped for `$'...'` and for prompt expansion (`%` → `%%`). zsh re-expands `%` in `$(...)` output, so every generated zsh function doubles `%` in its output. The snippet ends with `typeset -g +x PROMPT RPROMPT` (the zsh version of `export -n PS1`; `-g` because plugin managers source files inside functions).
- **Exit status:** bash/zsh save `$?` in `__pg_save_status`, which runs first (prepended to `PROMPT_COMMAND`, string or array form; or `precmd_functions`). fish and PowerShell read `$status` / `$?` on the first line of the prompt function.
- **Duration:** bash uses a DEBUG trap + `$EPOCHREALTIME` (`__pg_timer_start` / `__pg_save_status` / `__pg_timer_reset` at the end of `PROMPT_COMMAND`); zsh uses `preexec`/`precmd`; fish uses `$CMD_DURATION`; PowerShell uses history timestamps. The JS `fmtDuration` must match the shells' `__pg_fmt_dur` exactly (tested).
- **Reset a background before a newline** (`hasBg()` in every generator). Terminals fill new lines with the current background when they scroll.
- **`~` stands for `$HOME` only as a whole path component** (`/home/al` is not a prefix of `/home/alice`), in every shell.
- **A user-typed value must never break the file.** Blank commands become a no-op, `strftime` formats are escaped (`bashFmt`, `zshFmt`), environment variable names can't start with a digit, and PowerShell strings also double curly quotes (`‘ ’` count as `'` there).
- **Command field when the program is missing:** fish prints "Unknown command" even with stderr redirected, so it checks `type -q` first; in PowerShell an error inside `prompt` falls back to `PS>`, so it is wrapped in `try`.
- **PowerShell keeps `$LASTEXITCODE`:** the prompt's own programs (git, id) change it, so it is saved and put back.
- **fish duration:** `$CMD_DURATION` survives an empty Enter, so `fish_postexec` / `fish_prompt` event handlers mark it stale. Redraws of the same prompt must keep it.
- **Right prompt:** native in zsh (`RPROMPT`) and fish (`fish_right_prompt`). Bash and PowerShell emulate it: save cursor, move to column, print, restore (`ESC 7`, `ESC [nG`, `ESC 8`), placed at the start of the last line. PowerShell takes the console width, then `$env:COLUMNS`, then 80; on CI the console is 80 columns. Emoji and CJK take two columns, so wide characters in the fixed text are counted again (`wideChars()`).

## Compatibility promises

- **Snippets round-trip.** Every generated snippet has a `# command-prompt-generator-design: {...}` JSON comment, and Import restores it exactly. Import also accepts the old tags `command-prompt-gen-design:` and `prompt-generator-design:`.
- **Older bash/zsh snippets without the design line** are rebuilt from their `__pg_fN` helper bodies. If you change a helper's shape in `generate.js`, update `handleGenerated` in `importer.js`. The round-trip tests regenerate byte-identical code from the imported elements.
- **Keep the `__pg_` prefix** and the helper names (`__pg_git`, `__pg_exit_sgr`, `__pg_exit_text`, `__pg_duration`, ...) stable, since installed snippets depend on them.
- **Saved browser work:** `localStorage` key `command-prompt-generator:v1`. The older keys `command-prompt-gen:v1` and `prompt-generator:v1` are still read. Share links encode the design in `#p=...`.
- **Snippet markers:** `# >>> command-prompt-generator (<shell>) >>>` … `# <<< ... <<<`.

## Installable app (PWA)

- **When you add a file the page loads** (script, stylesheet, icon), add it to `APP_FILES` in `sw.js` **and** to the `cp -r` list in `.github/workflows/pages.yml`. The PWA tests in `tests/run.js` fail if either is missing.
- The service worker is network first, so deploys show up without bumping anything. Bump `CACHE` in `sw.js` only when changing the caching strategy itself (old caches are deleted on activate; only ones starting with `CACHE_PREFIX`, because all of the owner's Pages projects share one origin).
- The service worker is registered only over http(s) (`setupPwa()` in `app.js`), so `file://` keeps working. Keep it that way.
- No in-page **Install** button (owner, 2026-12-22): people install through their browser. Don't call `preventDefault()` on `beforeinstallprompt`, so browsers can offer their own install UI. The header has no GitHub link either; the source link is in the About dialog.
- Icons: edit the SVG masters, then re-render the PNGs (192, 512, maskable 512 and the 180 `apple-touch-icon`) with Playwright/Chromium and commit them. There is no build step.
- **Logo:** the icon is a pixel chevron plus cursor (violet to cyan) on `#161a24`; the same artwork is inlined as the header `.brand-mark` and, with square pixels, as the favicon data URI in `index.html`. The header wordmark (`.brand-name`) is "Command Prompt" in Space Grotesk Bold over "GENERATOR" in JetBrains Mono Medium, both OFL, **outlined to SVG paths** so no web font is loaded. Its colors come from `--text` and `--accent`. To change the lettering, re-outline it (for example fontTools + HarfBuzz) rather than switching to a `<text>` element or a font file. The README header uses `docs/logo/logo-dark.svg` and `logo-light.svg` (mark plus wordmark, colors hard-coded from the two themes, chosen with `<picture>`); regenerate them from `index.html` when the logo changes.
- To check installability, serve the site over HTTP from a subfolder, open it in Chromium, and use CDP `Page.getInstallabilityErrors` (should be `[]`); then `context.setOffline(true)` and reload.

## UI behaviors worth knowing

- Hue, saturation and brightness sliders share one snapshot taken on the first move. They're relative, combine in any order, and 0/0/0 or Reset restores the original colors. Any other edit or selection change drops the snapshot.
- Keyboard shortcuts skip text inputs. Undo/redo still work while a slider, checkbox or button has focus, but editor keys (arrows, Delete) do not.
- The terminal preview follows the shell's default colors until the user picks their own: near-black, or classic Windows PowerShell blue `#012456`/`#eeedf0` for PowerShell.
- **Data from outside** (share links, saved work, design lines) goes through `M.fromData()`, and settings through the `read*()` helpers in `app.js`. Never put such a value into the page or `innerHTML` without them: a share link could otherwise run script.
- A share link is loaded as an ordinary edit (`openShareLink()`), also when it is opened in a tab that already shows the app, so Undo brings back the visitor's own prompt.
- An Undo toast disappears as soon as anything else is edited or undone, because it would undo the wrong thing.
- Import accepts pasted text or `.txt`/`.env` files up to 1 MB (extension checked in code). Download saves `prompt-<shell>.env`.
- A first visit (no saved work, no share link) starts with the **Void** preset, set by `DEFAULT_PRESET` in `app.js`. It is the owner's own prompt; keep it first in `js/presets.js` and don't restyle it.
- **Default** (header, and in the empty left editor) reloads `DEFAULT_PRESET` through `resetToDefault()`. It replaces the prompt only (not shell, color mode or terminal colors) and is a single undo step.
- Inspector for the exit code lists success colors first, then failure colors. Labels follow the pattern "Text color (success)".

## Workflow

- **Commit and push directly to `main`.** Don't create feature branches or open pull requests
  unless the owner asks for one.
- Claude Code setups (the web version especially) may create their own working branch for the
  session. Even then, don't use that branch: commit on `main` and push `main`
  (`git push origin HEAD:main`). Don't push the session branch.
- This is a solo project: branches and PRs add very little here and create unwanted overhead.
- Make the change, run `node tests/run.js` (plus a browser check for UI work), commit, push.
- CI (`test.yml`) runs the suite with bash, zsh, fish and PowerShell. `pages.yml` deploys `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/`, `icons/` and `LICENSE` to GitHub Pages after `test` passes for a push to `main`, or on manual dispatch. Keep its `event == 'push'` and repository checks: without them a fork's pull request from a branch called `main` would be deployed.
- After pushing, confirm CI (and the Pages deploy) went green.
- License: MIT.

## Version and build

(owner, 2026-12-23) The version is in `js/version.js`; About shows "Version 0.1.0 · Build N". The
build is the `pages.yml` run number (never rename the file: that restarts the count), stamped into
the published copy; anywhere else it's "Local build". No channels, downloads or update check:
visitors always get the latest. Never create a version tag or release without asking.

## Lunar Magma, About and the license

- Lunar Magma is the name the owner publishes this software under (owner, 2026-12-21). The About dialog (`#btn-about` in the footer) shows its logo inline in `index.html`, coloured by CSS; the README uses `docs/logo/lunar-magma-*.svg`.
