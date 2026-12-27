// Phase 504: files that came with an email and were not kept: too large, of a type the desk refuses,
// or stopped by the virus check. The technician reads it on the request, and the sender in the mail
// the desk answers with. Pure.
export type RefusedFile = { name: string; why: string };

/** How the sender's line begins; a mail that carries it is known by it. */
export const REFUSED_START = "We could not take ";

// A mail can carry any number of files, with names of any length.
const MOST = 10;
const short = (name: string) => {
  const clean = name.replace(/\s+/g, " ").trim();
  return clean.length > 80 ? `${clean.slice(0, 77)}...` : clean || "a file without a name";
};
const more = (n: number) => (n > MOST ? ` and ${n - MOST} more` : "");

/** The line for the sender, or "" when every file was kept. */
export const refusedForSender = (files: RefusedFile[]) =>
  files.length
    ? `${REFUSED_START}${files.length === 1 ? "this file" : "these files"} from your email: ${files
        .slice(0, MOST)
        .map((f) => `${short(f.name)} (${f.why})`)
        .join(", ")}${more(files.length)}. Please send ${files.length === 1 ? "it" : "them"} in another form, or ask us how.`
    : "";

/** The internal note for the technicians, or "" when every file was kept. */
export const refusedForTechnician = (files: RefusedFile[]) =>
  files.length
    ? `${files.length === 1 ? "A file" : "Files"} in the email ${files.length === 1 ? "was" : "were"} not kept:\n${files
        .slice(0, MOST)
        .map((f) => `- ${short(f.name)}: ${f.why}`)
        .join("\n")}${files.length > MOST ? `\n-${more(files.length)}` : ""}`
    : "";