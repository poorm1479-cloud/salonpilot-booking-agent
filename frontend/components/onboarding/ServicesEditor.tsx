"use client";

import { FormEvent, useMemo, useRef, useState } from "react";
import { Camera, Trash2, X } from "lucide-react";

import type { EditableService } from "@/lib/onboarding-services";
import { emptyService } from "@/lib/onboarding-services";
import { resolveBookingTone } from "@/lib/supabase/bookings";
import { SERVICE_TONES, type ServiceTone } from "@shared/services";

export type ServicesViewMode = "list" | "icons";

type ServicesEditorProps = {
  services: EditableService[];
  busy: boolean;
  error: string | null;
  onChange: (services: EditableService[]) => void;
  onSubmit: () => void;
  onBack: () => void;
  /** Upload a service photo; returns the public URL. */
  onUploadImage?: (file: File, serviceKey: string) => Promise<string>;
  /** `fields` omits form chrome so a parent can wrap the editor. */
  layout?: "standalone" | "fields";
  viewMode?: ServicesViewMode;
  title?: string;
  caption?: string | null;
  subtitle?: string | null;
  submitLabel?: string;
  backLabel?: string;
};

const DEFAULT_CATEGORY = "General";

const TONE_LABELS: Record<ServiceTone, string> = {
  accent: "Coral",
  ink: "Brown",
  coral: "Rose",
  teal: "Teal",
  amber: "Gold",
  sky: "Lilac",
  rose: "Pink",
  violet: "Purple",
  mint: "Mint",
  plum: "Plum",
  slate: "Slate",
  berry: "Berry",
};

function normalizeCategory(value: string): string {
  const trimmed = value.trim();
  return trimmed || DEFAULT_CATEGORY;
}

function createBlankService(category: string, tone: ServiceTone | null): EditableService {
  const next = emptyService();
  next.category = category;
  next.tone = tone;
  next.name = "";
  next.price_min = "";
  next.duration_min = "45";
  return next;
}

function categoryTone(
  rows: EditableService[],
  category: string,
): ServiceTone {
  const first = rows.find(
    (row) =>
      normalizeCategory(row.category).toLowerCase() === category.toLowerCase(),
  );
  return resolveBookingTone({
    tone: first?.tone,
    category,
  });
}

function ServiceTonePicker({
  tone,
  disabled,
  onChange,
}: {
  tone: ServiceTone;
  disabled: boolean;
  onChange: (tone: ServiceTone) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`onboarding-tone-picker${open ? " is-open" : ""}`}>
      <button
        type="button"
        className={`onboarding-tone-picker-btn is-${tone}`}
        disabled={disabled}
        aria-label={`Color: ${TONE_LABELS[tone]}`}
        title={TONE_LABELS[tone]}
        onClick={() => setOpen((value) => !value)}
      />
      {open ? (
        <>
          <button
            type="button"
            className="onboarding-tone-picker-backdrop"
            aria-label="Close color picker"
            onClick={() => setOpen(false)}
          />
          <div className="onboarding-tone-picker-menu" role="listbox">
            {SERVICE_TONES.map((option) => (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={option === tone}
                className={`onboarding-tone-picker-option is-${option}${
                  option === tone ? " is-selected" : ""
                }`}
                title={TONE_LABELS[option]}
                aria-label={TONE_LABELS[option]}
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                }}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function ServiceRowFields({
  row,
  busy,
  pendingRemoveServiceKey,
  onUpdate,
  onRequestRemove,
  onBlurRemove,
}: {
  row: EditableService;
  busy: boolean;
  pendingRemoveServiceKey: string | null;
  onUpdate: (patch: Partial<EditableService>) => void;
  onRequestRemove: () => void;
  onBlurRemove: () => void;
}) {
  return (
    <>
      <td>
        <input
          className="onboarding-table-input"
          aria-label="Service name"
          value={row.name}
          placeholder="Service name"
          onChange={(event) => onUpdate({ name: event.target.value })}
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
            onChange={(event) => onUpdate({ price_min: event.target.value })}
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
              onUpdate({ duration_min: event.target.value })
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
          onBlur={onBlurRemove}
          onClick={onRequestRemove}
        >
          <Trash2 size={15} strokeWidth={1.75} />
        </button>
      </td>
    </>
  );
}

function ServiceIconCard({
  row,
  busy,
  catTone,
  pendingRemoveServiceKey,
  onUploadImage,
  onUpdate,
  onRequestRemove,
  onBlurRemove,
}: {
  row: EditableService;
  busy: boolean;
  catTone: ServiceTone;
  pendingRemoveServiceKey: string | null;
  onUploadImage?: (file: File, serviceKey: string) => Promise<string>;
  onUpdate: (patch: Partial<EditableService>) => void;
  onRequestRemove: () => void;
  onBlurRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const photos = row.image_urls;
  const safeIndex =
    photos.length === 0 ? 0 : Math.min(activeIndex, photos.length - 1);
  const displayedPhoto = photos[safeIndex] ?? null;

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !onUploadImage) {
      return;
    }
    setUploading(true);
    setLocalError(null);
    try {
      const url = await onUploadImage(file, row.key);
      const nextPhotos = [...photos, url];
      onUpdate({ image_urls: nextPhotos });
      setActiveIndex(nextPhotos.length - 1);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Could not upload photo.",
      );
    } finally {
      setUploading(false);
    }
  }

  function removeActivePhoto() {
    if (!displayedPhoto) {
      return;
    }
    const nextPhotos = photos.filter((_, index) => index !== safeIndex);
    onUpdate({ image_urls: nextPhotos });
    setActiveIndex(Math.max(0, safeIndex - 1));
  }

  return (
    <article className={`onboarding-service-icon-card is-${catTone}`}>
      <div className="onboarding-service-icon-card-media">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="sr-only"
          disabled={busy || uploading || !onUploadImage}
          onChange={handleFileChange}
        />
        {displayedPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={displayedPhoto} alt="" className="onboarding-service-icon-cover" />
        ) : (
          <div className="onboarding-service-icon-card-placeholder" aria-hidden>
            <Camera size={22} strokeWidth={1.5} />
          </div>
        )}
        {photos.length > 1 ? (
          <div
            className="onboarding-service-icon-photo-dots"
            role="tablist"
            aria-label="Service photos"
          >
            {photos.map((url, index) => (
              <button
                key={`${url}-${index}`}
                type="button"
                role="tab"
                aria-selected={index === safeIndex}
                aria-label={`Photo ${index + 1}`}
                className={
                  index === safeIndex
                    ? "onboarding-service-icon-photo-dot is-active"
                    : "onboarding-service-icon-photo-dot"
                }
                onClick={() => setActiveIndex(index)}
              />
            ))}
          </div>
        ) : null}
        <button
          type="button"
          className="onboarding-service-icon-add-photo"
          disabled={busy || uploading || !onUploadImage}
          aria-label="Add photo"
          title={onUploadImage ? "Add photo" : "Sign in to upload photos"}
          onClick={() => inputRef.current?.click()}
        >
          <Camera size={14} strokeWidth={1.75} />
        </button>
        {displayedPhoto ? (
          <button
            type="button"
            className="onboarding-service-icon-remove-photo"
            disabled={busy || uploading}
            aria-label="Remove photo"
            onClick={removeActivePhoto}
          >
            <X size={12} strokeWidth={2.5} />
          </button>
        ) : null}
        {uploading ? (
          <span className="onboarding-service-icon-photo-status">…</span>
        ) : null}
        {localError ? (
          <span
            className="onboarding-service-icon-photo-error"
            title={localError}
          >
            !
          </span>
        ) : null}
        <button
          type="button"
          className={
            pendingRemoveServiceKey === row.key
              ? "onboarding-service-icon-remove is-confirm"
              : "onboarding-service-icon-remove"
          }
          aria-label={
            pendingRemoveServiceKey === row.key
              ? `Click again to remove ${row.name || "service"}`
              : `Remove ${row.name || "service"}`
          }
          disabled={busy}
          onBlur={onBlurRemove}
          onClick={onRequestRemove}
        >
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
      </div>
      <div className="onboarding-service-icon-card-body">
        <input
          className="onboarding-table-input onboarding-service-icon-name"
          aria-label="Service name"
          value={row.name}
          placeholder="Service name"
          onChange={(event) => onUpdate({ name: event.target.value })}
        />
        <div className="onboarding-service-icon-meta">
          <div className="onboarding-affix-input">
            <span aria-hidden>$</span>
            <input
              aria-label="Price"
              inputMode="decimal"
              value={row.price_min}
              placeholder="85"
              onChange={(event) => onUpdate({ price_min: event.target.value })}
            />
          </div>
          <div className="onboarding-affix-input onboarding-affix-input-suffix">
            <input
              aria-label="Duration minutes"
              inputMode="numeric"
              value={row.duration_min}
              placeholder="45"
              onChange={(event) =>
                onUpdate({ duration_min: event.target.value })
              }
            />
            <span aria-hidden>min</span>
          </div>
        </div>
      </div>
    </article>
  );
}

export function ServicesEditor({
  services,
  busy,
  error,
  onChange,
  onSubmit,
  onBack,
  onUploadImage,
  layout = "standalone",
  viewMode = "list",
  title = "Confirm your services",
  caption = "Step 3 of 3",
  subtitle =
    "Set a category color and optional photos for each service. Categories group your menu.",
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

  function setCategoryTone(category: string, tone: ServiceTone) {
    onChange(
      services.map((row) =>
        normalizeCategory(row.category).toLowerCase() ===
        category.toLowerCase()
          ? { ...row, tone }
          : row,
      ),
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
    const rows = grouped.get(category) ?? [];
    const tone = categoryTone(rows, category);
    onChange([...services, createBlankService(category, tone)]);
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
    onChange([...services, createBlankService(category, null)]);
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
            const catTone = categoryTone(rows, category);
            return (
              <section key={category} className="onboarding-category-block">
                <div className="onboarding-category-header">
                  <ServiceTonePicker
                    tone={catTone}
                    disabled={busy}
                    onChange={(tone) => setCategoryTone(category, tone)}
                  />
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

                {viewMode === "list" ? (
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
                            <ServiceRowFields
                              row={row}
                              busy={busy}
                              pendingRemoveServiceKey={pendingRemoveServiceKey}
                              onUpdate={(patch) => updateRow(row.key, patch)}
                              onRequestRemove={() => requestRemoveRow(row.key)}
                              onBlurRemove={() => {
                                if (pendingRemoveServiceKey === row.key) {
                                  setPendingRemoveServiceKey(null);
                                }
                              }}
                            />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="onboarding-service-icon-grid">
                    {rows.map((row) => (
                      <ServiceIconCard
                        key={row.key}
                        row={row}
                        busy={busy}
                        catTone={catTone}
                        pendingRemoveServiceKey={pendingRemoveServiceKey}
                        onUploadImage={onUploadImage}
                        onUpdate={(patch) => updateRow(row.key, patch)}
                        onRequestRemove={() => requestRemoveRow(row.key)}
                        onBlurRemove={() => {
                          if (pendingRemoveServiceKey === row.key) {
                            setPendingRemoveServiceKey(null);
                          }
                        }}
                      />
                    ))}
                  </div>
                )}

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

export type { ServicesEditorProps };
