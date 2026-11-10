"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { quickIncidentAction } from "@/app/(console)/requests/form-actions";
import { ActionForm, FieldError } from "./action-form";
import dynamic from "next/dynamic";
import { Field, Input, Select } from "./ui";
import { UserPicker } from "./user-picker";

// The header carries this dialog on every console page: the editor loads only when it opens.
const RichTextEditor = dynamic(() => import("./rich-text-editor").then((m) => m.RichTextEditor), { ssr: false });

/**
 * The reference's Quick Incident (Request settings): a short form for technicians, opened from
 * the New menu or with Alt+Q. "Add more details" carries what was typed to the full form.
 */
export function QuickIncident({ open, onClose, sites }: { open: boolean; onClose: () => void; sites: { value: string; label: string }[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const moreDetails = () => {
    const form = dialog.current?.querySelector("form");
    if (!form) return;
    const data = new FormData(form);
    const params = new URLSearchParams();
    for (const key of ["requesterId", "siteId", "subject", "description"]) {
      const v = String(data.get(key) ?? "").trim();
      if (v) params.set(key, v);
    }
    onClose();
    router.push(`/requests/new?${params.toString()}`);
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="quick-incident-title" className="w-[min(36rem,92vw)] rounded-lg p-0 shadow-xl backdrop:bg-black/30">
      <div className="flex items-center justify-between border-b border-sd-border px-4 py-3">
        <h2 id="quick-incident-title" className="text-[1.0667rem] font-semibold text-sd-title">
          Quick incident
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded px-2 text-slate-500 hover:bg-slate-100">
          ✕
        </button>
      </div>
      {open ? (
        <ActionForm action={quickIncidentAction} submitLabel="Create" className="space-y-3 px-4 py-3">
          <div>
            <span className="block text-sm font-medium text-slate-700">Requester *</span>
            <UserPicker name="requesterId" label="Requester" requesters />
            <FieldError name="requesterId" />
          </div>
          <Field label="Site" name="siteId" id="quick-site">
            <Select id="quick-site" name="siteId" options={sites} placeholder="— None —" />
          </Field>
          <Field label="Subject *" name="subject" id="quick-subject">
            <Input id="quick-subject" name="subject" maxLength={250} />
            <FieldError name="subject" />
          </Field>
          <Field label="Description" name="description" id="quick-description">
            <RichTextEditor id="quick-description" name="description" rows={5} />
          </Field>
          <button type="button" onClick={moreDetails} className="text-sm text-indigo-700 hover:underline">
            Add more details »
          </button>
        </ActionForm>
      ) : null}
    </dialog>
  );
}
