"use client";

import { FormEvent, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";

import type { EditableService } from "@/lib/onboarding-services";
import { emptyService } from "@/lib/onboarding-services";

type ServicesEditorProps = {
  services: EditableService[];
  busy: boolean;
  error: string | null;
  onChange: (services: EditableService[]) => void;
  onSubmit: () => void;
  onBack: () => void;
  /** `fields` omits form chrome so a parent can wrap the editor. */
  layout?: "standalone" | "fields";
  title?: string;
  caption?: string | null;
  subtitle?: string | null;
  submitLabel?: string;
  backLabel?: string;
};

const DEFAULT_CATEGORY = "General";

function normalizeCategory(value: string): string {
  const trimmed = value.trim();
  return trimmed || DEFAULT_CATEGORY;
}

function createBlankService(category: string): EditableService {
  const next = emptyService();
  next.category = category;
  next.name = "";
  next.price_min = "";
  next.duration_min = "45";
  return next;
}

export function ServicesEditor({
  services,
  busy,
  error,
  onChange,
  onSubmit,
  onBack,
  layout = "standalone",
  title = "Confirm your services",
  caption = "Step 3 of 3",
  subtitle =
    "Edit services by category. Categories with no services are removed.",
  submitLabel = "Finish setup",
  backLabel = "Back",
}: ServicesEditorProps) {
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [pendingRemoveCategory, setPendingRemoveCategory] = useState<
    string | null
  >(null);
  const [pendingRemoveServiceKey, setPendingRemoveServiceKey] = useState<
    string | null
  >(null);

  // Categories are derived only from services that exist.
  // Empty categories are never kept.
  const categories = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const row of services) {
      const category = normalizeCategory(row.category);
      if (!seen.has(category.toLowerCase())) {
        seen.add(category.toLowerCase());
        ordered.push(category);
      }
    }
    return ordered;
  }, [services]);

  const grouped = useMemo(() => {
    const map = new Map<string, EditableService[]>();
    for (const category of categories) {
      map.set(category, []);
    }
    for (const row of services) {
      const category = normalizeCategory(row.category);
      const bucketKey =
        categories.find((item) => item.toLowerCase() === category.toLowerCase()) ??
        category;
      const bucket = map.get(bucketKey);
      if (bucket) {
        bucket.push(row);
      } else {
        map.set(bucketKey, [row]);
      }
    }
    return map;
  }, [categories, services]);

  const serviceNumbers = useMemo(() => {
    const numbers = new Map<string, number>();
    let index = 1;
    for (const category of categories) {
      for (const row of grouped.get(category) ?? []) {
        numbers.set(row.key, index);
        index += 1;
      }
    }
    return numbers;
  }, [categories, grouped]);

  const totalServices = services.length;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  function updateRow(key: string, patch: Partial<EditableService>) {
    onChange(
      services.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function removeRow(key: string) {
    onChange(services.filter((row) => row.key !== key));
    setPendingRemoveServiceKey(null);
  }

  function requestRemoveRow(key: string) {
    if (pendingRemoveServiceKey === key) {
      removeRow(key);
      return;
    }
    setPendingRemoveCategory(null);
    setPendingRemoveServiceKey(key);
  }

  function renameCategory(from: string, toRaw: string) {
    const to = normalizeCategory(toRaw);
    if (from.toLowerCase() === to.toLowerCase()) {
      return;
    }
    onChange(
      services.map((row) =>
        normalizeCategory(row.category).toLowerCase() === from.toLowerCase()
          ? { ...row, category: to }
          : row,
      ),
    );
    if (pendingRemoveCategory?.toLowerCase() === from.toLowerCase()) {
      setPendingRemoveCategory(null);
    }
  }

  function removeCategory(category: string) {
    onChange(
      services.filter(
        (row) =>
          normalizeCategory(row.category).toLowerCase() !==
          category.toLowerCase(),
      ),
    );
    setPendingRemoveCategory(null);
  }

  function requestRemoveCategory(category: string) {
    setPendingRemoveServiceKey(null);
    setPendingRemoveCategory(category);
  }

  function cancelRemoveCategory() {
    setPendingRemoveCategory(null);
  }

  function addServiceToCategory(category: string) {
    onChange([...services, createBlankService(category)]);
  }

  function handleAddCategory() {
    setCategoryError(null);
    const category = normalizeCategory(newCategoryName);
    if (!newCategoryName.trim()) {
      setCategoryError("Enter a category name.");
      return;
    }
    const exists = categories.some(
      (item) => item.toLowerCase() === category.toLowerCase(),
    );
    if (exists) {
      setCategoryError("That category already exists.");
      return;
    }
    onChange([...services, createBlankService(category)]);
    setNewCategoryName("");
  }

  const fields = (
    <>
      {error ? <p className="auth-error">{error}</p> : null}

      {categories.length === 0 ? (
        <p className="onboarding-table-empty-state">
          No categories yet. Add a category below to get started.
        </p>
      ) : (
        <div className="onboarding-category-list">
          {categories.map((category) => {
            const rows = grouped.get(category) ?? [];
            return (
              <section key={category} className="onboarding-category-block">
                <div className="onboarding-category-header">
                  <input
                    className="onboarding-category-title-input"
                    aria-label="Category name"
                    defaultValue={category}
                    key={`title-${category}`}
                    onBlur={(event) => {
                      const next = normalizeCategory(event.target.value);
                      if (next.toLowerCase() !== category.toLowerCase()) {
                        renameCategory(category, next);
                      } else if (event.target.value !== category) {
                        event.target.value = category;
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        (event.target as HTMLInputElement).blur();
                      }
                    }}
                  />
                  {categories.length > 1 ? (
                    pendingRemoveCategory?.toLowerCase() ===
                    category.toLowerCase() ? (
                      <button
                        type="button"
                        className="auth-text-btn onboarding-category-remove is-confirm"
                        disabled={busy}
                        aria-label={`Confirm remove ${category}`}
                        autoFocus
                        onBlur={cancelRemoveCategory}
                        onClick={() => removeCategory(category)}
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="auth-text-btn onboarding-category-remove"
                        disabled={busy}
                        onClick={() => requestRemoveCategory(category)}
                      >
                        Remove
                      </button>
                    )
                  ) : null}
                </div>

                <div className="onboarding-table-wrap">
                  <table className="onboarding-service-table">
                    <thead>
                      <tr>
                        <th scope="col" className="onboarding-col-no">
                          No.
                        </th>
                        <th scope="col">Service</th>
                        <th scope="col" className="onboarding-col-price">
                          Price
                        </th>
                        <th scope="col" className="onboarding-col-duration">
                          Duration
                        </th>
                        <th scope="col" className="onboarding-col-actions">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.key}>
                          <td className="onboarding-col-no">
                            <span className="onboarding-service-no">
                              {serviceNumbers.get(row.key) ?? "—"}
                            </span>
                          </td>
                          <td>
                            <input
                              className="onboarding-table-input"
                              aria-label="Service name"
                              value={row.name}
                              placeholder="Service name"
                              onChange={(event) =>
                                updateRow(row.key, {
                                  name: event.target.value,
                                })
                              }
                            />
                          </td>
                          <td className="onboarding-col-price">
                            <div className="onboarding-affix-input">
                              <span aria-hidden>$</span>
                              <input
                                aria-label="Price"
                                inputMode="decimal"
                                value={row.price_min}
                                placeholder="85"
                                onChange={(event) =>
                                  updateRow(row.key, {
                                    price_min: event.target.value,
                                  })
                                }
                              />
                            </div>
                          </td>
                          <td className="onboarding-col-duration">
                            <div className="onboarding-affix-input onboarding-affix-input-suffix">
                              <input
                                aria-label="Duration minutes"
                                inputMode="numeric"
                                value={row.duration_min}
                                placeholder="45"
                                onChange={(event) =>
                                  updateRow(row.key, {
                                    duration_min: event.target.value,
                                  })
                                }
                              />
                              <span aria-hidden>min</span>
                            </div>
                          </td>
                          <td className="onboarding-table-actions onboarding-col-actions">
                            <button
                              type="button"
                              className={
                                pendingRemoveServiceKey === row.key
                                  ? "onboarding-icon-btn is-confirm"
                                  : "onboarding-icon-btn"
                              }
                              aria-label={
                                pendingRemoveServiceKey === row.key
                                  ? `Click again to remove ${row.name || "service"}`
                                  : `Remove ${row.name || "service"}`
                              }
                              title={
                                pendingRemoveServiceKey === row.key
                                  ? "Click again to remove"
                                  : "Remove"
                              }
                              disabled={busy}
                              onBlur={() => {
                                if (pendingRemoveServiceKey === row.key) {
                                  setPendingRemoveServiceKey(null);
                                }
                              }}
                              onClick={() => requestRemoveRow(row.key)}
                            >
                              <Trash2 size={15} strokeWidth={1.75} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  type="button"
                  className="onboarding-add-service-link"
                  disabled={busy}
                  onClick={() => addServiceToCategory(category)}
                >
                  + Add service to {category.toLowerCase()}
                </button>
              </section>
            );
          })}
        </div>
      )}

      <div className="onboarding-add-category-row">
        <input
          className="auth-input"
          placeholder="New category name"
          value={newCategoryName}
          disabled={busy}
          onChange={(event) => {
            setNewCategoryName(event.target.value);
            if (categoryError) {
              setCategoryError(null);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleAddCategory();
            }
          }}
        />
        <button
          type="button"
          className="auth-btn auth-btn-secondary-solid"
          disabled={busy}
          onClick={handleAddCategory}
        >
          Add category
        </button>
      </div>
      {categoryError ? <p className="auth-error">{categoryError}</p> : null}
    </>
  );

  if (layout === "fields") {
    return <div className="onboarding-services-fields">{fields}</div>;
  }

  return (
    <form className="auth-form auth-form-sticky" onSubmit={handleSubmit}>
      <div className="onboarding-form-scroll">
        <header className="auth-form-header">
          <h2 className="auth-title">{title}</h2>
          {caption ? <p className="onboarding-step-caption">{caption}</p> : null}
          {subtitle || totalServices > 0 ? (
            <div className="auth-subtitle">
              {subtitle}
              {totalServices > 0 ? (
                <>
                  {subtitle ? " " : null}
                  <span className="onboarding-service-count">
                    {totalServices} service{totalServices === 1 ? "" : "s"} total
                  </span>
                </>
              ) : null}
            </div>
          ) : null}
        </header>
        {fields}
      </div>

      <div className="auth-form-actions onboarding-sticky-actions onboarding-actions-row">
        <button
          type="button"
          className="auth-btn auth-btn-ghost"
          disabled={busy}
          onClick={onBack}
        >
          {backLabel}
        </button>
        <button
          type="submit"
          className="auth-btn auth-btn-primary"
          disabled={busy}
        >
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
