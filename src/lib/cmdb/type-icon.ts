// Phase 407: an icon for a CI type in the CMDB tree, picked from its name (the reference draws a
// different icon per type). Apart from the asset tree's typeIcon (src/lib/assets/tree.ts), which
// product types and the portal use with their own fallback. Pure.

/**
 * Name patterns, first match wins, so the narrower ones come first ("Database server" is a
 * database, "Business service" a business matter before it is a service). Every icon is a key of
 * TREE_ICON in src/components/tree-panel.tsx.
 */
const RULES: [RegExp, string][] = [
  [/\b(database|databases|db|sql)\b/, "database"],
  [/\b(storage|disk|disks|san|nas|backup|backups|volume|volumes)\b/, "hard-drive"],
  [/\b(router|routers|gateway|gateways)\b/, "router"],
  [/\b(network|networks|switch|switches|firewall|firewalls|access point|access points|wi-?fi|wlan|lan|wan|vpn|load balancer|load balancers)\b/, "network"],
  [/\b(printer|printers|plotter|plotters)\b/, "printer"],
  [/\b(scanner|scanners)\b/, "scan"],
  [/\b(laptop|laptops|notebook|notebooks)\b/, "laptop"],
  [/\b(phone|phones|smartphone|smartphones|mobile|mobiles|tablet|tablets)\b/, "smartphone"],
  [/\b(workstation|workstations|desktop|desktops|computer|computers|monitor|monitors|display|displays|pc|pcs)\b/, "monitor"],
  [/\b(server|servers|host|hosts|hypervisor|hypervisors|cluster|clusters|virtual machine|virtual machines|vm|vms)\b/, "server"],
  [/\b(licen[cs]e|licen[cs]es|certificate|certificates|key|keys)\b/, "key"],
  [/\b(business|department|departments|organi[sz]ation|organi[sz]ations)\b/, "building"],
  [/\b(data ?cent(er|re)s?|rack|racks|room|rooms|building|buildings|facility|facilities|location|locations)\b/, "building"],
  [/\b(application|applications|app|apps|software|program|programs)\b/, "component"],
  [/\b(cloud|web|website|websites|url|urls|domain|domains|dns)\b/, "globe"],
  [/\b(service|services)\b/, "workflow"],
  [/\b(document|documents|contract|contracts|policy|policies)\b/, "file"],
  [/\b(people|person|persons|user|users|team|teams|group|groups)\b/, "users"],
  [/\b(processor|processors|cpu|cpus|hardware|memory|component|components)\b/, "cpu"],
  [/\b(power|ups|pdu|generator|generators)\b/, "plug"],
  [/\b(security|antivirus)\b/, "shield"],
  [/\b(infrastructure|platform|platforms)\b/, "layers"],
];

/** Every icon ciTypeIcon can answer, the fallback included. */
export const CI_TYPE_ICONS: string[] = [...new Set([...RULES.map(([, icon]) => icon), "boxes"])];

/** The tree icon for a CI type of this name; "boxes" when the name says nothing. */
export function ciTypeIcon(name: string | null | undefined): string {
  const text = (name ?? "").toLowerCase();
  for (const [pattern, icon] of RULES) if (pattern.test(text)) return icon;
  return "boxes";
}
