import { describe, expect, it } from "vitest";
import { inTopicTree, NO_TOPIC, portalTopicNodes, topicNodes, topicTrail } from "./topic-nodes";
import type { TopicNode } from "./topics";

const t = (id: string, parentId: string | null, depth = 0): TopicNode => ({ id, name: id.toUpperCase(), parentId, depth, path: id });
const tree = [t("hw", null), t("printers", "hw", 1), t("toner", "printers", 2), t("sw", null), t("empty", null)];
const href = (k: string) => `/s?topic=${k}`;

describe("portalTopicNodes", () => {
  it("nests topics, counts each with everything below it and leaves out topics with nothing to read", () => {
    const nodes = portalTopicNodes(tree, new Map([["toner", 2], ["hw", 1], ["sw", 3]]), "", href);
    expect(nodes.map((n) => [n.key, n.count])).toEqual([
      ["hw", 3],
      ["sw", 3],
    ]);
    const printers = nodes[0].children![0];
    expect([printers.key, printers.count, printers.children![0].key]).toEqual(["printers", 2, "toner"]);
  });

  it("opens the branches that hold the topic picked and marks it", () => {
    const nodes = portalTopicNodes(tree, new Map([["toner", 2]]), "toner", href);
    expect(nodes[0].open).toBe(true);
    expect(nodes[0].children![0].open).toBe(true);
    expect(nodes[0].children![0].children![0].current).toBe(true);
    expect(nodes[0].current).toBe(false);
  });

  it("adds Other articles for articles under no topic", () => {
    const nodes = portalTopicNodes(tree, new Map([[null, 4]]), NO_TOPIC, href);
    expect(nodes).toEqual([{ key: NO_TOPIC, label: "Other articles", href: href(NO_TOPIC), icon: "folder", count: 4, current: true }]);
  });
});

// Phase 408: the console's solution list draws the same tree with its own options.
describe("topicNodes", () => {
  const counts = new Map<string | null, number>([["toner", 2], ["hw", 1], ["sw", 3]]);

  it("is the portal's tree when no option is given", () => {
    expect(topicNodes(tree, counts, "toner", href)).toEqual(portalTopicNodes(tree, counts, "toner", href));
    expect(topicNodes(tree, new Map([[null, 4]]), NO_TOPIC, href)).toEqual(portalTopicNodes(tree, new Map([[null, 4]]), NO_TOPIC, href));
  });

  it("keeps empty topics and the no-topic branch at 0 when asked, under the name given", () => {
    const nodes = topicNodes(tree, counts, "", href, { keepEmpty: true, looseLabel: "No topic" });
    expect(nodes.map((n) => [n.key, n.label, n.count])).toEqual([
      ["hw", "HW", 3],
      ["sw", "SW", 3],
      ["empty", "EMPTY", 0],
      [NO_TOPIC, "No topic", 0],
    ]);
    // A topic with nothing in it and no sub-topic is a plain row, not a branch.
    expect(nodes[2].children).toBeUndefined();
    expect(nodes[3]).toEqual({ key: NO_TOPIC, label: "No topic", href: href(NO_TOPIC), icon: "folder", count: 0, current: false });
  });

  it("counts the no-topic branch and marks it when it is the one picked", () => {
    const nodes = topicNodes(tree, new Map([[null, 5]]), NO_TOPIC, href, { keepEmpty: true, looseLabel: "No topic" });
    const loose = nodes[nodes.length - 1];
    expect([loose.key, loose.count, loose.current]).toEqual([NO_TOPIC, 5, true]);
    expect(nodes.slice(0, -1).every((n) => n.count === 0 && !n.current)).toBe(true);
  });

  it("unfolds the picked branch itself only with openCurrent", () => {
    const shut = topicNodes(tree, counts, "hw", href, { keepEmpty: true });
    expect([shut[0].current, shut[0].open]).toEqual([true, false]);
    const open = topicNodes(tree, counts, "hw", href, { keepEmpty: true, openCurrent: true });
    expect([open[0].current, open[0].open]).toEqual([true, true]);
    // The branches under it stay folded, and so do the other top branches.
    expect(open[0].children![0].open).toBe(false);
    expect(open[1].open).toBeUndefined();
  });

  it("an id that is no topic marks nothing", () => {
    const nodes = topicNodes(tree, counts, "gone", href, { keepEmpty: true, openCurrent: true });
    const flat = (list: typeof nodes): typeof nodes => list.flatMap((n) => [n, ...flat(n.children ?? [])]);
    expect(flat(nodes).some((n) => n.current || n.open)).toBe(false);
  });
});

describe("topicTrail", () => {
  it("lists a topic's parents from the top, the topic last", () => {
    expect(topicTrail(tree, "toner").map((n) => n.id)).toEqual(["hw", "printers", "toner"]);
    expect(topicTrail(tree, "sw").map((n) => n.id)).toEqual(["sw"]);
  });

  it("is empty for an id that is not a topic, the no-topic key included", () => {
    expect(topicTrail(tree, "gone")).toEqual([]);
    expect(topicTrail(tree, NO_TOPIC)).toEqual([]);
    expect(topicTrail(tree, "")).toEqual([]);
    expect(topicTrail([], "hw")).toEqual([]);
  });

  it("ends on parents that point at each other", () => {
    const loop = [t("a", "b"), t("b", "a")];
    expect(topicTrail(loop, "a").map((n) => n.id)).toEqual(["b", "a"]);
  });
});

describe("inTopicTree", () => {
  it("finds nested topics and nothing else", () => {
    const nodes = portalTopicNodes(tree, new Map([["toner", 1]]), "", href);
    expect(inTopicTree(nodes, "toner")).toBe(true);
    expect(inTopicTree(nodes, "sw")).toBe(false);
  });
});
