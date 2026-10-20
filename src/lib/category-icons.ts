// The icons a service category may show in the portal catalog's tree. Each value is a key of
// the tree panel's icon set, so the catalog can pass it straight through. "box" comes first:
// it is the column's default and the choice a new category's select starts on.

export const CATEGORY_ICONS: { value: string; label: string }[] = [
  { value: "box", label: "Box" },
  { value: "laptop", label: "Laptop" },
  { value: "monitor", label: "Monitor" },
  { value: "smartphone", label: "Phone" },
  { value: "printer", label: "Printer" },
  { value: "server", label: "Server" },
  { value: "network", label: "Network" },
  { value: "key", label: "Key" },
  { value: "shield", label: "Shield" },
  { value: "users", label: "People" },
  { value: "user", label: "Person" },
  { value: "mail", label: "Mail" },
  { value: "globe", label: "Globe" },
  { value: "headset", label: "Headset" },
  { value: "cart", label: "Shopping cart" },
  { value: "package", label: "Package" },
  { value: "wrench", label: "Wrench" },
  { value: "settings", label: "Settings" },
  { value: "file", label: "Document" },
  { value: "book", label: "Book" },
  { value: "calendar", label: "Calendar" },
  { value: "building", label: "Building" },
  { value: "folder", label: "Folder" },
  { value: "ticket", label: "Ticket" },
];

export const isCategoryIcon = (v: unknown): v is string => CATEGORY_ICONS.some((i) => i.value === v);
