import type { Summary } from "../shared/rpc";
import { TRANSCRIPT_ID, TRANSCRIPT_LIMIT } from "../shared/transfer";

/** Missing tool results, shortened inline history and skipped files have independent causes. */
export function transferNotes({ missing, truncated, copies }: Pick<Summary, "missing" | "truncated" | "copies">) {
  const transcript = copies.find((copy) => copy.name === TRANSCRIPT_ID);
  const skipped = copies.filter((copy) => copy.conflict).length;
  const saved = copies.length - skipped;
  const files = [];
  if (saved) files.push(`${saved} ${saved === 1 ? "file" : "files"} to save`);
  if (skipped) files.push(`${skipped} skipped`);

  let limit;
  if (truncated) {
    limit = `The project chat receives up to ${TRANSCRIPT_LIMIT.toLocaleString("en-US")} characters.`;
    if (!transcript) limit += " Turn on Attach transcript to save the full selection.";
    else if (!transcript.conflict) limit += " The text file keeps the full selection.";
  }

  return {
    limit,
    outputs: missing ? `No output available for ${missing} tool ${missing === 1 ? "call" : "calls"}.` : undefined,
    transcript: transcript?.conflict ? `${transcript.as} already exists and will be skipped.` : transcript?.as,
    files: files.join(" · ") || "No files selected",
  };
}
