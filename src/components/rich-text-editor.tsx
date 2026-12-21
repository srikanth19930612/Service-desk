"use client";

import Mention from "@tiptap/extension-mention";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { htmlFieldName, RICH_TEXT_EDITED, RICH_TEXT_INSERT, textToHtml } from "@/lib/rich-text/text";

type Person = { id: string; name: string };
type Suggest = { items: Person[]; active: number; pick: (p: Person) => void };

/** Transaction meta: a change the page made (a new starting text), not the person's typing. */
const FROM_PAGE = "richTextFromPage";

/**
 * What the @ list reads while someone types, outside React's rendering: the people offered and
 * the open list. The component keeps one in state and points it at its setter.
 */
class MentionBridge {
  people: Person[] = [];
  suggest: Suggest | null = null;
  private show: (s: Suggest | null) => void = () => {};
  connect(people: Person[], show: (s: Suggest | null) => void) {
    this.people = people;
    this.show = show;
  }
  open(s: Suggest | null) {
    this.suggest = s;
    this.show(s);
  }
}

/** @ mentions: @[Name] in the text (the server's token), the person's id in the node. */
function mentionExtension(bridge: MentionBridge, whenKind: string | undefined) {
  const list = (items: Person[], command: (attrs: { id: string; label: string }) => void): Suggest => ({ items, active: 0, pick: (p) => command({ id: p.id, label: p.name }) });
  return Mention.configure({
    renderText: ({ node }) => `@[${node.attrs.label ?? node.attrs.id}]`,
    renderHTML: ({ node }) => ["span", { "data-mention": node.attrs.id, class: "font-medium text-indigo-700" }, `@[${node.attrs.label ?? node.attrs.id}]`],
    suggestion: {
      char: "@",
      allowSpaces: true,
      allow: ({ editor }) => {
        if (!whenKind) return true;
        const form = (editor.view.dom as HTMLElement).closest("form");
        return (form?.elements.namedItem("kind") as HTMLInputElement | null)?.value === whenKind;
      },
      items: ({ query }) => bridge.people.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 6),
      render: () => ({
        onStart: (props) => bridge.open(list(props.items as Person[], props.command)),
        onUpdate: (props) => bridge.open(list(props.items as Person[], props.command)),
        onKeyDown: ({ event }) => {
          const s = bridge.suggest;
          if (!s?.items.length) return false;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            const step = event.key === "ArrowDown" ? 1 : s.items.length - 1;
            bridge.open({ ...s, active: (s.active + step) % s.items.length });
            return true;
          }
          if (event.key === "Enter" || event.key === "Tab") {
            s.pick(s.items[s.active]);
            return true;
          }
          if (event.key === "Escape") {
            bridge.open(null);
            return true;
          }
          return false;
        },
        onExit: () => bridge.open(null),
      }),
    },
  });
}

/** What the form posts, read from the editor. */
function readEditor(editor: Editor) {
  const empty = editor.isEmpty;
  const ids: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "mention" && node.attrs.id && !ids.includes(node.attrs.id)) ids.push(node.attrs.id);
  });
  return { empty, html: empty ? "" : editor.getHTML(), text: empty ? "" : editor.getText({ blockSeparator: "\n\n" }), ids };
}

/**
 * Phase 169: the rich-text editor. It posts two fields: `name`, the plain text (form rules,
 * required checks and older parsing read it), and `<name>Html`, the formatting. The server
 * cleans the HTML and derives the plain text again (src/lib/rich-text/sanitize.ts), so neither
 * is trusted. Put it inside a <Field> with the same `id` (or `name`): the label names it.
 */
export function RichTextEditor({
  name,
  id,
  initialHtml = "",
  rows = 5,
  required,
  disabled,
  mentionPeople,
  mentionWhenKind,
}: {
  name: string;
  /** The Field's id when it differs from `name`. */
  id?: string;
  /** Sanitized HTML, or plain text made into HTML with editorHtml(). */
  initialHtml?: string;
  rows?: number;
  required?: boolean;
  disabled?: boolean;
  /** People offered after @ (only while the form's `kind` field equals mentionWhenKind, when set). */
  mentionPeople?: Person[];
  mentionWhenKind?: string;
}) {
  const fieldId = id ?? name;
  const listId = useId();
  const [html, setHtml] = useState(initialHtml);
  const [text, setText] = useState("");
  const [mentionIds, setMentionIds] = useState<string[]>([]);
  const [invalid, setInvalid] = useState(false);
  // Whether the person changed the text since it was last set from the page.
  const [edited, setEdited] = useState(false);
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [bridge] = useState(() => new MentionBridge());
  const wrapper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bridge.connect(mentionPeople ?? [], setSuggest);
  }, [bridge, mentionPeople]);

  const sync = useCallback((editor: Editor) => {
    const now = readEditor(editor);
    setHtml(now.html);
    setText(now.text);
    setMentionIds(now.ids);
    if (!now.empty) setInvalid(false);
  }, []);

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    content: initialHtml,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        trailingNode: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["mailto"], HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } },
      }),
      ...(mentionPeople ? [mentionExtension(bridge, mentionWhenKind)] : []),
    ],
    editorProps: {
      attributes: {
        id: fieldId,
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": `${fieldId}-label`,
        ...(required ? { "aria-required": "true" } : {}),
        class: "rich-text rich-text-editor px-3 py-2 text-sm focus:outline-none",
        style: `min-height:${Math.max(2, rows) * 1.5}rem`,
      },
    },
    onCreate: ({ editor: e }) => sync(e),
    onUpdate: ({ editor: e, transaction }) => {
      if (!transaction.getMeta(FROM_PAGE)) setEdited(true);
      sync(e);
    },
  });

  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e?.isActive("bold") ?? false,
      italic: e?.isActive("italic") ?? false,
      underline: e?.isActive("underline") ?? false,
      strike: e?.isActive("strike") ?? false,
      bulletList: e?.isActive("bulletList") ?? false,
      orderedList: e?.isActive("orderedList") ?? false,
      blockquote: e?.isActive("blockquote") ?? false,
      code: e?.isActive("code") ?? false,
      link: e?.isActive("link") ?? false,
    }),
  });

  // A form reset (React resets a form after its action) puts the editor back as it started.
  useEffect(() => {
    const form = wrapper.current?.closest("form");
    if (!form || !editor) return;
    const reset = () => {
      editor.commands.setContent(initialHtml, { emitUpdate: false });
      sync(editor);
      setInvalid(false);
      setEdited(false);
    };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [editor, initialHtml, sync]);

  // A new starting text from the page (it refreshed after an action, such as a solution added to
  // the resolution) shows while the person has not edited, as a text box's default value does.
  useEffect(() => {
    if (!editor || edited) return;
    if (editor.getHTML() !== initialHtml && !(editor.isEmpty && !initialHtml)) {
      // Marked as the page's own change: the update handler syncs it without counting an edit.
      editor.chain().setMeta(FROM_PAGE, true).setContent(initialHtml, { emitUpdate: true }).run();
    }
  }, [editor, initialHtml, edited]);

  // Phase 397: tells the form the person is writing (see components/as-drawn.tsx).
  useEffect(() => {
    if (edited) wrapper.current?.dispatchEvent(new CustomEvent(RICH_TEXT_EDITED, { bubbles: true }));
  }, [edited]);

  useEffect(() => {
    // No update event: switching editability is not an edit.
    if (editor && editor.isEditable === Boolean(disabled)) editor.setEditable(!disabled, false);
  }, [editor, disabled]);

  // A template picked beside the editor: its text is added at the end, as with a text box.
  useEffect(() => {
    const box = wrapper.current;
    if (!box || !editor) return;
    const insert = (e: Event) => {
      const added = (e as CustomEvent<{ text?: string }>).detail?.text ?? "";
      if (!added.trim()) return;
      if (editor.isEmpty) editor.commands.setContent(textToHtml(added));
      else editor.commands.insertContentAt(editor.state.doc.content.size, textToHtml(added));
      editor.commands.focus("end");
      sync(editor);
    };
    box.addEventListener(RICH_TEXT_INSERT, insert);
    return () => box.removeEventListener(RICH_TEXT_INSERT, insert);
  }, [editor, sync]);

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const openLink = () => {
    setLinkValue((editor?.getAttributes("link").href as string | undefined) ?? "");
    setLinkOpen(true);
  };
  const applyLink = () => {
    if (!editor) return;
    const raw = linkValue.trim();
    const href = !raw ? "" : /^(https?:|mailto:)/i.test(raw) ? raw : raw.includes("@") && !raw.includes("/") ? `mailto:${raw}` : `https://${raw}`;
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!href) chain.unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive("link")) chain.insertContent({ type: "text", text: raw, marks: [{ type: "link", attrs: { href } }] }).run();
    else chain.setLink({ href }).run();
    setLinkOpen(false);
  };
  const onLinkKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyLink();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setLinkOpen(false);
      editor?.commands.focus();
    }
  };

  const tool = (label: string, glyph: string, on: boolean, run: () => void, extra = "") => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={disabled || !editor}
      // A click keeps the caret in the text, so typing goes on at once (keyboard use still tabs here).
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={`h-7 min-w-7 rounded px-1.5 text-[0.8125rem] leading-none ${on ? "bg-indigo-100 text-indigo-800" : "text-sd-text hover:bg-slate-100"} disabled:opacity-40 ${extra}`}
    >
      {glyph}
    </button>
  );
  const c = () => editor!.chain().focus();

  return (
    <div ref={wrapper} className="relative" data-rich-text={name}>
      <div className={`rounded-md border bg-white ${invalid ? "border-red-500" : "border-sd-input"} focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500`}>
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-sd-border px-1.5 py-1">
          {tool("Bold", "B", active?.bold ?? false, () => c().toggleBold().run(), "font-bold")}
          {tool("Italic", "I", active?.italic ?? false, () => c().toggleItalic().run(), "italic")}
          {tool("Underline", "U", active?.underline ?? false, () => c().toggleUnderline().run(), "underline")}
          {tool("Strikethrough", "S", active?.strike ?? false, () => c().toggleStrike().run(), "line-through")}
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-sd-border" />
          {tool("Bulleted list", "• List", active?.bulletList ?? false, () => c().toggleBulletList().run())}
          {tool("Numbered list", "1. List", active?.orderedList ?? false, () => c().toggleOrderedList().run())}
          {tool("Quote", "“ ”", active?.blockquote ?? false, () => c().toggleBlockquote().run())}
          {tool("Inline code", "</>", active?.code ?? false, () => c().toggleCode().run(), "font-mono")}
          {tool("Insert link", "Link", active?.link ?? false, openLink)}
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-sd-border" />
          {tool("Clear formatting", "Tx", false, () => c().unsetAllMarks().clearNodes().run())}
        </div>
        {linkOpen ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-sd-border px-2 py-1.5">
            <input
              type="text"
              aria-label="Link address"
              placeholder="https://… or name@example.com"
              value={linkValue}
              onChange={(e) => setLinkValue(e.target.value)}
              onKeyDown={onLinkKey}
              autoFocus
              className="h-7 min-w-0 flex-1 rounded border border-sd-input px-2 text-sm"
            />
            <button type="button" onClick={applyLink} className="h-7 rounded bg-indigo-600 px-2.5 text-xs font-semibold text-white">
              Apply link
            </button>
            <button
              type="button"
              onClick={() => {
                editor?.chain().focus().extendMarkRange("link").unsetLink().run();
                setLinkOpen(false);
              }}
              className="h-7 rounded px-2 text-xs text-sd-text hover:bg-slate-100"
            >
              Remove link
            </button>
          </div>
        ) : null}
        <EditorContent editor={editor} />
      </div>
      {suggest?.items.length ? (
        <ul id={listId} role="listbox" aria-label="People to mention" className="absolute z-30 mt-1 w-64 rounded border border-sd-border bg-white py-1 text-sm shadow-lg">
          {suggest.items.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === suggest.active}
              onMouseDown={(e) => {
                e.preventDefault();
                suggest.pick(p);
              }}
              className={i === suggest.active ? "cursor-pointer bg-indigo-50 px-3 py-1.5" : "cursor-pointer px-3 py-1.5 hover:bg-slate-50"}
            >
              {p.name}
            </li>
          ))}
        </ul>
      ) : null}
      {/* The plain text, under the field's own name: form rules and required checks read it. */}
      <input
        type="text"
        name={name}
        value={text}
        required={required}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          // A form rule set the value: show it in the editor.
          if (editor && e.target.value !== text) {
            editor.commands.setContent(textToHtml(e.target.value), { emitUpdate: false });
            sync(editor);
          }
        }}
        onInvalid={(e) => {
          e.preventDefault();
          setInvalid(true);
          editor?.commands.focus();
        }}
      />
      <input type="hidden" name={htmlFieldName(name)} value={html} disabled={disabled} />
      {mentionIds.map((mid) => (
        <input key={mid} type="hidden" name="mentionIds" value={mid} />
      ))}
      {invalid ? (
        <p role="alert" className="mt-1 text-xs text-red-600">
          Fill in this field.
        </p>
      ) : null}
    </div>
  );
}
