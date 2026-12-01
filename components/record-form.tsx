"use client";

import { Fragment, type FormEvent, type ReactNode, useMemo, useState } from "react";
import { readOnlyFields } from "../lib/readonly-fields";
import { ReadOnlyItemList, selectedItemsFromRecord } from "./readonly-item-list";
import { RelationField } from "./relation-field";
import { MarkdownField } from "./markdown-field";

import type {
  JsonObject,
  JsonValue,
  ResourceConfig,
  ResourceField,
  ResourceRecord,
} from "../lib/types";

type FormMode = "create" | "edit";
type FormValue = string | boolean;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function dateTimeLocalValue(value: JsonValue | undefined): string {
  if (!value) return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function initialFieldValue(field: ResourceField, record?: ResourceRecord): FormValue {
  const value = record?.[field.name] ?? field.defaultValue;
  if (field.kind === "boolean") return Boolean(value);
  if (field.kind === "json" || field.kind === "relations") {
    if (value === undefined || value === null) return "";
    return JSON.stringify(value, null, 2);
  }
  if (field.kind === "datetime") return dateTimeLocalValue(value);
  if (value !== undefined && value !== null) return String(value);
  if (field.kind === "select" && field.required) return field.options?.[0]?.value ?? "";
  return "";
}

function fieldPayloadValue(
  field: ResourceField,
  value: FormValue,
): { value?: JsonValue; error?: string } {
  if (field.kind === "boolean") return { value: Boolean(value) };
  const raw = field.kind === "password" || field.kind === "markdown" ? String(value) : String(value).trim();

  if (!raw || (field.kind === "markdown" && !raw.trim())) {
    if (field.required) return { error: `${field.label} is required.` };
    return field.nullable ? { value: null } : {};
  }

  if (field.minLength !== undefined && raw.length < field.minLength) {
    return { error: `${field.label} must be at least ${field.minLength} characters.` };
  }
  if (field.maxLength !== undefined && raw.length > field.maxLength) {
    return { error: `${field.label} must be at most ${field.maxLength} characters.` };
  }

  if (field.kind === "number") {
    const number = Number(raw);
    if (!Number.isFinite(number)) return { error: `${field.label} must be a number.` };
    if (field.integer && !Number.isInteger(number)) {
      return { error: `${field.label} must be a whole number.` };
    }
    if (field.min !== undefined && number < field.min) {
      return { error: `${field.label} must be at least ${field.min}.` };
    }
    if (field.max !== undefined && number > field.max) {
      return { error: `${field.label} must be at most ${field.max}.` };
    }
    return { value: number };
  }
  if (field.kind === "json" || field.kind === "relations") {
    try {
      const parsed = JSON.parse(raw) as JsonValue;
      if (field.jsonObject && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) {
        return { error: `${field.label} must be a JSON object.` };
      }
      return { value: parsed };
    } catch {
      return { error: `${field.label} must contain valid JSON.` };
    }
  }
  if (field.kind === "datetime") {
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return { error: `${field.label} is not a valid date.` };
    return { value: date.toISOString() };
  }
  if (field.kind === "email" && !EMAIL_PATTERN.test(raw)) {
    return { error: `${field.label} must be a valid email address.` };
  }
  return { value: raw };
}

function readOnlyRelationLabel(field: ResourceField, record: ResourceRecord | undefined, value: string): string {
  const option = field.options?.find((option) => option.value === value);
  if (option) return option.label;
  // Names for referenced rows ship with the record (e.g. product_id -> product_name).
  const base = field.name.replace(/_id$/, "");
  const name = record?.[`${base}_name`];
  const code = record?.[`${base}_code`];
  if (!name) return value;
  return code ? `${String(name)} (${String(code)})` : String(name);
}

interface RecordFormProps {
  children?: ReactNode;
  config: ResourceConfig;
  mode: FormMode;
  initialRecord?: ResourceRecord;
  /** Render every field locked, without action buttons or reference-option requests. */
  readOnly?: boolean;
  submitting?: boolean;
  onSubmit?: (payload: JsonObject) => Promise<void>;
  onCancel?: () => void;
  onFieldValueChange?: (name: string, value: FormValue) => void;
}

export function RecordForm({
  children,
  config,
  mode,
  initialRecord,
  readOnly = false,
  submitting = false,
  onSubmit,
  onCancel,
  onFieldValueChange,
}: RecordFormProps) {
  const visibleFields = useMemo(
    () =>
      readOnly && initialRecord
        ? readOnlyFields(config, initialRecord)
        : config.fields.filter((field) =>
            mode === "create" ? !field.editOnly : !field.createOnly,
          ),
    [config, initialRecord, mode, readOnly],
  );
  const [values, setValues] = useState<Record<string, FormValue>>(() =>
    Object.fromEntries(
      visibleFields.map((field) => [field.name, initialFieldValue(field, initialRecord)]),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const updateValue = (name: string, value: FormValue) => {
    setValues((current) => ({ ...current, [name]: value }));
    onFieldValueChange?.(name, value);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (readOnly || !onSubmit) return;
    const payload: JsonObject = {};
    const nextErrors: Record<string, string> = {};

    for (const field of visibleFields) {
      if (field.section && !values[field.section.enabledBy]) continue;
      if (mode === "edit" && field.immutableOnEdit) continue;
      const parsed = fieldPayloadValue(field, values[field.name] ?? "");
      if (field.confirms) {
        if (parsed.error) nextErrors[field.name] = parsed.error;
        else if (values[field.name] !== values[field.confirms]) {
          nextErrors[field.name] = "Passwords do not match.";
        }
        continue;
      }
      if (parsed.error) nextErrors[field.name] = parsed.error;
      else if (parsed.value !== undefined) {
        if (mode === "edit") {
          const initial = fieldPayloadValue(
            field,
            initialFieldValue(field, initialRecord),
          ).value;
          if (JSON.stringify(initial) === JSON.stringify(parsed.value)) continue;
        }
        payload[field.name] = parsed.value;
      }
    }

    if (config.key === "users") {
      const plan = String(payload.plan ?? initialRecord?.plan ?? "free");
      const isComped = Boolean(payload.is_comped ?? initialRecord?.is_comped ?? false);
      const assigningPaidPlan =
        (plan === "pro" || plan === "pro_plus") &&
        (mode === "create" || payload.plan !== undefined) &&
        plan !== initialRecord?.plan;
      if (assigningPaidPlan && !isComped) {
        nextErrors.is_comped = "Admin-assigned paid plans must be marked as comped.";
      }
    }

    if (
      mode === "edit" &&
      !children &&
      Object.keys(payload).length === 0 &&
      Object.keys(nextErrors).length === 0
    ) {
      nextErrors.__form = "Make at least one change before saving.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    await onSubmit(payload);
  };

  const renderField = (field: ResourceField) => {
    const error = errors[field.name];
    const errorId = `${field.name}-error`;
    const helpId = `${field.name}-help`;
    const disabled = readOnly || (mode === "edit" && field.immutableOnEdit);
    const describedBy = error ? errorId : field.help ? helpId : undefined;
    const requirement = !readOnly && config.key === "plans"
      ? <span className="form-field-requirement"> ({field.required ? "Required" : "Optional"})</span>
      : null;

    const FieldWrapper = field.kind === "relations" || field.kind === "markdown" ? "div" : "label";

    return (
      <FieldWrapper
        className={`form-field form-field--${field.kind}${error ? " form-field--error" : ""}`}
        key={field.name}
      >
        {field.kind === "boolean" ? (
          <span className="checkbox-field">
            <input
              checked={Boolean(values[field.name])}
              disabled={disabled}
              name={field.name}
              onChange={(event) =>
                updateValue(field.name, event.target.checked)
              }
              type="checkbox"
            />
            <span>{field.label}{requirement}</span>
          </span>
        ) : (
          <span className="form-label">
            {field.label}
            {requirement || (field.required ? <span aria-hidden="true"> *</span> : null)}
          </span>
        )}

        {readOnly && field.kind === "relations" ? (
          <ReadOnlyItemList items={selectedItemsFromRecord(initialRecord, String(values[field.name] ?? ""))} />
        ) : null}

        {readOnly && field.kind === "relation" ? (
          <input
            disabled
            name={field.name}
            readOnly
            value={readOnlyRelationLabel(field, initialRecord, String(values[field.name] ?? ""))}
          />
        ) : null}

        {!readOnly && (field.kind === "relation" || field.kind === "relations") ? (
          <RelationField field={field} value={String(values[field.name] ?? "")} disabled={Boolean(disabled)}
            onChange={(value) => updateValue(field.name, value)} />
        ) : null}

        {field.kind === "select" ? (
          <select
            aria-describedby={describedBy}
            aria-invalid={Boolean(error)}
            disabled={disabled}
            name={field.name}
            onChange={(event) =>
              updateValue(field.name, event.target.value)
            }
            required={field.required}
            value={String(values[field.name] ?? "")}
          >
            {field.nullable || !field.required ? <option value="">None</option> : null}
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : null}

        {field.kind === "markdown" ? <MarkdownField name={field.name} label={field.label}
          value={String(values[field.name] ?? "")} onChange={value => updateValue(field.name, value)}
          disabled={Boolean(disabled)} readOnly={readOnly} required={field.required}
          placeholder={field.placeholder} describedBy={describedBy} invalid={Boolean(error)} /> : null}

        {field.kind === "textarea" || field.kind === "json" ? (
          <textarea
            aria-describedby={describedBy}
            aria-invalid={Boolean(error)}
            className={field.kind === "json" ? "json-input" : undefined}
            disabled={disabled}
            name={field.name}
            onChange={(event) =>
              updateValue(field.name, event.target.value)
            }
            placeholder={field.placeholder}
            required={field.required}
            rows={field.kind === "json" ? 9 : 4}
            value={String(values[field.name] ?? "")}
          />
        ) : null}

        {["text", "email", "password", "number", "datetime"].includes(field.kind) ? (
          <input
            autoComplete={field.kind === "password" ? "new-password" : undefined}
            aria-describedby={describedBy}
            aria-invalid={Boolean(error)}
            disabled={disabled}
            min={field.min}
            max={field.max}
            minLength={field.minLength}
            maxLength={field.maxLength}
            name={field.name}
            onChange={(event) =>
              updateValue(field.name, event.target.value)
            }
            placeholder={field.placeholder}
            required={field.required}
            step={field.step}
            type={field.kind === "datetime" ? "datetime-local" : field.kind}
            value={String(values[field.name] ?? "")}
          />
        ) : null}

        {field.valuePreview ? (
          <span className="form-help">
            Key prefix <code>{field.valuePreview.prefix}{String(values[field.name] || "…")}{field.valuePreview.suffix}</code>
          </span>
        ) : null}
        {field.help ? (
          <span className="form-help" id={helpId}>
            {field.help}
          </span>
        ) : null}
        {error ? (
          <span className="form-error" id={errorId} role="alert">
            {error}
          </span>
        ) : null}
      </FieldWrapper>
    );
  };

  return (
    <form className={`record-form${readOnly ? " record-form--readonly" : ""}`} noValidate onSubmit={handleSubmit}>
      {errors.__form ? (
        <div className="form-error form-error--summary" role="alert">
          {errors.__form}
        </div>
      ) : null}
      <fieldset disabled={submitting || readOnly}>
        <div className="form-grid">
          {visibleFields.filter((field) => !field.section).map((field) => {
            const sectionFields = visibleFields.filter((entry) => entry.section?.enabledBy === field.name);
            return <Fragment key={field.name}>
              {renderField(field)}
              {sectionFields.length > 0 && Boolean(values[field.name]) && <details className="record-form-section" open>
                <summary>{sectionFields[0].section?.label}</summary>
                <div className="form-grid">{sectionFields.map(renderField)}</div>
              </details>}
            </Fragment>;
          })}
        </div>
      </fieldset>
      {children}
      {readOnly ? null : (
        <div className="drawer-actions">
          <button className="button button--secondary" disabled={submitting} onClick={onCancel} type="button">
            Cancel
          </button>
          <button className="button button--primary" disabled={submitting} type="submit">
            {submitting ? "Saving…" : mode === "create" ? `Create ${config.labelSingular}` : "Save changes"}
          </button>
        </div>
      )}
    </form>
  );
}
