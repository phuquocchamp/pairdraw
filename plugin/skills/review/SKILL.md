---
name: review
description: Review a draw.io diagram for correctness, fidelity to the request and visual quality. Use when the user runs /diagent:review or asks for a diagram check.
---

# Review a diagram

1. Delegate to the diagram-reviewer agent with the file path and the original request.
2. Report its verdict: lint issues (L0 to L2), missing or invented entities (L3), visual problems (L4).
3. Do not edit the diagram unless the user asks. Propose patch_diagram ops instead.
