// Phase 512: the columns of the desk's one Excel format for passwords. Pure: the page that shows them, the reader
// (./import.ts) and the browser tests read this file.

export type FormatColumn = "site" | "type" | "name" | "hostname" | "address" | "username" | "password" | "notes";
/** The columns of the format. `needed`: a file without the column is not in the format; a line without it has a problem (a name may stand in the host name). */
export const FORMAT_COLUMNS: readonly { id: FormatColumn; label: string; needed: boolean; width: number; about: string; example: string }[] = [
  { id: "site", label: "Site", needed: true, width: 30, about: "Choose it from the list in the cell.", example: "Sunrise Mumbai Plant" },
  { id: "type", label: "Type", needed: true, width: 20, about: "Choose it from the list in the cell.", example: "Server" },
  { id: "name", label: "Name", needed: true, width: 30, about: "What it is, as you would say it.", example: "File server" },
  { id: "hostname", label: "Host name", needed: false, width: 22, about: "Its own name on the network.", example: "SMP-SRV-03" },
  { id: "address", label: "IP address", needed: false, width: 24, about: "Or the web address of an application.", example: "10.1.10.13" },
  { id: "username", label: "User name", needed: false, width: 22, about: "The one that goes with the password.", example: "administrator" },
  { id: "password", label: "Password", needed: true, width: 26, about: "The one in use today.", example: "Example-Passw0rd" },
  { id: "notes", label: "Notes", needed: false, width: 40, about: "Kept as safely as the password.", example: "" },
];
