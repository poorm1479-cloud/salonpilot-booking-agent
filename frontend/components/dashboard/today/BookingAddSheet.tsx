"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { SheetDatePicker } from "@/components/dashboard/ui/SheetDatePicker";
import { SheetSelect } from "@/components/dashboard/ui/SheetSelect";
import { SheetTimePicker } from "@/components/dashboard/ui/SheetTimePicker";
import {
  formatClock,
  minutesToTimeInputValue,
  parseTimeInputToMin,
  type CalendarService,
} from "@/lib/supabase/bookings";
import type { ClientOption } from "@/lib/supabase/clients";

export type BookingCustomerMode = "existing" | "new";

export type BookingAddDraft = {
  customerMode: BookingCustomerMode;
  customerId: string | null;
  newClientName: string;
  newClientPhone: string;
  serviceId: string;
  dateKey: string;
  startMin: number;
};

export type BookingAddPrefill = {
  dateKey: string;
  startMin: number;
};

type BookingAddSheetProps = {
  open: boolean;
  saving: boolean;
  error: string | null;
  prefill: BookingAddPrefill | null;
  services: CalendarService[];
  clients: ClientOption[];
  loadingOptions: boolean;
  dayStartMin: number;
  dayEndMin: number;
  onClose: () => void;
  onSubmit: (draft: BookingAddDraft) => void | Promise<void>;
};

function snapToStep(min: number, step = 5): number {
  return Math.round(min / step) * step;
}

export function BookingAddSheet({
  open,
  saving,
  error,
  prefill,
  services,
  clients,
  loadingOptions,
  dayStartMin,
  dayEndMin,
  onClose,
  onSubmit,
}: BookingAddSheetProps) {
  const titleId = useId();
  const firstFieldRef = useRef<HTMLInputElement | null>(null);

  const [customerMode, setCustomerMode] =
    useState<BookingCustomerMode>("existing");
  const [customerId, setCustomerId] = useState("");
  const [clientQuery, setClientQuery] = useState("");
  const [newClientName, setNewClientName] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("+1 ");
  const [category, setCategory] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [dateKey, setDateKey] = useState("");
  const [timeValue, setTimeValue] = useState("09:00");

  const filteredClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    if (!q) {
      return clients;
    }
    return clients.filter(
      (client) =>
        client.name.toLowerCase().includes(q) ||
        client.phone.replace(/\D/g, "").includes(q.replace(/\D/g, "")),
    );
  }, [clients, clientQuery]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const service of services) {
      const key = service.category.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      ordered.push(service.category);
    }
    return ordered;
  }, [services]);

  const servicesInCategory = useMemo(() => {
    if (!category) {
      return [];
    }
    return services.filter(
      (service) =>
        service.category.toLowerCase() === category.toLowerCase(),
    );
  }, [services, category]);

  const clientOptions = useMemo(
    () =>
      filteredClients.map((client) => ({
        value: client.id,
        label: client.name,
        hint: client.phone,
      })),
    [filteredClients],
  );

  const categoryOptions = useMemo(
    () => categories.map((item) => ({ value: item, label: item })),
    [categories],
  );

  const serviceOptions = useMemo(
    () =>
      servicesInCategory.map((service) => ({
        value: service.id,
        label: service.name,
        hint: `${service.durationMinutes}m`,
      })),
    [servicesInCategory],
  );

  const selectedService = useMemo(
    () => services.find((service) => service.id === serviceId) ?? null,
    [services, serviceId],
  );

  const startMin = parseTimeInputToMin(timeValue);
  const endMin =
    startMin !== null && selectedService
      ? startMin + selectedService.durationMinutes
      : null;

  useEffect(() => {
    if (!open || !prefill) {
      return;
    }

    setCustomerMode(clients.length > 0 ? "existing" : "new");
    setCustomerId("");
    setClientQuery("");
    setNewClientName("");
    setNewClientPhone("+1 ");
    const firstService = services[0] ?? null;
    setCategory(firstService?.category ?? "");
    setServiceId(firstService?.id ?? "");
    setDateKey(prefill.dateKey);
    setTimeValue(
      minutesToTimeInputValue(
        snapToStep(
          Math.min(
            Math.max(prefill.startMin, dayStartMin),
            Math.max(dayEndMin - 5, dayStartMin),
          ),
          5,
        ),
      ),
    );

    const frame = window.requestAnimationFrame(() => {
      firstFieldRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, prefill, services, clients.length, dayStartMin, dayEndMin]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, saving]);

  if (!open) {
    return null;
  }

  const phoneDigits = newClientPhone.replace(/\D/g, "").replace(/^1/, "");
  const canSubmit =
    !saving &&
    !loadingOptions &&
    Boolean(serviceId) &&
    Boolean(dateKey) &&
    startMin !== null &&
    (customerMode === "existing"
      ? Boolean(customerId)
      : Boolean(newClientName.trim()) && phoneDigits.length >= 10);

  return (
    <div className="sp-sheet-root">
      <button
        type="button"
        className="sp-sheet-backdrop"
        aria-label="Close add booking"
        disabled={saving}
        onClick={onClose}
      />
      <div
        className="sp-sheet sp-booking-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sp-sheet-handle" aria-hidden />
        <header className="sp-sheet-header">
          <h2 id={titleId}>Add booking</h2>
          <button
            type="button"
            className="sp-text-link"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
        </header>

        <form
          className="sp-sheet-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (startMin === null || !canSubmit) {
              return;
            }
            void onSubmit({
              customerMode,
              customerId: customerMode === "existing" ? customerId : null,
              newClientName: newClientName.trim(),
              newClientPhone: newClientPhone.trim(),
              serviceId,
              dateKey,
              startMin,
            });
          }}
        >
          <div className="sp-field">
            <span>Client</span>
            <div className="sp-chips sp-booking-mode-chips" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={customerMode === "existing"}
                className={
                  customerMode === "existing" ? "sp-chip is-active" : "sp-chip"
                }
                disabled={saving}
                onClick={() => setCustomerMode("existing")}
              >
                Existing
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={customerMode === "new"}
                className={
                  customerMode === "new" ? "sp-chip is-active" : "sp-chip"
                }
                disabled={saving}
                onClick={() => setCustomerMode("new")}
              >
                New
              </button>
            </div>
          </div>

          {customerMode === "existing" ? (
            <>
              <label className="sp-field">
                <span>Search</span>
                <input
                  ref={firstFieldRef}
                  type="search"
                  placeholder="Name or phone"
                  value={clientQuery}
                  onChange={(event) => setClientQuery(event.target.value)}
                  disabled={saving || loadingOptions}
                />
              </label>
              <SheetSelect
                label="Select client"
                value={customerId}
                options={clientOptions}
                placeholder={
                  loadingOptions
                    ? "Loading clients…"
                    : filteredClients.length === 0
                      ? "No clients found"
                      : "Choose a client"
                }
                emptyMessage="No clients found"
                required
                disabled={saving || loadingOptions}
                onChange={setCustomerId}
              />
            </>
          ) : (
            <>
              <label className="sp-field">
                <span>Name</span>
                <input
                  ref={firstFieldRef}
                  name="name"
                  autoComplete="name"
                  placeholder="Jane Smith"
                  value={newClientName}
                  onChange={(event) => setNewClientName(event.target.value)}
                  required
                  disabled={saving}
                />
              </label>
              <label className="sp-field">
                <span>Phone</span>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="415 555 0100"
                  value={newClientPhone}
                  onChange={(event) => setNewClientPhone(event.target.value)}
                  required
                  disabled={saving}
                />
              </label>
            </>
          )}

          <div className="sp-booking-service-row">
            <SheetSelect
              label="Category"
              value={category}
              options={categoryOptions}
              placeholder={
                loadingOptions
                  ? "Loading…"
                  : categories.length === 0
                    ? "No categories"
                    : "Choose category"
              }
              emptyMessage="No categories"
              required
              disabled={saving || loadingOptions}
              onChange={(nextCategory) => {
                setCategory(nextCategory);
                const firstInCategory = services.find(
                  (service) =>
                    service.category.toLowerCase() ===
                    nextCategory.toLowerCase(),
                );
                setServiceId(firstInCategory?.id ?? "");
              }}
            />
            <SheetSelect
              label="Service"
              value={serviceId}
              options={serviceOptions}
              placeholder={
                loadingOptions
                  ? "Loading…"
                  : !category
                    ? "Pick a category first"
                    : servicesInCategory.length === 0
                      ? "No services"
                      : "Choose a service"
              }
              emptyMessage="No services"
              required
              disabled={saving || loadingOptions || !category}
              onChange={setServiceId}
            />
          </div>

          <div className="sp-booking-datetime">
            <SheetDatePicker
              label="Date"
              value={dateKey}
              required
              disabled={saving}
              onChange={setDateKey}
            />
            <SheetTimePicker
              label="Start"
              value={timeValue}
              required
              disabled={saving}
              onChange={(next) => {
                const parsed = parseTimeInputToMin(next);
                if (parsed === null) {
                  setTimeValue(next);
                  return;
                }
                setTimeValue(minutesToTimeInputValue(snapToStep(parsed, 5)));
              }}
            />
          </div>

          {selectedService && startMin !== null && endMin !== null ? (
            <p className="sp-booking-summary">
              {formatClock(startMin)}–{formatClock(endMin)} ·{" "}
              {selectedService.durationMinutes} min
            </p>
          ) : null}

          {error ? <p className="sp-field-error">{error}</p> : null}

          <div className="sp-sheet-actions">
            <button
              type="button"
              className="sp-btn sp-btn-ghost"
              disabled={saving}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="sp-btn sp-btn-primary"
              disabled={!canSubmit}
            >
              {saving ? "Saving…" : "Save booking"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
