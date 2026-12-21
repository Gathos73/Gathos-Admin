"use client";

import { useRef, useState } from "react";
import { PlanDescription } from "../lib/plan-description.mjs";

type Props = {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  placeholder?: string;
  describedBy?: string;
  invalid?: boolean;
};

export function MarkdownField({ name, label, value, onChange, disabled, readOnly, required, placeholder, describedBy, invalid }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);

  function insert(before: string, after: string, example: string, block = false) {
    const area = input.current;
    if (!area) return;
    const start = area.selectionStart;
    const end = area.selectionEnd;
    const selected = value.slice(start, end) || example;
    const prefix = block && start > 0 && value[start - 1] !== "\n" ? "\n" : "";
    const formatted = block ? selected.split("\n").map(line => before + line).join("\n") : before + selected + after;
    onChange(value.slice(0, start) + prefix + formatted + value.slice(end));
    requestAnimationFrame(() => {
      area.focus();
      const cursor = start + prefix.length + before.length;
      area.setSelectionRange(cursor, cursor + selected.length);
    });
  }

  if (readOnly) return <PlanDescription>{value}</PlanDescription>;

  return <div className="markdown-field">
    <div className="markdown-field-toolbar" role="group" aria-label={`${label} formatting`}>
      <button className="button" type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>Write</button>
      <button className="button" type="button" aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button>
      {!preview && <>
        <button className="button" type="button" disabled={disabled} onClick={() => insert("**", "**", "bold text")} aria-label="Bold"><strong>B</strong></button>
        <button className="button" type="button" disabled={disabled} onClick={() => insert("*", "*", "italic text")} aria-label="Italic"><em>I</em></button>
        <button className="button" type="button" disabled={disabled} onClick={() => insert("### ", "", "Heading", true)}>Heading</button>
        <button className="button" type="button" disabled={disabled} onClick={() => insert("- ", "", "Included feature", true)}>Bullet list</button>
        <button className="button" type="button" disabled={disabled} onClick={() => insert("1. ", "", "First item", true)}>Numbered list</button>
        <button className="button" type="button" disabled={disabled} onClick={() => insert("[", "](https://example.com)", "Link text")}>Link</button>
      </>}
    </div>
    {preview ? <div className="markdown-field-preview" role="region" aria-label={`${label} preview`}>
      {value.trim() ? <PlanDescription>{value}</PlanDescription> : <p className="form-help">Nothing to preview yet.</p>}
    </div> : <textarea ref={input} name={name} aria-label={label} aria-describedby={describedBy}
      aria-invalid={invalid} disabled={disabled} required={required} placeholder={placeholder}
      value={value} rows={8} onChange={event => onChange(event.target.value)} />}
  </div>;
}
