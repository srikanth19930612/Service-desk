"use client";

import { Paperclip, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { cx } from "@/components/ui";

/**
 * The reference's attachment box: drag files onto it or pick them with the file input
 * inside it. Dropped files join the input's own list, so the form posts them as usual;
 * the list below the box names each file and can take one out again.
 */
export function FileDrop({ id, name = "files", ariaLabel }: { id: string; name?: string; ariaLabel?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<File[]>([]);

  // A sent form is reset (React does it after a server action): forget the chosen files too.
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const clear = () => setFiles([]);
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);

  // Put a new list on the input (a FileList is read-only, a DataTransfer builds one).
  function setList(next: File[]) {
    const el = input.current;
    if (!el) return;
    const dt = new DataTransfer();
    for (const f of next) dt.items.add(f);
    el.files = dt.files;
    setFiles(next);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length) setList([...files, ...dropped]);
  }

  return (
    <div className="mt-1">
      <div
        data-dropzone
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cx(
          "flex flex-wrap items-center gap-2 rounded border border-dashed px-3 py-2.5 text-[0.8667rem]",
          over ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-sd-input bg-white text-slate-600",
        )}
      >
        <Paperclip className="h-4 w-4 shrink-0" aria-hidden />
        <span>{over ? "Drop files here" : "Drag and drop files here, or"}</span>
        <input
          ref={input}
          id={id}
          name={name}
          type="file"
          multiple
          aria-label={ariaLabel}
          onChange={(e) => setFiles(Array.from(e.currentTarget.files ?? []))}
          className="block min-w-0 max-w-full text-sm"
        />
      </div>
      {files.length ? (
        <ul aria-label="Chosen files" className="mt-1.5 space-y-0.5 text-[0.8667rem] text-sd-text">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-1.5">
              <span className="truncate">{f.name}</span>
              <span className="text-xs text-slate-500">{Math.max(1, Math.round(f.size / 1024))} KB</span>
              <button type="button" onClick={() => setList(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-sd-text">
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
