// Shared presentational components (server-safe: no hooks). The look follows ServiceDesk
// Plus Cloud: 13px type, 30px controls with 4px corners, grey table heads on a light canvas.
import { ChevronLeft, Flag } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

// Class strings shared by the list and record kits (screens.tsx re-exports them). They live
// here so client components such as action-form.tsx can use them without an import cycle.

/** A list toolbar button: 25px tall, 12px regular text, 1px grey border, 4px corners. */
export const listToolButton =
  "inline-flex h-[1.6667rem] items-center gap-1 rounded border border-sd-input bg-white px-2.5 text-[0.8rem] font-normal text-sd-text hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

/** An item of a record's joined action group; works on a Link, a button or a summary. */
export const groupItem =
  "inline-flex h-[1.7333rem] cursor-pointer list-none items-center gap-1 whitespace-nowrap bg-white px-2.5 text-[0.8667rem] font-normal text-sd-text hover:bg-slate-50 [&::-webkit-details-marker]:hidden";

/** A row of the Actions menu. */
export const menuItem =
  "flex h-[1.9333rem] w-full cursor-pointer list-none items-center gap-2 px-3 text-left text-[0.8667rem] text-sd-title hover:bg-slate-50 [&::-webkit-details-marker]:hidden";

/** A dark list title that turns blue on hover. */
export const rowTitleLink = "text-[0.9333rem] font-normal text-sd-title hover:text-indigo-700 hover:underline";

/** A 16px icon link in a list row (edit, reply, note). */
export const rowIconLink = "inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-indigo-700";

/**
 * The reference's page header: a white bar across the top of the content with the title,
 * a back control when the page belongs to a list, and the actions on the right. It pulls
 * itself to the edges of the padded content area when it is the first thing on the page.
 */
export function PageHeader({ title, description, actions, back }: { title: string; description?: string; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="-mx-4 mb-4 flex flex-wrap items-center gap-3 border-b border-sd-border bg-white px-4 py-2.5 first:-mt-4 md:-mx-6 md:px-6 md:first:-mt-6">
      {back ? (
        <Link href={back.href} className="-ml-2 inline-flex h-[2rem] items-center gap-0.5 whitespace-nowrap rounded px-2 text-[0.8667rem] text-slate-600 hover:bg-slate-100">
          <ChevronLeft className="h-4 w-4" aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div className="min-w-0">
        <h1 className="text-lg font-semibold leading-7 text-sd-title">{title}</h1>
        {description ? <p className="text-[0.8667rem] text-sd-muted">{description}</p> : null}
      </div>
      {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const buttonBase =
  "inline-flex h-[2rem] items-center justify-center gap-1.5 rounded px-3 text-[0.8667rem] font-medium whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed";
const buttonVariants = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700",
  secondary: "border border-sd-input bg-white text-slate-700 hover:bg-slate-50",
  danger: "bg-red-600 text-white hover:bg-red-700",
  ghost: "text-slate-600 hover:bg-slate-100",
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
  return <div {...props} className={cx("rounded-lg border border-sd-border bg-white", className)} />;
}

/**
 * A status or priority: a coloured marker and the name, as the reference shows them. The
 * marker is a dot (default), a small square (priorities) or a flag (statuses in lists).
 */
export function Badge({ color, children, shape = "dot" }: { color?: string | null; children: ReactNode; shape?: "dot" | "square" | "flag" }) {
  return color ? (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[0.8667rem] text-slate-700">
      {shape === "flag" ? (
        <Flag className="h-[0.8rem] w-[0.8rem] shrink-0" color={color} fill={color} aria-hidden />
      ) : shape === "square" ? (
        <span className="h-[8px] w-[8px] shrink-0 rounded-[1px]" style={{ backgroundColor: color }} aria-hidden />
      ) : (
        <span className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      )}
      {children}
    </span>
  ) : (
    <span className="inline-flex items-center whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">{children}</span>
  );
}

export function Table({ head, children, empty, flush }: { head: ReactNode[]; children: ReactNode; empty?: string; /** No card around it: the rows fill a page panel. */ flush?: boolean }) {
  // Rows may come as several lists (one per kind of row): an empty list is no row.
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  const Wrap = flush ? "div" : Card;
  return (
    <Wrap className={flush ? "overflow-x-auto" : "overflow-x-auto"}>
      <table className="min-w-full text-[0.8667rem]">
        <thead className={cx("border-b border-sd-border bg-sd-canvas text-left text-[0.8rem] font-semibold text-sd-muted", flush && "border-t")}>
          <tr>
            {head.map((h, i) => (
              <th key={i} className="h-[2.6rem] border-r border-sd-border px-2.5 font-semibold last:border-r-0">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-sd-border [&>tr:hover]:bg-sd-canvas">
          {rows.length ? (
            children
          ) : (
            <tr>
              <td colSpan={head.length} className="px-4 py-8 text-center text-sd-muted">
                {empty ?? "Nothing here yet."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Wrap>
  );
}

export function Td({ className, ...props }: ComponentProps<"td">) {
  return <td {...props} className={cx("px-3 py-3 align-top", className)} />;
}

const inputClass =
  "mt-1 block w-full rounded border border-sd-input bg-white px-2.5 py-1 text-[0.8667rem] leading-5 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200";

/**
 * A labelled control. Inside an element with the `sd-form` class the label sits to the left of
 * the control, as on the reference's forms; elsewhere it sits above.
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
      <label htmlFor={id ?? name} className="field-label block text-[0.8667rem] font-medium text-sd-muted">
        {label}
      </label>
      <div className="field-control min-w-0">
        {children}
        {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
        {error?.map((e) => (
          <p key={e} className="mt-1 text-xs text-red-600">
            {e}
          </p>
        ))}
      </div>
    </div>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input id={props.name} {...props} className={cx(inputClass, "h-[2rem]", props.className)} />;
}

export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea id={props.name} rows={3} {...props} className={cx(inputClass, "py-1.5", props.className)} />;
}

export function Select({
  options,
  placeholder,
  ...props
}: ComponentProps<"select"> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <select id={props.name} {...props} className={cx(inputClass, "h-[2rem]", props.className)}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({ label, ...props }: ComponentProps<"input"> & { label: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[0.8667rem] text-slate-700">
      <input type="checkbox" {...props} className="h-4 w-4 rounded border-sd-input accent-indigo-600" />
      {label}
    </label>
  );
}

export function FormError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="rounded bg-red-50 px-3 py-2 text-[0.8667rem] text-red-700">
      {message}
    </p>
  ) : null;
}
