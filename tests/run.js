#!/usr/bin/env node
/*
 * Test suite. Run with: node tests/run.js
 *
 * - Unit tests for color math, gradients, the preview's date formats and the importer.
 * - Cross-shell tests: every preset (plus a stress prompt) is generated for bash, zsh and fish,
 *   executed in the real shells, and the rendered prompts must be byte-identical.
 *   Shells that are not installed are skipped.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const PG = require('./load.js');
const M = PG.model;

let passed = 0, failed = 0, skipped = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n    ' + String(e.message).split('\n').join('\n    ')); }
}
function has(cmd) { return spawnSync('sh', ['-c', 'command -v ' + cmd], { encoding: 'utf8' }).status === 0; }

console.log('color');
test('hue shift: blue moves toward green, yellow toward red', () => {
  assert.strictEqual(PG.color.shiftHue('#0000ff', -60), '#00ffff');
  assert.strictEqual(PG.color.shiftHue('#ffff00', -30), '#ff8000');
});
test('saturation: -100 is gray, +100 is fully saturated, 0 is unchanged, grays stay gray', () => {
  const C = PG.color, hsl = (h) => C.rgbToHsl(C.hexToRgb(h));
  assert.strictEqual(hsl(C.adjustSaturation('#3b82f6', -100))[1], 0);
  assert.ok(hsl(C.adjustSaturation('#3b82f6', 100))[1] > 0.99);
  assert.strictEqual(C.adjustSaturation('#3b82f6', 0), '#3b82f6');
  assert.strictEqual(C.adjustSaturation('#808080', 100), '#808080');
  const half = hsl(C.adjustSaturation('#3b82f6', -50))[1], orig = hsl('#3b82f6')[1];
  assert.ok(Math.abs(half - orig / 2) < 0.01, 'half: ' + half);
  assert.ok(Math.abs(hsl(C.adjustSaturation('#3b82f6', -50))[0] - hsl('#3b82f6')[0]) < 1, 'hue kept');
});
test('hue and saturation combine from one snapshot and return to the original at 0/0', () => {
  const els = [M.make('text', { text: 'a', fg: '#3b82f6', bg: '#facc15' }), M.make('field', { field: 'exit', fg: '#22c55e', props: { failFg: '#ef4444' } })];
  const snap = PG.tools.snapshot(els);
  PG.tools.applyAdjust(els, snap, -60, -100, { fg: true, bg: false });
  assert.strictEqual(PG.color.rgbToHsl(PG.color.hexToRgb(els[0].fg))[1], 0);
  assert.strictEqual(els[0].bg, '#facc15', 'background layer was off');
  assert.strictEqual(PG.color.rgbToHsl(PG.color.hexToRgb(els[1].props.failFg))[1], 0, 'exit failure color too');
  PG.tools.applyAdjust(els, snap, 0, 0, { fg: true, bg: true });
  assert.deepStrictEqual([els[0].fg, els[0].bg, els[1].fg, els[1].props.failFg], ['#3b82f6', '#facc15', '#22c55e', '#ef4444']);
});
test('brightness: -100 is black, +100 is white, 0 is unchanged, hue is kept', () => {
  const C = PG.color, hsl = (h) => C.rgbToHsl(C.hexToRgb(h));
  assert.strictEqual(C.adjustBrightness('#3b82f6', -100), '#000000');
  assert.strictEqual(C.adjustBrightness('#3b82f6', 100), '#ffffff');
  assert.strictEqual(C.adjustBrightness('#3b82f6', 0), '#3b82f6');
  const dark = C.adjustBrightness('#3b82f6', -40);
  assert.ok(hsl(dark)[2] < hsl('#3b82f6')[2] && Math.abs(hsl(dark)[0] - hsl('#3b82f6')[0]) < 1.5, dark);
  assert.ok(hsl(C.adjustBrightness('#808080', 50))[2] > 0.7, 'grays brighten too');
});
test('all three sliders combine and return to the original at 0/0/0', () => {
  const els = [M.make('text', { text: 'a', fg: '#3b82f6', bg: '#facc15' })];
  const snap = PG.tools.snapshot(els);
  PG.tools.applyAdjust(els, snap, 45, -30, { fg: true, bg: true }, 60);
  assert.notStrictEqual(els[0].fg, '#3b82f6');
  PG.tools.applyAdjust(els, snap, 0, 0, { fg: true, bg: true }, 0);
  assert.deepStrictEqual([els[0].fg, els[0].bg], ['#3b82f6', '#facc15']);
});
test('16 gradient presets with unique names and valid colors', () => {
  const g = PG.tools.GRADIENTS;
  assert.strictEqual(g.length, 16);
  assert.strictEqual(new Set(g.map((x) => x.name)).size, 16);
  g.forEach((x) => { assert.ok(x.stops.length >= 2, x.name); x.stops.forEach((c) => assert.ok(PG.color.hexToRgb(c), x.name + ' ' + c)); });
});
test('gradient hits its end stops', () => {
  const els = [M.make('text', { text: 'a' }), M.make('text', { text: 'bb' }), M.make('text', { text: 'c' })];
  PG.tools.applyGradient(els, ['#ff0000', '#0000ff'], { layer: 'fg' });
  assert.strictEqual(els[0].fg, '#ff0000');
  assert.strictEqual(els[2].fg, '#0000ff');
  assert.notStrictEqual(els[1].fg, els[0].fg);
});
test('gradient skips newlines and can target backgrounds', () => {
  const els = [M.make('text', { text: 'a' }), M.make('newline'), M.make('text', { text: 'b' })];
  PG.tools.applyGradient(els, ['#000000', '#ffffff'], { layer: 'bg', by: 'elements' });
  assert.strictEqual(els[0].bg, '#000000');
  assert.strictEqual(els[1].bg, null);
  assert.strictEqual(els[2].bg, '#ffffff');
});
test('256/16 color quantization', () => {
  assert.strictEqual(PG.color.nearest256('#ff0000'), 196);
  assert.strictEqual(PG.color.colorSgr('#f14c4c', 'fg', '16').join(';'), '91');
  assert.strictEqual(PG.color.colorSgr('#102030', 'bg', 'truecolor').join(';'), '48;2;16;32;48');
});

console.log('preview');
test('strftime matches the shells: flags, day of year across daylight saving, ISO weeks', () => {
  const d = new Date(2027, 0, 3, 9, 5, 7); // a Sunday in ISO week 53 of 2026
  assert.strictEqual(M.strftime('%-I|%_I|%-d|%0e|%^a|%j|%V|%G|%U|%W|%C|%X|%q', d), '9| 9|3|03|SUN|003|53|2026|01|00|20|09:05:07|%q');
  const node = (tz) => execFileSync(process.execPath, ['-e', 'const M = require(process.argv[1]).model; console.log(M.strftime("%j", new Date(2026, 5, 1, 0, 30)))', path.join(__dirname, 'load.js')],
    { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' }).trim();
  assert.deepStrictEqual([node('America/New_York'), node('UTC')], ['152', '152']);
});
test('designs from outside are cleaned: no unknown fields, no markup in colors, right types', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const els = M.fromData([
    { kind: 'field', field: 'exit', fg: evil, props: { tpl: 5, hideOk: 1, failFg: evil, failBg: null, extra: 1 } },
    { kind: 'field', field: 'constructor' }, { kind: 'text', text: 7, bold: 'yes' }, { kind: 'text', text: {} }, { kind: 'script' }, null,
    { kind: 'field', field: 'time', props: { fmt: ['x'] } }, { kind: 'field', field: 'cwdTrim', props: { depth: evil } }
  ]);
  assert.ok(!JSON.stringify(els).includes('<img'));
  assert.deepStrictEqual(els.map((e) => e.field || e.kind), ['exit', 'text', 'text', 'time', 'cwdTrim']);
  assert.deepStrictEqual(els[0].props, { tpl: '5', hideOk: true, failFg: null, failBg: null });
  assert.deepStrictEqual([els[1].text, els[1].bold, els[2].text, els[3].props.fmt, els[4].props.depth], ['7', true, '', '%H:%M:%S', 2]);
  assert.deepStrictEqual(M.fromData('nope'), []);
});

console.log('importer');
function kinds(res) { return res.elements.map((e) => e.kind === 'field' ? e.field : e.kind === 'text' ? JSON.stringify(e.text) : 'NL').join(' '); }
test('Debian default PS1', () => {
  const r = PG.importer.importPrompt("PS1='${debian_chroot:+($debian_chroot)}\\[\\033[01;32m\\]\\u@\\h\\[\\033[00m\\]:\\[\\033[01;34m\\]\\w\\[\\033[00m\\]\\$ '");
  assert.strictEqual(r.syntax, 'bash');
  assert.strictEqual(kinds(r), 'env user "@" host ":" cwd promptChar " "');
  assert.ok(r.elements[1].bold && r.elements[1].fg);
});
test('tput colors and __git_ps1', () => {
  const r = PG.importer.importPrompt('PS1="\\[$(tput setaf 2)\\]\\u\\[$(tput sgr0)\\] $(__git_ps1 \' [%s]\')\\n> "');
  assert.strictEqual(kinds(r), 'user " " git NL "> "');
  assert.strictEqual(r.elements[0].fg, PG.color.XTERM256[2]);
  assert.deepStrictEqual([r.elements[2].props.pre, r.elements[2].props.suf], [' [', ']']);
});
test('oh-my-zsh robbyrussell becomes a status-colored arrow', () => {
  const r = PG.importer.importPrompt('PROMPT="%(?:%{$fg_bold[green]%}➜ :%{$fg_bold[red]%}➜ ) %{$fg[cyan]%}%c%{$reset_color%} $(git_prompt_info)"');
  assert.strictEqual(r.syntax, 'zsh');
  assert.strictEqual(r.elements[0].field, 'exit');
  assert.strictEqual(r.elements[0].props.tpl, '➜ ');
  assert.ok(r.elements.some((e) => e.field === 'cwdBase'));
  assert.ok(r.elements.some((e) => e.field === 'git'));
});
test('zsh %F/%B/%(!.#.$) and truecolor escapes', () => {
  const r = PG.importer.importPrompt("PROMPT=$'%F{#ff8800}%B%n%b%f %{\\e[38;2;1;2;3m%}%~%{\\e[0m%} %(!.#.$) '");
  assert.strictEqual(kinds(r), 'user " " cwd " " promptChar " "');
  assert.strictEqual(r.elements[0].fg, '#ff8800');
  assert.ok(r.elements[0].bold);
  assert.strictEqual(r.elements[2].fg, '#010203');
});

test('window titles and other terminal escapes are skipped, not the prompt after them', () => {
  for (const end of ['\\a', '\\007', '\\e\\\\', '\x07']) {
    assert.strictEqual(kinds(PG.importer.importPrompt("PS1='\\[\\e]0;\\u@\\h: \\w" + end + "\\]\\u \\$ '")), 'user " " promptChar " "', JSON.stringify(end));
  }
  // ESC ( B comes from `tput sgr0`; \0337 is ESC 7, not one character.
  assert.strictEqual(kinds(PG.importer.importPrompt("PS1=$'\\E[1ma\\E(B\\E[mb'")), '"a" "b"');
  assert.strictEqual(kinds(PG.importer.importPrompt("PS1='\\[\\0337\\]a\\[\\e8\\e[?25h\\]b'")), '"ab"');
});
test('SGR with colon sub-parameters', () => {
  const e = PG.importer.importPrompt("PS1='\\[\\e[38:2::255:128:0;48:5:196;4:3m\\]x'").elements[0];
  assert.deepStrictEqual([e.fg, e.bg, e.underline, e.italic], ['#ff8000', '#ff0000', true, false]);
});
test('an unterminated %F{ does not hang the importer', () => {
  const r = spawnSync(process.execPath, ['--max-old-space-size=200', '-e', 'require(process.argv[1]).importer.importPrompt("PROMPT=\'abc%F{red\'")', path.join(__dirname, 'load.js')], { timeout: 5000 });
  assert.strictEqual(r.status, 0);
});
test('right prompt, multi-line and typeset assignments in a zsh file', () => {
  const both = (s) => { const r = PG.importer.importPrompt(s); return [kinds(r), kinds({ elements: r.right || [] }), r.target]; };
  assert.deepStrictEqual(both("RPROMPT='%T'\nPROMPT='%n'"), ['user', 'time', undefined]);
  assert.deepStrictEqual(both("export PROMPT='%n'\nexport RPS1='%T'"), ['user', 'time', undefined]);
  assert.deepStrictEqual(both("RPROMPT='%T'"), ['time', '', 'right']);
  assert.strictEqual(both("# mine\ntypeset -g PROMPT='%n\n%~ '\n")[0], 'user NL cwd " "');
});
test('a pasted value keeps the spaces at its ends, and $(...) keeps its own quotes', () => {
  assert.strictEqual(kinds(PG.importer.importPrompt(' \\u\\$ \n')), '" " user promptChar " "');
  assert.strictEqual(kinds(PG.importer.importPrompt('PS1="[\\u$(__git_ps1 " (%s)")] "')), '"[" user git "] "');
});
test('zsh conditionals: failure color stays on its own text, trimmed paths, Kali\'s prompt character', () => {
  assert.strictEqual(kinds(PG.importer.importPrompt("PROMPT='%(?.%F{green}.%F{red})%n%f hello'")), 'user " hello"');
  const r = PG.importer.importPrompt("PROMPT='%F{%(#.blue.green)}%(6~.%-1~/…/%4~.%5~) %30<..<%~%<< %(#.%F{red}#.%F{blue}$) '");
  assert.strictEqual(kinds(r), 'cwdTrim " " cwd " " promptChar " "');
  assert.deepStrictEqual([r.elements[0].fg, r.elements[0].props.depth, r.elements[4].fg], [PG.color.ANSI16[2], 4, PG.color.ANSI16[4]]);
});
test('strftime codes in \\D{...} do not make a bash prompt look like zsh', () => {
  assert.strictEqual(PG.importer.importPrompt("PS1='\\D{%m/%d %T %n} \\u'").syntax, 'bash');
});

console.log('generators (real shells)');
const PWSH = process.env.PWSH || 'pwsh';
const shells = ['bash', 'zsh', 'fish', 'pwsh'].filter((s) => has(s === 'pwsh' ? PWSH : s));
['bash', 'zsh', 'fish', 'pwsh'].filter((s) => !shells.includes(s)).forEach((s) => { skipped++; console.log('  - skipped ' + s + ' (not installed)'); });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-test-'));
const repo = path.join(tmp, 'work', 'my repo', 'project');
fs.mkdirSync(repo, { recursive: true });
execFileSync('git', ['init', '-q', '-b', 'feature/x'], { cwd: repo });
fs.writeFileSync(path.join(repo, 'dirty.txt'), 'x');
const env = Object.assign({}, process.env, {
  HOME: tmp, USER: 'tester', LOGNAME: 'tester', PG_TEST_VAR: 'v$1`x`',
  VIRTUAL_ENV: path.join(tmp, 'proj', '.venv'), VIRTUAL_ENV_PROMPT: '(proj) ',
  SSH_CONNECTION: '', SSH_TTY: '', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8'
});
delete env.SSH_CONNECTION; delete env.SSH_TTY;

const COLUMNS = 100;
/* PowerShell prefers the console's real width over $env:COLUMNS, so ask it what it will use. */
function pwshColumns() {
  const r = spawnSync(PWSH, ['-NoProfile', '-NonInteractive', '-Command',
    '$c = 0; try { $c = $Host.UI.RawUI.WindowSize.Width } catch { }; if ($c -le 0 -and $env:COLUMNS) { $c = [int]$env:COLUMNS }; if ($c -le 0) { $c = 80 }; $c'],
    { env: Object.assign({ COLUMNS: String(COLUMNS) }, process.env), encoding: 'utf8' });
  return parseInt(r.stdout, 10) || COLUMNS;
}
const WIDTH = { bash: COLUMNS, pwsh: has(PWSH) ? pwshColumns() : COLUMNS };
const GLUE = /\x1b7\x1b\[(\d+)G([\s\S]*?)\x1b8/;

/*
 * Source the generated code in a real shell and render it for a given exit status and command
 * duration (ms). Returns { left, right, col } where col is the column bash/PowerShell move the
 * cursor to before printing the right prompt (they emulate it; zsh and fish have it built in).
 */
function render(shell, code, status, dur) {
  dur = dur || 0;
  const file = path.join(tmp, 'prompt.' + shell + (shell === 'pwsh' ? '.ps1' : ''));
  fs.writeFileSync(file, code);
  let args;
  if (shell === 'bash') {
    args = ['--norc', '--noprofile', '-c', 'source "$1"; __pg_status=' + status + '; __pg_dur=' + dur + '; printf "%s" "${PS1@P}"', 'x', file];
  } else if (shell === 'zsh') {
    args = ['-f', '-c', 'source "$1"; __pg_status=' + status + '; __pg_dur=' + dur + '; print -rnP -- "$PROMPT"; printf "\\0"; print -rnP -- "$RPROMPT"', 'x', file];
  } else if (shell === 'fish') {
    args = ['--no-config', '-c', 'source $argv[1]; set CMD_DURATION ' + dur + '; function __f; return ' + status + '; end; __f; fish_prompt; printf "\\0"; __f; fish_right_prompt', file];
  } else {
    const hist = dur ? '$t = [datetime]::Now; Add-History -InputObject ([pscustomobject]@{ CommandLine = "x"; ExecutionStatus = "Completed"; StartExecutionTime = $t.AddMilliseconds(-' + dur + '); EndExecutionTime = $t }); ' : '';
    args = ['-NoProfile', '-NonInteractive', '-Command', '. "' + file + '"; ' + hist + 'bash -c "exit ' + status + '"; [Console]::Out.Write((prompt))'];
  }
  const r = spawnSync(shell === 'pwsh' ? PWSH : shell, args, { cwd: repo, env: Object.assign({ COLUMNS: String(COLUMNS) }, env), encoding: 'utf8' });
  if (r.status !== 0 && r.stderr) throw new Error(shell + ' failed: ' + r.stderr);
  if (r.stderr) throw new Error(shell + ' stderr: ' + r.stderr);
  // bash leaves \001/\002 around non-printing sequences; zsh's %{ %} vanish. Normalize.
  let out = r.stdout.replace(/[\x01\x02]/g, '');
  if (shell === 'zsh' || shell === 'fish') {
    const i = out.indexOf('\0');
    return { left: out.slice(0, i), right: out.slice(i + 1), col: null };
  }
  const m = out.match(GLUE);
  return { left: out.replace(GLUE, ''), right: m ? m[2] : '', col: m ? +m[1] : null };
}

/* Presets may return a bare list (left only) or { left, right }. */
function parts(built) { return Array.isArray(built) ? { left: built, right: [] } : { left: built.left, right: built.right || [] }; }

/* Times change between shell runs, so pin every time field to the year. */
function stable(els) { return (els || []).map((e) => { const c = JSON.parse(JSON.stringify(e)); if (c.field === 'time') c.props.fmt = '%Y'; return c; }); }

const stress = [
  M.make('text', { text: "q'u\"o$HOME`id`\\n%{x}%% ", fg: '#ff0000', bold: true, italic: true }),
  M.make('field', { field: 'user', underline: true }), M.make('text', { text: '@' }), M.make('field', { field: 'host', reverse: true }),
  M.make('field', { field: 'cwd', bg: '#123456' }), M.make('text', { text: ' ' }), M.make('field', { field: 'cwdBase', dim: true }),
  M.make('text', { text: ' ' }), M.make('field', { field: 'cwdTrim', props: { depth: 2 } }), M.make('field', { field: 'cwdAbs', strike: true }),
  M.make('field', { field: 'git', props: { pre: " ('$x", suf: '`)' } }), M.make('field', { field: 'gitDirty', props: { text: ' *%' } }),
  M.make('field', { field: 'venv', props: { pre: '[', suf: ']' } }),
  M.make('field', { field: 'env', props: { name: 'PG_TEST_VAR', pre: '<', suf: '>' } }),
  M.make('field', { field: 'env', props: { name: 'PG_UNSET_VAR', pre: '<', suf: '>' } }),
  M.make('field', { field: 'ssh', props: { text: 'SSH ' } }),
  M.make('field', { field: 'cmd', props: { cmd: 'echo a%sb' } }),
  M.make('field', { field: 'time', props: { fmt: '%Y' } }),
  M.make('newline'),
  M.make('field', { field: 'exit', fg: '#00ff00', props: { tpl: 'rc={code}{code}', hideOk: false, failFg: '#ff5555', failBg: '#220000' } }),
  M.make('field', { field: 'exit', props: { tpl: " ✘'{code}", hideOk: true } }),
  M.make('field', { field: 'jobs' }), M.make('field', { field: 'promptChar', blink: true }), M.make('text', { text: ' ' })
];

const stressRight = [
  M.make('field', { field: 'exit', fg: '#00ff00', props: { tpl: '✘ {code} ', hideOk: true, failFg: '#ff0000' } }),
  M.make('field', { field: 'duration', fg: '#ffff00', props: { min: 2, pre: "took '%", suf: '$ ' } }),
  M.make('field', { field: 'git', props: { pre: '⎇ ', suf: ' ' } }),
  M.make('text', { text: '%$`\\', italic: true }), M.make('field', { field: 'time', props: { fmt: '%Y' } })
];
const cases = [{ name: 'stress prompt', left: stress, right: stressRight }].concat(PG.presets.map((p) => {
  const b = parts(p.build());
  return { name: 'preset: ' + p.name, left: stable(b.left), right: stable(b.right) };
}));
const plain = (str) => str.replace(/\x1b\[[0-9;]*m/g, '');
if (shells.length) {
  for (const c of cases) {
    for (const mode of ['truecolor', '256', '16']) {
      if (mode !== 'truecolor' && c.name !== 'stress prompt') continue;
      test(c.name + ' [' + mode + '] renders identically in ' + shells.join(', '), () => {
        for (const [status, dur] of [[0, 0], [3, 4213]]) {
          const out = {};
          for (const sh of shells) out[sh] = render(sh, PG.gen.generate(sh, c.left, mode, c.right), status, dur);
          const ref = out[shells[0]];
          for (const sh of shells) {
            const what = 'status ' + status + ', ' + dur + 'ms: ' + sh + ' differs from ' + shells[0];
            assert.strictEqual(JSON.stringify(out[sh].left), JSON.stringify(ref.left), what + ' (left)');
            assert.strictEqual(JSON.stringify(out[sh].right), JSON.stringify(ref.right), what + ' (right)');
            if (out[sh].col != null && ref.right) {
              assert.strictEqual(out[sh].col, WIDTH[sh] - Array.from(plain(ref.right)).length + 1, sh + ' right prompt column');
            }
          }
          assert.ok(ref.left.length > 0, 'empty prompt');
          if (c.right.length) assert.ok(ref.right.length > 0, 'empty right prompt');
        }
      });
    }
  }
  test('command duration formatting matches the preview in every shell', () => {
    const els = [M.make('field', { field: 'duration', props: { min: 0, pre: '', suf: '' } }), M.make('text', { text: '|' }),
      M.make('field', { field: 'duration', props: { min: 0, style: 'seconds', pre: '', suf: '' } })];
    for (const ms of [5, 999, 4213, 59999, 65400, 3725000]) {
      const want = M.fmtDuration(ms, 'auto') + '|' + M.fmtDuration(ms, 'seconds');
      for (const sh of shells) assert.strictEqual(plain(render(sh, PG.gen.generate(sh, els), 0, ms).left), want, sh + ' @ ' + ms + 'ms');
    }
  });
  test('duration below the threshold is hidden', () => {
    const els = [M.make('text', { text: '[' }), M.make('field', { field: 'duration', props: { min: 5, pre: 'took ', suf: '' } }), M.make('text', { text: ']' })];
    for (const sh of shells) {
      assert.strictEqual(plain(render(sh, PG.gen.generate(sh, els), 0, 4999).left), '[]', sh);
      assert.strictEqual(plain(render(sh, PG.gen.generate(sh, els), 0, 5000).left), '[took 5.0s]', sh);
    }
  });
  test('stress prompt shows the expected text (bash)', () => {
    const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
    const ok = plain(render(shells[0], PG.gen.generate(shells[0], stress, 'truecolor'), 0).left);
    const bad = plain(render(shells[0], PG.gen.generate(shells[0], stress, 'truecolor'), 3).left);
    assert.ok(ok.startsWith("q'u\"o$HOME`id`\\n%{x}%% " + os.userInfo().username + '@'), ok);
    assert.ok(ok.includes("~/work/my repo/project"), ok);
    assert.ok(ok.includes(" ('$xfeature/x`) *%[proj]<v$1`x`>a%sb"), ok);
    assert.ok(ok.includes('\nrc=00'), ok);
    assert.ok(!ok.includes('✘'), 'hide-on-success exit code shown: ' + ok);
    assert.ok(bad.includes("\nrc=33 ✘'3"), bad);
  });
  if (shells.includes('bash')) {
    test('bash: child shells such as su do not inherit a PS1 they cannot run', () => {
      const file = path.join(tmp, 'su.bash');
      fs.writeFileSync(file, PG.gen.generate('bash', stress, 'truecolor', stressRight));
      // A pre-existing `export PS1=...` must not leak the generated PS1 into child shells.
      const r = spawnSync('bash', ['--norc', '--noprofile', '-c', 'export PS1=old; source "$1"; bash --norc --noprofile -c \'printf "%s" "${PS1-unset}"\'', 'x', file], { cwd: repo, env, encoding: 'utf8' });
      assert.strictEqual(r.stderr, '');
      assert.strictEqual(r.stdout, 'unset');
    });
  }
  test('awkward values render the same everywhere and never break the file', () => {
    const field = (name, props) => M.make('field', { field: name, props });
    const els = [
      field('cwdAbs'), M.make('text', { text: 'x|it\u2019s \u2018ok\u2019|' }), // text right after $PWD; curly quotes are quotes in PowerShell
      field('time', { fmt: "%Y o'clock $HOME `id` a\\b" }), field('env', { name: '1ABC', pre: '<', suf: '>' }), M.make('text', { text: '|' }),
      field('cmd', { cmd: '  ' }), field('cmd', { cmd: 'no-such-command-pg x' }), field('cmd', { cmd: 'echo a; echo b' }), M.make('text', { text: '|' })
    ];
    const want = repo + 'x|it\u2019s \u2018ok\u2019|' + new Date().getFullYear() + " o'clock $HOME `id` a\\b|ab|";
    for (const sh of shells) assert.strictEqual(plain(render(sh, PG.gen.generate(sh, els), 0).left), want, sh);
  });
  test('~ only replaces the home directory itself, not a sibling that starts with its name', () => {
    const els = [M.make('field', { field: 'cwd' }), M.make('text', { text: '|' }), M.make('field', { field: 'cwdTrim', props: { depth: 9 } })];
    const home = env.HOME;
    env.HOME = path.join(tmp, 'work', 'my'); // next to "my repo"
    try { for (const sh of shells) assert.strictEqual(plain(render(sh, PG.gen.generate(sh, els), 0).left), repo + '|' + repo, sh); } finally { env.HOME = home; }
  });
  test('a background is reset before a newline, so scrolling cannot color the next line', () => {
    const els = [M.make('text', { text: 'a', bg: '#ff0000' }), M.make('newline'), M.make('field', { field: 'exit', props: { tpl: 'b', failBg: '#00ff00' } }), M.make('newline'), M.make('text', { text: 'c' })];
    for (const sh of shells) assert.strictEqual(render(sh, PG.gen.generate(sh, els), 1).left.split('\n').slice(0, 2).every((l) => l.endsWith('\x1b[0m')), true, sh);
  });
  test('emoji in an emulated right prompt count as two columns', () => {
    const right = [M.make('text', { text: '🐍⭐ab' })];
    for (const sh of shells) { const r = render(sh, PG.gen.generate(sh, [M.make('text', { text: '>' })], 'truecolor', right), 0); if (r.col != null) assert.strictEqual(r.col, WIDTH[sh] - 6 + 1, sh); }
  });
  if (shells.includes('bash')) {
    const bash = (script, args) => { const r = spawnSync('bash', ['--norc', '--noprofile', '-c', script, 'x'].concat(args), { cwd: repo, env, encoding: 'utf8' }); assert.strictEqual(r.stderr, ''); return r.stdout; };
    const save = (name, field) => { const file = path.join(tmp, name); fs.writeFileSync(file, PG.gen.generate('bash', [M.make('field', { field })])); return file; };
    test('bash: hooks join an existing PROMPT_COMMAND, whatever it looks like', () => {
      const exit = save('exit.bash', 'exit'), dur = save('dur.bash', 'duration');
      assert.strictEqual(bash('PROMPT_COMMAND="printf A;"; . "$1"; eval "$PROMPT_COMMAND"', [dur]), 'A', 'trailing semicolon');
      assert.strictEqual(bash('PROMPT_COMMAND=("printf A;"); . "$1"; . "$1"; printf "%s|" "${PROMPT_COMMAND[@]}"', [dur]), '__pg_save_status|printf A;|__pg_timer_reset|', 'array, loaded twice');
      assert.strictEqual(bash('. "$1"; . "$2"; printf "%s" "$PROMPT_COMMAND"', [exit, dur]), '__pg_save_status\n__pg_timer_reset', 'duration added to a loaded prompt');
      assert.strictEqual(bash('export PROMPT_COMMAND=true; . "$1"; bash --norc --noprofile -c \'printf "%s" "${PROMPT_COMMAND-unset}"\'', [exit]), 'unset', 'not exported to shells without the functions');
    });
    test('bash: the command timer leaves $_ alone', () => {
      assert.strictEqual(bash('. "$1"; : one two; echo "$_"', [save('dur.bash', 'duration')]), 'two\n');
    });
  }
  if (shells.includes('zsh')) {
    test('zsh: child shells do not inherit a prompt they cannot run, and the prompt itself is kept', () => {
      const file = path.join(tmp, 'su.zsh');
      fs.writeFileSync(file, PG.gen.generate('zsh', stress, 'truecolor', stressRight));
      // Sourced from inside a function, as plugin managers do: the prompt must not become local to it.
      const r = spawnSync('zsh', ['-f', '-c', 'export PROMPT=old RPROMPT=old; f() { source "$1" }; f "$1"; [[ $PROMPT == *__pg_f1* && $RPROMPT == *__pg_f* ]] && print kept; printenv PROMPT RPROMPT', 'x', file], { cwd: repo, env, encoding: 'utf8' });
      assert.strictEqual(r.stderr + r.stdout, 'kept\n');
    });
  }
  if (shells.includes('pwsh')) {
    test('PowerShell: drawing the prompt keeps $LASTEXITCODE', () => {
      const file = path.join(tmp, 'last.ps1');
      fs.writeFileSync(file, PG.gen.generate('pwsh', [M.make('field', { field: 'git' }), M.make('field', { field: 'promptChar' })]));
      const r = spawnSync(PWSH, ['-NoProfile', '-NonInteractive', '-Command', '. "' + file + '"; bash -c "exit 7"; [void](prompt); [Console]::Out.Write($LASTEXITCODE)'], { cwd: tmp, env, encoding: 'utf8' });
      assert.strictEqual(r.stdout + r.stderr, '7');
    });
  }
  if (shells.includes('fish')) {
    test('fish: an empty Enter does not repeat the duration', () => {
      const file = path.join(tmp, 'dur.fish');
      fs.writeFileSync(file, PG.gen.generate('fish', [M.make('field', { field: 'duration', props: { min: 1, pre: '', suf: '|' } })]));
      const r = spawnSync('fish', ['--no-config', '-c', 'source $argv[1]; set CMD_DURATION 4200; emit fish_postexec x; emit fish_prompt; fish_prompt; fish_prompt; emit fish_prompt; fish_prompt', file], { env, encoding: 'utf8' });
      assert.strictEqual(plain(r.stdout) + r.stderr, '4.2s|4.2s|'); // a redraw keeps it, the next prompt drops it
    });
  }
  test('exit code uses failure colors only on non-zero status', () => {
    const els = [M.make('field', { field: 'exit', fg: '#00ff00', props: { tpl: '{code}', failFg: '#ff0000' } })];
    for (const sh of shells) {
      assert.ok(render(sh, PG.gen.generate(sh, els), 0).left.includes('38;2;0;255;0m0'), sh + ' success');
      assert.ok(render(sh, PG.gen.generate(sh, els), 1).left.includes('38;2;255;0;0m1'), sh + ' failure');
    }
  });
}

test('the default Void preset is first and still produces the owner\'s exact bash PS1', () => {
  assert.strictEqual(PG.presets[0].name, 'Void');
  const ps1 = PG.gen.generate('bash', PG.presets[0].build()).split('\n').find((l) => l.startsWith('PS1='));
  assert.strictEqual(ps1, "PS1='\\[\\e[0;38;2;102;102;102m\\]\\D{%I:%M:%S} (\\[$(__pg_f1)\\]$(__pg_f2)\\[\\e[0;38;2;102;102;102m\\])\\[\\e[0m\\] \\[\\e[0;38;2;95;135;255m\\]\\u\\[\\e[0;38;2;102;102;102m\\]@\\[\\e[0;38;2;135;135;255m\\]\\h\\[\\e[0m\\] \\[\\e[0;38;2;95;135;255m\\]\\w\\[\\e[0m\\] \\[\\e[0;38;2;0;135;255m\\]\\$\\[\\e[0m\\] '");
});

console.log('round-trip import');
const noDesign = (code) => code.split('\n').filter((l) => !l.includes(PG.gen.DESIGN_TAG)).join('\n');
const bare = (list) => JSON.stringify((list || []).map((e) => { const c = Object.assign({}, e); delete c.id; return c; }));
test('a generated snippet imports back exactly (design line), every shell', () => {
  for (const c of cases) {
    for (const sh of ['bash', 'zsh', 'fish', 'pwsh']) {
      const r = PG.importer.importPrompt(PG.gen.generate(sh, c.left, 'truecolor', c.right));
      assert.ok(r.exact, c.name + ' ' + sh + ': design line not used');
      assert.strictEqual(bare(r.elements), bare(c.left), c.name + ' ' + sh + ' (left)');
      assert.strictEqual(bare(r.right), bare(c.right.filter((e) => e.kind !== 'newline')), c.name + ' ' + sh + ' (right)');
    }
  }
});
test('snippets made under earlier names (prompt-generator, command-prompt-gen) still import exactly', () => {
  const c = cases.find((x) => x.name === 'preset: Two-Sided');
  for (const oldName of ['prompt-generator', 'command-prompt-gen']) {
    const code = PG.gen.generate('bash', c.left, 'truecolor', c.right).split('command-prompt-generator').join(oldName);
    assert.ok(code.includes('# ' + oldName + '-design:'));
    const r = PG.importer.importPrompt(code);
    assert.ok(r.exact, oldName);
    assert.strictEqual(bare(r.elements), bare(c.left), oldName);
    assert.strictEqual(bare(r.right), bare(c.right), oldName);
  }
});
test('older snippets without the design line still import to the same prompt (bash, zsh)', () => {
  for (const c of cases) {
    for (const sh of ['bash', 'zsh']) {
      for (const mode of ['truecolor', '256']) {
        const code = noDesign(PG.gen.generate(sh, c.left, mode, c.right));
        const r = PG.importer.importPrompt(code);
        assert.ok(!r.exact);
        assert.deepStrictEqual(r.warnings, [], c.name + ' ' + sh);
        // Adjacent texts may merge and colors come back quantized, so compare the regenerated code.
        assert.strictEqual(noDesign(PG.gen.generate(sh, r.elements, mode, r.right || [])), code, c.name + ' ' + sh + ' ' + mode);
      }
    }
  }
});
test('exit code fields come back as exit code fields, with their failure colors', () => {
  const els = [M.make('field', { field: 'exit', fg: '#00ff00', bold: true, props: { tpl: '✘ {code}', hideOk: true, failFg: '#ff0000', failBg: '#330000' } })];
  for (const sh of ['bash', 'zsh']) {
    const e = PG.importer.importPrompt(noDesign(PG.gen.generate(sh, els))).elements[0];
    assert.strictEqual(e.field, 'exit', sh);
    assert.deepStrictEqual([e.fg, e.bold, e.props.tpl, e.props.hideOk, e.props.failFg, e.props.failBg], ['#00ff00', true, '✘ {code}', true, '#ff0000', '#330000'], sh);
  }
});
test('pasting only $PS1 of a generated prompt explains what is missing', () => {
  const code = noDesign(PG.gen.generate('bash', PG.presets.find((p) => p.name === 'Starship Style').build()));
  const ps1 = code.split('\n').find((l) => l.startsWith('PS1='));
  const r = PG.importer.importPrompt(ps1);
  assert.ok(r.warnings.some((w) => /whole snippet/.test(w)), JSON.stringify(r.warnings));
});
test('bash escapes: \\\\ \\$ \\` are a literal backslash, dollar and backtick', () => {
  const r = PG.importer.importPrompt("PS1='a\\\\\\\\b\\\\$c\\\\`d'");
  assert.strictEqual(r.elements.map((e) => e.text).join(''), 'a\\b$c`d');
});

test('PowerShell output is well-formed', () => {
  for (const c of cases) {
    const code = PG.gen.generate('pwsh', c.left, 'truecolor', c.right);
    assert.ok(/function prompt \{[\s\S]*return \$o\n\}/.test(code), c.name);
    const opens = (code.match(/\{/g) || []).length, closes = (code.match(/\}/g) || []).length;
    // Braces inside single-quoted strings are balanced in our templates, so the totals must match.
    assert.strictEqual(opens, closes, c.name + ' has unbalanced braces');
  }
});
if (has(PWSH)) {
  test('PowerShell parses the generated code', () => {
    for (const c of cases) {
      const file = path.join(tmp, 'p.ps1');
      fs.writeFileSync(file, PG.gen.generate('pwsh', c.left, 'truecolor', c.right));
      const r = spawnSync(PWSH, ['-NoProfile', '-Command', '$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile("' + file + '", [ref]$null, [ref]$e); if ($e.Count) { $e | % { $_.Message }; exit 1 }'], { encoding: 'utf8' });
      assert.strictEqual(r.status, 0, c.name + ': ' + r.stdout);
    }
  });
} else { skipped++; console.log('  - skipped PowerShell parse check (pwsh not installed)'); }

console.log('installable app (PWA)');
test('service worker caches every file the page and manifest load, and they all exist', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  const cached = JSON.parse(sw.match(/const APP_FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  const local = Array.from(html.matchAll(/(?:src|href)="([^"#:]+)"/g)).map((m) => m[1]);
  manifest.icons.forEach((i) => local.push(i.src));
  for (const f of local) assert.ok(cached.includes(f), f + ' is loaded but not in sw.js APP_FILES');
  for (const f of cached) if (f !== './') assert.ok(fs.existsSync(path.join(root, f)), f + ' is in APP_FILES but missing');
  assert.strictEqual(manifest.start_url, './');
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'), 'needs a maskable icon');
  assert.ok(['192x192', '512x512'].every((size) => manifest.icons.some((i) => i.sizes === size && i.type === 'image/png')), 'needs 192 and 512 PNG icons');
});
test('the Pages deploy publishes every cached file', () => {
  const root = path.join(__dirname, '..');
  const cp = fs.readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8').match(/cp -r ([^\n]+) _site\//)[1].split(/\s+/);
  const cached = JSON.parse(fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/const APP_FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  for (const f of cached.concat(['sw.js'])) {
    if (f === './') continue;
    assert.ok(cp.some((entry) => f === entry || f.startsWith(entry + '/')), f + ' is not copied by pages.yml');
  }
});

test('the service worker only deletes its own old caches (other Pages projects share the origin)', () => {
  const on = {}, deleted = [], waits = [];
  const names = ['command-prompt-generator-v0', 'command-prompt-generator-v1', 'some-other-project-v3'];
  const caches = { delete: (k) => { deleted.push(k); } };
  // Run the activate handler with a then() that calls back at once, so this test stays synchronous.
  const now = (v) => ({ then: (fn) => now(fn(v)) });
  caches.keys = () => now(names);
  require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'),
    { self: { addEventListener: (t, fn) => { on[t] = fn; }, clients: { claim() {} } }, caches, Promise: { all: (x) => x }, URL });
  on.activate({ waitUntil: (p) => waits.push(p) });
  assert.deepStrictEqual(deleted, ['command-prompt-generator-v0']);
});
test('only pushes to this repository are deployed, never a fork\'s pull request', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github/workflows/pages.yml'), 'utf8');
  assert.ok(yml.includes("github.event.workflow_run.event == 'push'"));
  assert.ok(yml.includes('github.event.workflow_run.head_repository.full_name == github.repository'));
});

test('About shows the version and build, and the deploy can stamp the build', () => {
  const vm = require('vm');
  const source = fs.readFileSync(path.join(__dirname, '..', 'js/version.js'), 'utf8');
  assert.strictEqual(source.split('build: 0 };').length, 2, 'pages.yml replaces exactly this');
  const line = (code) => { const window = {}; vm.runInNewContext(code, { window }); return window.PG.versionLine(); };
  assert.strictEqual(line(source), 'Version 0.1.0 · Local build');
  assert.strictEqual(line(source.replace('build: 0 };', 'build: 12 };')), 'Version 0.1.0 · Build 12');
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log('\n' + passed + ' passed, ' + failed + ' failed' + (skipped ? ', ' + skipped + ' skipped' : ''));
process.exit(failed ? 1 : 0);
