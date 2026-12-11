# Sequence diagram rules

- One lifeline per participant, in a row, with the initiator on the left. Order participants by first appearance.
- Messages go top to bottom in time order. Label every message with the operation or event.
- Every synchronous call has a reply after it (dashed return arrow), unless the call is fire and forget and labeled so.
- Activations are balanced: every activation bar starts at a call and ends at its reply, and nested activations close in reverse order.
- Alternatives and loops (alt, opt, loop frames) fully enclose the messages they apply to and have a guard label.
- A participant with no message is an orphan: remove it or connect it.
- Lay out by hand or with `horizontalflow` for the participant row; check message order in the screenshot.
