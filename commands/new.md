---
description: Create a new .mrbl document and serve it.
argument-hint: "<name> [what it is for]"
allowed-tools: Bash(npx @bdhmin/marble new:*), Bash(npx marble new:*), Bash(npx @bdhmin/marble doctor:*), Read, Edit
---

Create a Marble document for: $ARGUMENTS

1. Take the first word as the document name and run:

   ```bash
   npx @bdhmin/marble new <name>
   ```

   That writes `<name>.mrbl` — a working document carrying the default
   affordances (editable text, drag-to-reorder, remove, a save indicator),
   composed from the affordance template rather than copied from a fixture. Pass
   `--parts a,b,c` if the rest of the request calls for something different;
   `npx @bdhmin/marble skill` lists what is available.

2. Read the file, then edit it to be about what was actually asked for. Keep the
   structure it came with — the addressed sections, the `data-marble-*`
   attributes, the composed `<script>` — and change the content. Give every new
   addressed element a fresh `data-marble-id`.

3. Check it:

   ```bash
   npx @bdhmin/marble doctor <name>.mrbl
   ```

   It must come back with zero errors before you hand it over.

4. Offer to open it, and give them the command either way:

   ```bash
   npx @bdhmin/marble <name>.mrbl
   ```

   Naming the file is the whole command — it starts the host and opens a browser
   at that document. Ask before running it yourself: it is a long-running process
   in their terminal.

   And tell them what to try first: hover a section for its drag handle, click a
   heading and type. Both change the file on disk immediately, and if they edit
   the file while the page is open it updates without a reload.
