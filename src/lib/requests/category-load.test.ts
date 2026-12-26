import { describe, expect, it } from "vitest";
import { withLabels } from "./category-admin";
import { MAKE_KEY, readChoiceFile, requesterForm } from "./category-load";

describe("the choices file", () => {
  it("reads its lists", () => {
    const { rows, problems } = readChoiceFile('List,Category,Sub category,Value\nincident,Doors,Locks,"Jammed, or stiff"\nMAKE,Doors,,Bolt\nimpact,,,Everyone\n\n');
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { list: "incident", category: "Doors", subCategory: "Locks", value: "Jammed, or stiff" },
      { list: "make", category: "Doors", subCategory: "", value: "Bolt" },
      { list: "impact", category: "", subCategory: "", value: "Everyone" },
    ]);
  });

  it("names the lines it cannot use", () => {
    expect(readChoiceFile("a,b\n1,2").problems[0]).toContain("Missing: list, category, subcategory, value");
    const { problems } = readChoiceFile("list,category,sub category,value\nthing,a,b,c\nservice,Doors,,Key\nmake,,,Bolt\nservice,Doors,Locks,\n");
    expect(problems).toEqual(['Line 2: "thing" is not one of incident, service, make, impact, urgency, priority.', "Line 3: no sub category.", "Line 4: no category.", "Line 5: no value."]);
  });
});

describe("a field's labels for one category", () => {
  const options = [{ key: "acme", label: "Acme" }];
  it("keep the keys there are and make the rest", () => {
    expect(withLabels(options, [" ACME ", "Bolt & Co", "Bolt Co", "", "acme"])).toEqual({ options: [{ key: "acme", label: "Acme" }, { key: "bolt_co", label: "Bolt & Co" }, { key: "bolt_co_2", label: "Bolt Co" }], keys: ["acme", "bolt_co", "bolt_co_2"] });
  });
  it("refuse a label no key can be made for, and too many", () => {
    expect(withLabels(options, ["!!"]).error).toContain('Cannot make a key for "!!"');
    expect(withLabels(options, Array.from({ length: 100 }, (_, i) => `Make ${i}`)).error).toBe("A field can hold up to 100 choices.");
  });
});

describe("the portal form it sets up", () => {
  it("asks for the lists, and for a date on service requests only", () => {
    const [incident, service] = [requesterForm("INCIDENT"), requesterForm("SERVICE_REQUEST")];
    const keys = (f: typeof incident) => f.sections.flatMap((s) => [...s.left, ...s.right]) as string[];
    expect(keys(incident)).toEqual(expect.arrayContaining(["categoryId", "subCategoryId", "itemId", `cf.${MAKE_KEY}`, "impactId", "urgencyId", "siteId"]));
    expect(keys(incident)).not.toContain("cf.preferred_date");
    expect(keys(service)).toContain("cf.preferred_date");
    expect(incident.required).toEqual(["categoryId", "subCategoryId", "itemId", "description", "cf.contact_mobile", "impactId", "urgencyId"]);
  });
});
