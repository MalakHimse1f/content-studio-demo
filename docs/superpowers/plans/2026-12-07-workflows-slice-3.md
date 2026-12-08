# Workflows, slice 3: the workflow screens

Design: `docs/superpowers/specs/2026-12-07-workflows-design.md`. This slice is "Workflow screens" in its Building it
section: the sidebar entry, the shelves, the workflow canvas, editing, cloning and proposals. Live runs are slice 4.

## Where it sits

Workflows gets its own entry in the sidebar, right above How things get made, not a section inside that page.
How things get made is a library of styles read as prose, in a grid with a reader beside it. A workflow is read
on a canvas that needs the whole page, with a side panel for the step that is open. The two stay close in the
sidebar because a step names the styles it uses, and the side panel links to them.

## Steps

1. **Shared canvas pieces.** Move the camera helpers the piece canvas already has (the zoom limits, zooming at a
   point, the wheel handler, following a drag) into `web/src/studio/camera.ts`, and the wire between two boxes into
   `hand.ts`. Split the zoom buttons out of `Tools.tsx` so another canvas can show them alone. The piece canvas
   uses the same code and behaves exactly as before.
2. **Pure logic, with tests.** `web/src/workflows/layout.ts`: the loops a check draws (from its backTo to itself,
   nested loops a step further out), the room each step needs above and below for loop labels, and the kind
   names and markers. `web/src/workflows/proposal.ts`: the proposed steps in order with the removed ones put
   back where they were, each marked added, changed, removed or the same. `web/src/workflows/shelf.ts`: the card
   facts (step count, built in or where it came from, updates available) and a free key for a new workflow.
   Tests in `web/test/workflows.test.ts`.
3. **Workflows page.** `#/workflows`: the two shelves, Research and Making, as card grids in the How things get
   made layout, with New workflow (title, purpose, shelf) that saves a first step and opens it.
4. **Workflow page.** `#/workflow/<key>`: the canvas (steps top to bottom, hand wires, loop boxes with "up to N
   tries", kind markers, a workflow step links to the workflow it runs), pan and zoom like the piece canvas, and
   a side panel. Built in: read-only, Make a version. Own: add, remove, reorder and edit steps in the panel, then
   Save (workflow_save with the revision it changed) or put the changes back. Remove asks once more, the way
   removing a style does.
5. **Proposals.** A waiting proposal shows on the canvas with each step marked added, changed or removed, the
   agent's reason in the panel, and Accept and Turn down (workflow_decide).
6. **Sidebar and header.** The Workflows entry with a count of proposals waiting, and the crumb back to the
   shelves from a workflow.
7. **Look at it for real.** Build, run on a copy of the demo studio, open the shelves, a built-in, make a version,
   change a step, save, view a proposal. Light and dark. Fix what looks off.
8. **Checks.** `pnpm typecheck`, `pnpm test`, `node work/check.mjs`.

## Not in this slice

Runs and live state on the nodes, step results and controls, the strip in a piece, and research runs (slice 4).
Editing a step's studio action or what a You step is answered by: those keep what they were made with.
