// Shared presentational components (server-safe: no hooks). The "Studio" look (Phase 434): Plus
// Jakarta Sans on a 16px root, controls with 6px corners and a thin line, white cards edged with a
// thin line on a lightly tinted frame, statuses and priorities as tinted pills.
import { ChevronLeft, Flame, Inbox } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { blankCell, cardTable } from "./card-table";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

// Class strings shared by the list and record kits (screens.tsx re-exports them). They live
// here so client components such as action-form.tsx can use them without an import cycle.

/** A list toolbar button: 32px tall, 13px medium text, a thin border. */
export const listToolButton =
  "inline-flex h-8 items-center gap-1.5 rounded border border-sd-input bg-white px-3 text-[0.8125rem] font-medium text-sd-text hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50";

/** An item of a record's action bar; works on a Link, a button or a summary. */
export const groupItem =
  "inline-flex h-8 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap bg-white px-3 text-[0.8125rem] font-medium text-sd-text hover:bg-slate-100 [&::-webkit-details-marker]:hidden";

/** A row of the Actions menu. */
export const menuItem =
  "flex min-h-9 w-full cursor-pointer list-none items-center gap-2 rounded px-3 py-1 text-left text-[0.8125rem] font-medium text-sd-title hover:bg-indigo-50 hover:text-indigo-700 [&::-webkit-details-marker]:hidden";

/** A list title: dark and medium weight, the accent on hover. */
export const rowTitleLink = "text-[0.875rem] font-medium text-sd-title hover:text-indigo-700";

/** A 16px icon link in a list row (edit, reply, note). */
export const rowIconLink = "inline-flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-indigo-50 hover:text-indigo-700";

/**
 * A page title block: an optional back link above the title, a short description under it and
 * the actions on the right. It sits on the frame with no bar behind it.
 */
export function PageHeader({ title, description, actions, back }: { title: string; description?: string; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="min-w-0">
        {back ? (
          <Link href={back.href} className="-ml-1 mb-1 inline-flex items-center gap-0.5 rounded px-1 text-[0.8125rem] text-sd-muted hover:text-sd-title">
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {back.label}
          </Link>
        ) : null}
        <h1 className="text-[1.375rem] font-semibold leading-8 tracking-[-0.015em] text-sd-title">{title}</h1>
        {description ? <p className="mt-0.5 text-[0.875rem] text-sd-muted">{description}</p> : null}
      </div>
      {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const buttonBase =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded px-4 text-[0.8125rem] font-semibold whitespace-nowrap transition-colors disabled:opacity-60 disabled:cursor-not-allowed";
const buttonVariants = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700",
  secondary: "border border-sd-input bg-white text-sd-text hover:bg-slate-100",
  danger: "bg-red-600 text-white hover:bg-red-700",
  ghost: "text-sd-muted hover:bg-slate-100 hover:text-sd-title",
} as const;
type Variant = keyof typeof buttonVariants;

export function Button({ variant = "primary", className, ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...props} className={cx(buttonBase, buttonVariants[variant], className)} />;
}

export function ButtonLink({ variant = "primary", className, ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...props} className={cx(buttonBase, buttonVariants[variant], className)} />;
}

/**
 * A file download that looks like a button. A plain link, not a client-side navigation: a
 * route that answers with a file leaves the router waiting, which holds up the page's next
 * server action.
 */
export function DownloadLink({ variant = "secondary", className, ...props }: ComponentProps<"a"> & { variant?: Variant }) {
  return <a download {...props} className={cx(buttonBase, buttonVariants[variant], className)} />;
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("rounded-lg bg-white shadow-card", className)} />;
}

/** A status pill's colours from its configured colour: a light tint and darker text (Phase 392: 4.5:1 or better for any usual colour, light and dark). */
export function pillStyle(color: string): CSSProperties {
  return {
    backgroundColor: `color-mix(in oklab, ${color} 15%, transparent)`,
    color: `color-mix(in oklab, ${color} 48%, var(--color-sd-title))`,
  };
}

/**
 * A status or priority with its configured colour, as a tinted pill. Phase 434: the two read apart by
 * their shape alone: statuses ("dot", and "flag" in lists) have small corners and a square mark,
 * priorities ("square") are round and lead with a small flame.
 */
export function Badge({ color, children, shape = "dot" }: { color?: string | null; children: ReactNode; shape?: "dot" | "square" | "flag" }) {
  if (!color) {
    return <span className="inline-flex h-6 items-center whitespace-nowrap rounded-sm bg-slate-100 px-2 text-xs font-semibold text-slate-600">{children}</span>;
  }
  if (shape === "square") {
    return (
      <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-bold" style={pillStyle(color)}>
        <Flame className="h-3 w-3 shrink-0" strokeWidth={2.4} aria-hidden />
        {children}
      </span>
    );
  }
  return (
    <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 text-xs font-semibold" style={pillStyle(color)}>
      <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: color }} aria-hidden />
      {children}
    </span>
  );
}

/** Phase 214: Compact rows (Table settings' Display density): less space above and below each cell. */
export const compactRows = "[&_td]:py-1.5";

export function Table({
  head,
  children,
  empty,
  flush,
  compact,
  sorted,
}: {
  head: ReactNode[];
  children: ReactNode;
  empty?: string;
  /** No card around it: the rows fill a page panel. Phase 393: on a phone each row is then a card. */
  flush?: boolean;
  /** Compact rows (the person's Display density). */
  compact?: boolean;
  /** Phase 356: the heads that sort the rows now, by their place in `head`, as `aria-sort` says it. */
  sorted?: Record<number, "ascending" | "descending">;
}) {
  // Rows may come as several lists (one per kind of row): an empty list is no row.
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  const Wrap = flush ? "div" : Card;
  return (
    <Wrap className="overflow-x-auto">
      <table data-density={compact ? "compact" : undefined} {...(flush ? cardTable(head) : {})} className={cx("min-w-full text-[0.8125rem]", flush && "sd-cards", compact && compactRows)}>
        <thead className={cx("border-b border-sd-border bg-sd-canvas text-left text-xs font-semibold text-sd-muted", flush && "border-t")}>
          <tr>
            {head.map((h, i) => (
              <th key={i} aria-sort={sorted?.[i]} className="h-10 whitespace-nowrap px-4 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-sd-border [&>tr:hover]:bg-indigo-50/40">
          {rows.length ? (
            children
          ) : (
            <tr>
              <td colSpan={head.length} className="px-4 py-10 text-center text-sd-muted">
                <EmptyNote>{empty ?? "Nothing here yet."}</EmptyNote>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Wrap>
  );
}

/** Phase 436: what an empty list says, under a quiet drawing of an empty tray. */
export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <span className="flex flex-col items-center gap-3">
      <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
        <Inbox className="h-[1.375rem] w-[1.375rem]" strokeWidth={1.6} />
      </span>
      <span className="max-w-md">{children}</span>
    </span>
  );
}

export function Td({ className, ...props }: ComponentProps<"td">) {
  return <td data-blank={blankCell(props.children) ? "" : undefined} {...props} className={cx("px-4 py-3 align-top", className)} />;
}

const inputClass =
  "mt-1 block w-full rounded border border-sd-input bg-white px-3 py-1 text-[0.875rem] leading-5 text-sd-title placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15";

/**
 * A labelled control. Inside an element with the `sd-form` class the label sits to the left of
 * the control; elsewhere it sits above.
 */
export function Field({
  label,
  name,
  id,
  error,
  hint,
  children,
}: {
  label: ReactNode;
  name: string;
  /** Element id when it differs from `name` (several forms on one page share field names). */
  id?: string;
  error?: string[];
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label id={`${id ?? name}-label`} htmlFor={id ?? name} className="field-label block text-[0.8125rem] font-semibold text-sd-text">
        {label}
      </label>
      <div className="field-control min-w-0">
        {children}
        {hint ? <p className="mt-1 text-xs text-sd-muted">{hint}</p> : null}
        {error?.map((e) => (
          <p key={e} data-field-error={name} className="mt-1 text-xs text-red-600">
            {e}
          </p>
        ))}
      </div>
    </div>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input id={props.name} {...props} className={cx(inputClass, "h-[2.375rem]", props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea id={props.name} rows={3} {...props} className={cx(inputClass, "py-1.5", props.className)} />;
}

/** Phase 295: the label of a stored choice its list no longer offers (switched off, removed or out of scope). */
export const UNLISTED_CHOICE_LABEL = "Current choice (not in this list)";

/**
 * A select. Phase 295: when its stored value (`defaultValue`) is not among the options (a choice
 * switched off or removed since), a browser shows the placeholder or the first option and posts that,
 * so a save cleared or changed it. The value is now listed as "Current choice (not in this list)" and
 * stays chosen. `keepUnlisted={false}` leaves it out (a list that depends on another field just changed).
 */
export function Select({
  options,
  placeholder,
  keepUnlisted = true,
  ...props
}: ComponentProps<"select"> & { options: { value: string; label: string }[]; placeholder?: string; keepUnlisted?: boolean }) {
  // A controlled select's value, else the stored one; a controlled one drops it once a listed value is picked.
  const held = props.value !== undefined ? props.value : props.defaultValue;
  const unlisted = keepUnlisted && !props.multiple && typeof held === "string" && held !== "" && !options.some((o) => o.value === held) ? held : null;
  return (
    <select id={props.name} {...props} className={cx(inputClass, "h-[2.375rem]", props.className)}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {unlisted ? <option value={unlisted}>{UNLISTED_CHOICE_LABEL}</option> : null}
    </select>
  );
}

export function Checkbox({ label, ...props }: ComponentProps<"input"> & { label: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[0.875rem] text-sd-text">
      <input type="checkbox" {...props} className="h-4 w-4 rounded border-sd-input accent-indigo-600" />
      {label}
    </label>
  );
}

export function FormError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-[0.8125rem] font-medium text-red-700">
      {message}
    </p>
  ) : null;
}
