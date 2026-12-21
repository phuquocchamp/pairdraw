---
name: review
description: Review a draw.io diagram against the diagramming checklists and the user's request, and return concrete fixes without editing. Use when the user runs /pairdraw:review or asks for a second opinion on a diagram.
---

# Review a diagram

1. Delegate to the `diagram-reviewer` agent. Give it the absolute file path and the original request.
2. Report its verdict: the score, the findings (cell ids and the fix for each), and the fidelity result (missing or invented entities).
3. Do not edit the diagram unless the user asks. When they do, apply the suggested `patch_diagram` ops with the workflow of the `diagramming` skill.
