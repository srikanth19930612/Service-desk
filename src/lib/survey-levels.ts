// Satisfaction levels (Setup > Survey > Satisfaction levels): the answers a rating question
// offers, worst first. Answers keep the level's name and the number of levels they were given
// on, so renaming, adding or removing levels leaves earlier answers and scores as they were.
import { audit } from "@/lib/audit";
import { getSetting, saveSetting } from "@/lib/settings";

export const MIN_LEVELS = 2;
export const MAX_LEVELS = 10;

export type LevelChange =
  | { op: "add"; name: string }
  | { op: "rename"; index: number; name: string }
  | { op: "move"; index: number; by: -1 | 1 }
  | { op: "delete"; index: number };

/** The levels after a change, or why it cannot be made. Pure. */
export function changeLevels(levels: string[], change: LevelChange): { levels: string[] } | { error: string } {
  const name = "name" in change ? change.name.trim().slice(0, 60) : "";
  const taken = (n: string, except = -1) => levels.some((l, i) => i !== except && l.toLowerCase() === n.toLowerCase());
  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < levels.length;
  switch (change.op) {
    case "add":
      if (!name) return { error: "Enter a name." };
      if (taken(name)) return { error: "That level exists." };
      if (levels.length >= MAX_LEVELS) return { error: `${MAX_LEVELS} levels at most.` };
      return { levels: [...levels, name] };
    case "rename":
      if (!inRange(change.index)) return { error: "That level no longer exists." };
      if (!name) return { error: "Enter a name." };
      if (taken(name, change.index)) return { error: "That level exists." };
      return { levels: levels.map((l, i) => (i === change.index ? name : l)) };
    case "move": {
      const to = change.index + change.by;
      if (!inRange(change.index) || !inRange(to)) return { error: "That level cannot move further." };
      const next = [...levels];
      [next[change.index], next[to]] = [next[to], next[change.index]];
      return { levels: next };
    }
    case "delete":
      if (!inRange(change.index)) return { error: "That level no longer exists." };
      if (levels.length <= MIN_LEVELS) return { error: `Keep at least ${MIN_LEVELS} levels.` };
      return { levels: levels.filter((_, i) => i !== change.index) };
  }
}

/** Applies a change to the stored levels. */
export async function saveLevelChange(change: LevelChange, actorId: string) {
  const { levels } = await getSetting("surveyLevels");
  const out = changeLevels(levels, change);
  if ("error" in out) return out;
  await saveSetting("surveyLevels", { levels: out.levels });
  await audit({ actorId, action: "update", entityType: "Setting.surveyLevels", changes: { levels: out.levels } });
  return out;
}
