"use client";

// Phase 513: one automation's settings: when, about what and to whom, as buttons to press. Every
// change asks the server what would go out now, so the number of mails is known before it is on.
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { MultiUserPicker } from "@/components/multi-user-picker";
import { Button, cx, Input } from "@/components/ui";
import { and, kindOf, RECIPIENTS, type FieldDef, type Params } from "@/lib/automation-manager/catalogue";
import { previewAction, removeAutomationAction, sampleAction, saveAutomationAction, testAction, type PreviewState } from "./actions";

type Person = { id: string; name: string; email: string };

const chip =
  "inline-flex min-h-8 cursor-pointer select-none items-center rounded-full border border-sd-input bg-white px-3 text-[0.8125rem] text-sd-text hover:bg-slate-50 has-checked:border-indigo-500 has-checked:bg-indigo-50 has-checked:font-semibold has-checked:text-indigo-700 has-focus-visible:ring-2 has-focus-visible:ring-indigo-500";

function Chips({ field, value }: { field: FieldDef; value: string | string[] }) {
  const on = Array.isArray(value) ? value : [value];
  return (
    <div className="flex flex-wrap gap-1.5">
      {field.options!.map((o) => (
        <label key={o.value} className={chip}>
          <input type={field.type === "multi" ? "checkbox" : "radio"} name={`p_${field.name}`} value={o.value} defaultChecked={on.includes(o.value)} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

const n = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`;

export function AutomationEditor({ kindKey, id, name, params, recipients, people, isOn, managementCount, saved }: { kindKey: string; id: string | null; name: string; params: Params; recipients: string[]; people: Person[]; isOn: boolean; managementCount: number; saved: boolean }) {
  const kind = kindOf(kindKey)!;
  const box = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<PreviewState | "looking">("looking");
  const [mail, setMail] = useState<{ subject: string; html: string } | "none" | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef(0);

  const form = () => new FormData(box.current!.querySelector("form")!);
  const look = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const current = box.current?.querySelector("form");
      if (!current) return;
      const turn = ++asked.current;
      const found = await previewAction(kindKey, id, new FormData(current));
      // Only the newest answer counts: an older one may come in late.
      if (turn === asked.current) setPreview(found);
    }, 300);
  }, [kindKey, id]);

  // People are added and taken away without an event of the form's own, so the hidden boxes are watched.
  useEffect(() => {
    look();
    const watched = box.current;
    if (!watched) return;
    const seen = new MutationObserver((changes) => {
      if (changes.some((c) => [...c.addedNodes, ...c.removedNodes].some((x) => x instanceof HTMLInputElement && x.type === "hidden"))) look();
    });
    seen.observe(watched, { childList: true, subtree: true });
    return () => {
      seen.disconnect();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [look]);

  return (
    <div ref={box} onChange={look} className="rounded-lg bg-white p-4 shadow-card" data-editor={kindKey}>
      <h2 className="text-base font-semibold text-sd-title">{name}</h2>
      <p className="mt-0.5 text-[0.8125rem] text-sd-muted">{kind.why}</p>
      {saved ? (
        <p role="status" className="mt-3 rounded-md bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
          {isOn ? "Saved and switched on." : "Saved. It is still switched off."}
        </p>
      ) : null}
      <ActionForm action={saveAutomationAction.bind(null, kindKey, id)} hideSubmit className="mt-4 space-y-4">
        {kind.fields.map((f) => (
          <fieldset key={f.name}>
            <legend className="mb-1.5 text-[0.8125rem] font-semibold text-sd-text">{f.label}</legend>
            {f.type === "time" ? <Input type="time" name={`p_${f.name}`} aria-label={f.label} defaultValue={String(params[f.name])} className="!mt-0 !w-36" /> : <Chips field={f} value={params[f.name]} />}
            {f.hint ? <p className="mt-1 text-xs text-sd-muted">{f.hint}</p> : null}
            <FieldError name={f.name} />
          </fieldset>
        ))}
        <fieldset>
          <legend className="mb-1.5 text-[0.8125rem] font-semibold text-sd-text">Who gets the mail</legend>
          <div className="flex flex-wrap gap-1.5">
            {kind.recipients.map((r) => (
              <label key={r} className={chip}>
                <input type="checkbox" name="to" value={r} defaultChecked={recipients.includes(r)} className="sr-only" />
                {RECIPIENTS[r]}
                {r === "management" ? ` (${managementCount})` : ""}
              </label>
            ))}
          </div>
          <FieldError name="to" />
          <div className="mt-3">
            <p className="mb-1 text-xs text-sd-muted">Other people, by name</p>
            <MultiUserPicker name="person" label="Other people" initial={people} />
          </div>
          <FieldError name="person" />
        </fieldset>
        <details>
          <summary className="cursor-pointer text-[0.8125rem] font-semibold text-indigo-700">Give it a name of its own</summary>
          <Input name="name" aria-label="Name" defaultValue={name} maxLength={120} />
        </details>

        <PreviewBox preview={preview} list={kind.timing === "list"} isOn={isOn} what={kindKey} />

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" name="intent" value={isOn ? "save" : "on"}>
            {isOn ? "Save" : "Save and switch on"}
          </Button>
          {isOn ? null : (
            <Button type="submit" name="intent" value="save" variant="secondary">
              Save only
            </Button>
          )}
        </div>
      </ActionForm>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-sd-border pt-3">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => start(async () => setMail((await sampleAction(kindKey, form())) ?? "none"))}>
          See the mail
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => start(async () => setSaid((await testAction(kindKey, form())).message))}>
          Send me a test
        </Button>
        {id ? <ConfirmButton action={removeAutomationAction.bind(null, id)} label="Remove" confirm="Remove this automation? Its settings go; what it sent stays under What was sent." /> : null}
      </div>
      {said ? (
        <p role="status" className="mt-2 text-[0.8125rem] text-sd-text">
          {said}
        </p>
      ) : null}
      {mail === "none" ? (
        <p role="status" className="mt-2 text-[0.8125rem] text-sd-text">
          There is nothing to tell right now, so there is no mail to show.
        </p>
      ) : mail ? (
        <MailDialog mail={mail} onClose={() => setMail(null)} />
      ) : null}
    </div>
  );
}

/** What switching it on would do, in numbers. */
function PreviewBox({ preview, list, isOn, what }: { preview: PreviewState | "looking"; list: boolean; isOn: boolean; what: string }) {
  if (preview === "looking") return <div className="min-h-16 rounded-md border border-sd-border bg-slate-50 px-3 py-2.5 text-[0.8125rem] text-sd-muted">Looking at what would be sent…</div>;
  if (!preview) return <div className="min-h-16 rounded-md border border-sd-border bg-slate-50 px-3 py-2.5 text-[0.8125rem] text-sd-muted">Choose the settings above to see what would be sent.</div>;
  const none = !preview.people.length;
  const names = preview.people.length > 4 ? `${preview.people.slice(0, 3).join(", ")} and ${preview.people.length - 3} more` : and(preview.people);
  const lines = n(preview.items, "line");
  return (
    <div data-preview className={cx("rounded-md border px-3 py-2.5 text-[0.8125rem]", none && preview.items ? "border-amber-200 bg-amber-50 text-amber-900" : "border-indigo-200 bg-indigo-50 text-sd-text")}>
      <p className="font-semibold">{list ? `${isOn ? "Next" : "First"} mail: ${preview.next ?? "no time fits"}` : isOn ? "It is watching now" : "Watches from the moment you switch it on"}</p>
      {preview.noManagement ? (
        <p className="text-amber-800">The Management list is empty: choose its people at the top of the page.</p>
      ) : list ? (
        preview.items ? (
          none ? (
            <p>Today it has {lines}, but nobody to send it to.</p>
          ) : (
            <p>
              Today it would be {n(preview.mails, "mail")} to {names}, with {lines}
              {what === "summary.daily" ? " of numbers" : ""}.
            </p>
          )
        ) : preview.told ? (
          <p>Nothing new to tell today: {n(preview.told, "line")} went out already.</p>
        ) : (
          <p>Today there is nothing to tell. No mail goes out on a day without anything.</p>
        )
      ) : (
        <p>
          {preview.items ? `${preview.items} ${preview.span}. ${isOn ? "" : "Those are not mailed, only new ones. "}${names ? `They would go to ${names}.` : ""}` : `None ${preview.span}.`}
        </p>
      )}
      {preview.nobody && !none ? <p className="text-amber-800">{n(preview.nobody, "line")} would reach nobody: no owner or technician is set there.</p> : null}
    </div>
  );
}

function MailDialog({ mail, onClose }: { mail: { subject: string; html: string }; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-label="The mail" className="m-auto h-[min(48rem,92dvh)] w-[min(44rem,96vw)] rounded-lg bg-white p-0 shadow-pop backdrop:bg-black/40">
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-sd-border px-4 py-3">
          <p className="min-w-0 text-[0.875rem]">
            <span className="block text-xs text-sd-muted">Subject</span>
            <span className="font-semibold text-sd-title">{mail.subject}</span>
          </p>
          <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>
            Close
          </Button>
        </div>
        {/* Nothing in it runs or loads: it is only looked at. */}
        <iframe title="The mail" sandbox="" srcDoc={mail.html} className="min-h-0 w-full flex-1 border-0 bg-white" />
      </div>
    </dialog>
  );
}
