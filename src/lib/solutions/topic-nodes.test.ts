import { describe, expect, it } from "vitest";
import { inTopicTree, NO_TOPIC, portalTopicNodes } from "./topic-nodes";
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

describe("inTopicTree", () => {
  it("finds nested topics and nothing else", () => {
    const nodes = portalTopicNodes(tree, new Map([["toner", 1]]), "", href);
    expect(inTopicTree(nodes, "toner")).toBe(true);
    expect(inTopicTree(nodes, "sw")).toBe(false);
  });
});
