---
description: Check .mrbl documents against the invariants that keep them addressable, and fix what it finds.
argument-hint: "[file or directory, default: everything here]"
allowed-tools: Bash(npx @bdhmin/marble doctor:*), Bash(npx marble doctor:*), Read, Edit
---

Run the Marble doctor over $ARGUMENTS (or the current directory if that is empty):

```bash
npx @bdhmin/marble doctor $ARGUMENTS
```

Then read what it reported and act on it.

**Errors** cost the document content or its addressability. Fix them:

- A `data-marble-id` used twice means only one of the two is reachable, so an op
  aimed at the other silently lands on the wrong element. Give one a fresh id.
- A `data-marble-editable` element holding addressed children is one keystroke
  away from replacing those elements with a sentence, and undo cannot turn a
  sentence back into elements. Move the attribute down to the leaves that
  actually hold text.
- The same fact written down twice — once where it belongs and once as a copy
  some script recomputes — is a storage bug that presents as a rendering bug.
  Keep the fact in one attribute and derive every other appearance from it, in
  CSS where CSS can, otherwise into a class named `marble-…`.

**Warnings** are things that will quietly stop working. Read them rather than
clearing them; some are deliberate.

Make the smallest edit that fixes each finding — never rewrite a whole file — and
run the doctor again afterwards to confirm. If you are unsure what a rule means,
`npx @bdhmin/marble skill` prints the full contract.
