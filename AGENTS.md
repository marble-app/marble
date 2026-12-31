# Working in this repo

**Before editing any `.mrbl` file, read [skills/build-in-marble/SKILL.md](skills/build-in-marble/SKILL.md).**
It is the one description of what a Marble document is and what it may not do, and
it is the same text the in-app intent layer is given as its system prompt — so a
rule you follow here is a rule the model in the app is following too. Change the
skill, not one copy of the rules.

- [skills/build-in-marble/carrier.md](skills/build-in-marble/carrier.md) — every member of
  `window.marble`. Generated from `runtime/marble.js` by `node scripts/carrier-surface.js`;
  do not hand-edit it.
- [skills/build-in-marble/recipes.md](skills/build-in-marble/recipes.md) — worked examples.
- [SPEC.md](SPEC.md) — the principles the design follows from, and the open questions.

`docs/figures/*.svg` are the diagrams of `docs/HOW-IT-WORKS.md`, made from the drawings in
`docs/diagrams/` by `node scripts/figures.js`, which sets them in Geist. Same rule as
`carrier.md`: do not hand-edit them, edit the drawing and regenerate. `npm run test:unit` fails on a stale
one.

`docs/figures/*.webp` are the README's pictures: the figures of `docs/tour.mrbl` and the
starters in `templates/`, in light and dark, taken by `node scripts/pictures.js`. Run
it after changing either.

```bash
npm run dev                        # opens docs/, with the tour in it
npm test                           # unit tests, then browser e2e
npm run test:unit                  # doctor, carrier surface, unit tests — no browser
npm run doctor                     # check every .mrbl against the invariants
node bin/marble.js doctor docs/tour.mrbl            # or just one
node bin/marble.js rollback docs/tour.mrbl          # what this document can be taken back to
node bin/marble.js rollback docs/tour.mrbl --back   # take it back a step
```

`bin/marble.js` is the same things as a command, for anyone who installed Marble
rather than cloned it: `marble serve|new|doctor|rollback|outline|init|skill`, plus
a bare path — `marble notes.mrbl`, `marble ./docs`, `marble .` — which means serve
and implies opening a browser. A path is checked against the filesystem only after
the subcommand names miss, so adding a subcommand named after a directory somebody
might have is the one way to make an existing invocation mean something else. It
always sets `MARBLE_APPS`. See [docs/CONFIG.md](docs/CONFIG.md).

`marble init` writes the pointer files that teach another repo's coding agent what
a `.mrbl` is. It never copies [skills/build-in-marble/](skills/build-in-marble/) —
each adapter points at it, for the same reason this file does. `test/package.test.js`
asserts that, along with what the published tarball may and may not contain.

## Releasing

Merge the version bump to `main`, then push the tag for it (`git tag v0.5.0 && git push origin
v0.5.0`). [.github/workflows/publish.yml](.github/workflows/publish.yml) checks that the tag is
the version in `package.json` and is on `main`, runs the unit tests and publishes. npm trusts that
file in this repository, so there is no token and nobody has to approve.

## This repository is also a Claude Code plugin

That is why `commands/` and `skills/` sit at the top level and only
`plugin.json`/`marketplace.json` are inside `.claude-plugin/` — Claude Code loads
plugin components from the plugin root and ignores anything nested in
`.claude-plugin/`. Everything under `skills/` becomes a plugin skill.

The payoff is that the plugin ships **the contract itself** rather than a pointer to
it. There is still exactly one `skills/build-in-marble/`, `carrier.md` is still
beside the `scripts/carrier-surface.js` that generates it, and a skill costs only
its description until it fires — about 110 tokens, against the ~5k it loads when a
`.mrbl` is actually in play. A pointer skill would have bought nothing and been a
second thing to keep true.

Two knock-on rules. Adding a directory named `commands/`, `agents/`, or `hooks/` at
the top level adds it to the plugin, whether or not that was the intent. And
`.claude-plugin/marketplace.json` carries its own `version`, which is not read from
`package.json` — bump both together.

**Run `npm run doctor` on any `.mrbl` file you edit, before you hand the work
back.** It reads the file the way the intent layer reads a model's answer, and it
reports what costs the document content: a `data-marble-id` used twice, so only one of
the two is addressable; a `data-marble-editable` element holding addressed children,
which one keystroke replaces with a sentence that undo cannot turn back into
elements; a fact written down twice. `npm test` fails on its errors, and the
warnings are worth reading rather than clearing.

`npm run rollback` is the way back when the thing that broke is the document. Every
write to a `.mrbl` file is preceded by a gzipped snapshot in `.marble/history/`, and an
edit from outside — a text editor, an agent — leaves one behind too, so a bad change
costs you the change and nothing more.

Two things that catch people out. `lib/affordances.js` and `lib/intent.js` are
templates that apps *copy into themselves*, not libraries anything imports, so a
change to either has to be mirrored into the apps carrying it (`test/fixtures/apps/sandbox.mrbl`
carries the intent layer) — that duplication is deliberate,
per principle 3. And the host never injects an affordance: if a document does not
carry it, it does not have it.
