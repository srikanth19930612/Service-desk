"use client";

import { useState } from "react";
import { FieldError } from "@/components/action-form";
import { Field, Select } from "@/components/ui";

type Opt = { value: string; label: string };
type Values = Record<string, string | null | undefined>;

export type ItsmFieldOptions = {
  category: Opt[];
  subCategory: (Opt & { parent: string })[];
  item: (Opt & { parent: string })[];
  group: Opt[];
  technician: (Opt & { groups: string[] })[];
};

function Pick({ name, label, options, value, onChange, resetKey, keepUnlisted = true }: { name: string; label: string; options: Opt[]; value: string; onChange?: (v: string) => void; resetKey?: string; keepUnlisted?: boolean }) {
  return (
    <Field label={label} name={name}>
      <Select key={resetKey} name={name} options={options} placeholder="— Select —" defaultValue={value} keepUnlisted={keepUnlisted} onChange={onChange ? (e) => onChange(e.target.value) : undefined} />
      <FieldError name={name} />
    </Field>
  );
}

/** Category > sub category > item, filtered as the user picks. */
export function CategoryFields({ options, values }: { options: ItsmFieldOptions; values: Values }) {
  const [categoryId, setCategoryId] = useState(values.categoryId ?? "");
  const [subCategoryId, setSubCategoryId] = useState(values.subCategoryId ?? "");
  // Phase 295: a stored choice no longer listed is kept only while the field it depends on is unchanged.
  return (
    <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
      <Pick name="categoryId" label="Category" options={options.category} value={categoryId} onChange={(v) => { setCategoryId(v); setSubCategoryId(""); }} />
      <Pick
        name="subCategoryId"
        label="Sub category"
        options={options.subCategory.filter((s) => s.parent === categoryId)}
        value={subCategoryId}
        onChange={setSubCategoryId}
        resetKey={`sub-${categoryId}`}
        keepUnlisted={categoryId === (values.categoryId ?? "")}
      />
      <Pick
        name="itemId"
        label="Item"
        options={options.item.filter((i) => i.parent === subCategoryId)}
        value={values.itemId ?? ""}
        resetKey={`item-${subCategoryId}`}
        keepUnlisted={subCategoryId === (values.subCategoryId ?? "")}
      />
    </div>
  );
}

/** Group and technician; the technician list narrows to the chosen group's members. */
export function AssignmentFields({ options, values, technicianName = "technicianId", technicianLabel = "Technician" }: { options: ItsmFieldOptions; values: Values; technicianName?: string; technicianLabel?: string }) {
  const [groupId, setGroupId] = useState(values.groupId ?? "");
  const current = values[technicianName] ?? "";
  const techs = groupId ? options.technician.filter((t) => t.groups.includes(groupId) || t.value === current) : options.technician;
  return (
    <>
      <Pick name="groupId" label="Group" options={options.group} value={groupId} onChange={setGroupId} />
      <Pick name={technicianName} label={technicianLabel} options={techs} value={current} resetKey={`tech-${groupId}`} keepUnlisted={groupId === (values.groupId ?? "")} />
    </>
  );
}
