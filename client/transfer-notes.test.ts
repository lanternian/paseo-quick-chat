import { expect, it } from "vitest";
import { transferNotes } from "./transfer-notes";

const transcript = { name: "@transcript", as: "quick-chat-example.txt", conflict: false };

it("reports missing outputs independently of the inline history limit", () => {
  const notes = transferNotes({ missing: 50, truncated: false, copies: [] });
  expect(notes.outputs).toBe("No output available for 50 tool calls.");
  expect(notes.limit).toBeUndefined();
  expect(notes.files).toBe("No files selected");
  const shortened = transferNotes({ missing: 0, truncated: true, copies: [] });
  expect(shortened.outputs).toBeUndefined();
  expect(shortened.limit).toContain("Attach transcript");
});

it("counts the transcript as a file even with zero workspace files", () => {
  const notes = transferNotes({ missing: 50, truncated: true, copies: [transcript] });
  expect(notes.transcript).toBe(transcript.as);
  expect(notes.files).toBe("1 file to save");
  expect(notes.limit).toContain("40,000");
  expect(notes.limit).toContain("full selection");
  expect(notes.limit).not.toContain("50");
});

it("explains conflicts without promising a full copy", () => {
  const notes = transferNotes({
    missing: 1,
    truncated: true,
    copies: [{ ...transcript, conflict: true }, { name: "work/plan.md", as: "plan.md", conflict: false }],
  });
  expect(notes.transcript).toContain("already exists");
  expect(notes.limit).not.toContain("full selection");
  expect(notes.files).toBe("1 file to save · 1 skipped");
  expect(notes.outputs).toBe("No output available for 1 tool call.");
});
