"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Cake, Camera, MessageSquare, Plus, Scissors, Search, X } from "lucide-react";

import { ClientAddSheet } from "@/components/dashboard/clients/ClientAddSheet";
import { ClientStatusPicker } from "@/components/dashboard/clients/ClientStatusPicker";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { BookingFab } from "@/components/dashboard/today/BookingFab";
import {
  createClient,
  daysSinceIso,
  deleteClient,
  formatMoney,
  formatRelativeDayLabel,
  getClientDisplayTags,
  getClientNameTags,
  isBirthdaySoon,
  listClients,
  primaryClientTag,
  tagsFromPrimaryStatus,
  updateClient,
  isOptionalEmailValid,
  type ClientFormInput,
  type ClientNameTag,
  type ClientTag,
  type SalonClient,
} from "@/lib/supabase/clients";
import { getSupabase } from "@/lib/supabase/client";

type SortMode = "recent" | "name" | "visits" | "revenue";
type FilterMode = "all" | "vip" | "new" | "inactive";

const SORT_META: Record<SortMode, { short: string; label: string }> = {
  recent: { short: "Recent", label: "Sorted by recent visit" },
  name: { short: "A–Z", label: "Sorted by name" },
  visits: { short: "Visits", label: "Sorted by visits" },
  revenue: { short: "Revenue", label: "Sorted by revenue" },
};

const SORT_ORDER: SortMode[] = ["recent", "name", "visits", "revenue"];

function tagLabel(tag: ClientTag | ClientNameTag | "inactive"): string {
  if (tag === "vip") return "VIP";
  if (tag === "new") return "NEW";
  return "INACTIVE";
}

function ClientDetailSheet({
  client,
  editing,
  saving,
  deleting,
  error,
  onClose,
  onToggleEdit,
  onSave,
  onDelete,
  onBook,
  onToast,
}: {
  client: SalonClient;
  editing: boolean;
  saving: boolean;
  deleting: boolean;
  error: string | null;
  onClose: () => void;
  onToggleEdit: () => void;
  onSave: (input: ClientFormInput) => Promise<boolean>;
  onDelete: () => Promise<void>;
  onBook: () => void;
  onToast: (message: string) => void;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const nameTags = getClientNameTags(client);
  const birthdaySoon = isBirthdaySoon(client.birthday);
  const daysSince = daysSinceIso(client.lastVisitIso || client.createdAtIso);

  const [name, setName] = useState(client.name);
  const [phone, setPhone] = useState(client.phone);
  const [email, setEmail] = useState(client.email);
  const [birthday, setBirthday] = useState(client.birthday);
  const [editStatus, setEditStatus] = useState<ClientTag | null>(
    primaryClientTag(client.tags),
  );
  const [preferences, setPreferences] = useState<string[]>(
    client.preferences.length ? client.preferences : [],
  );
  const [memo, setMemo] = useState(client.memo);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setName(client.name);
    setPhone(client.phone);
    setEmail(client.email);
    setBirthday(client.birthday);
    setEditStatus(primaryClientTag(client.tags));
    setPreferences(client.preferences.length ? [...client.preferences] : []);
    setMemo(client.memo);
    setFormError(null);
  }, [client]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving && !deleting) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving, deleting]);

  function scrollSheetToTop() {
    sheetRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDone() {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (!editing) {
      onToggleEdit();
      return;
    }

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();
    const phoneDigits = trimmedPhone.replace(/\D/g, "").replace(/^1/, "");

    if (!trimmedName) {
      setFormError("Name is required.");
      scrollSheetToTop();
      return;
    }
    if (phoneDigits.length < 10) {
      setFormError("Enter a valid phone number.");
      scrollSheetToTop();
      return;
    }
    if (!isOptionalEmailValid(trimmedEmail)) {
      setFormError("Enter a valid email address.");
      scrollSheetToTop();
      return;
    }

    setFormError(null);
    const saved = await onSave({
      name: trimmedName,
      phone: trimmedPhone,
      email: trimmedEmail,
      birthday: birthday.trim(),
      tags: tagsFromPrimaryStatus(editStatus),
      preferences: preferences.map((item) => item.trim()).filter(Boolean),
      memo: memo.trim(),
    });
    if (!saved) {
      scrollSheetToTop();
    }
  }

  return (
    <div className="sp-sheet-root sp-client-detail-root">
      <button
        type="button"
        className="sp-sheet-backdrop"
        aria-label="Close client detail"
        disabled={saving || deleting}
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        className="sp-sheet sp-client-detail-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sp-client-detail-top">
          <div className="sp-sheet-handle" aria-hidden />
          <div className="sp-client-detail-toolbar">
            <button
              type="button"
              className="sp-client-edit-toggle"
              disabled={saving || deleting}
              onClick={() => {
                void handleDone();
              }}
            >
              {editing ? (saving ? "Saving…" : "Done") : "Edit"}
            </button>
          </div>
          {formError || error ? (
            <p className="sp-field-error sp-client-detail-error">
              {formError ?? error}
            </p>
          ) : null}
        </div>

        <div className="sp-client-detail-profile">
          <div
            className={`sp-avatar-lg sp-avatar-tone-${client.avatarTone}`}
            aria-hidden
          >
            {client.initials}
          </div>
          <div className="sp-client-detail-identity">
            {editing ? (
              <>
                <input
                  id={titleId}
                  className="sp-client-edit-input sp-client-edit-name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (formError) {
                      setFormError(null);
                    }
                  }}
                  disabled={saving || deleting}
                />
                <input
                  className="sp-client-edit-input"
                  value={phone}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    if (formError) {
                      setFormError(null);
                    }
                  }}
                  placeholder="Phone"
                  disabled={saving || deleting}
                />
                <input
                  className="sp-client-edit-input"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (formError) {
                      setFormError(null);
                    }
                  }}
                  placeholder="email@example.com"
                  disabled={saving || deleting}
                />
                <input
                  className="sp-client-edit-input"
                  type="date"
                  value={birthday}
                  onChange={(event) => setBirthday(event.target.value)}
                  disabled={saving || deleting}
                />
                <ClientStatusPicker
                  value={editStatus}
                  onChange={setEditStatus}
                  disabled={saving || deleting}
                  className="sp-edit-tag-row"
                  label="Status"
                />
              </>
            ) : (
              <>
                <h2 id={titleId} className="sp-client-detail-name">
                  {client.name}
                  {nameTags.length > 0 ? (
                    <span className="sp-client-tags-inline">
                      {nameTags.map((tag) => (
                        <span
                          key={tag}
                          className={`sp-client-tag sp-client-tag-${tag}`}
                        >
                          {tagLabel(tag)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </h2>
                <p className="sp-client-detail-contact">
                  {[client.phone, client.email].filter(Boolean).join(" · ") ||
                    "No contact info"}
                </p>
                <div className="sp-client-tags-row">
                  {birthdaySoon ? (
                    <span className="sp-client-tag sp-client-tag-bday">
                      <Cake size={11} strokeWidth={2.25} aria-hidden />
                      Birthday soon
                    </span>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="sp-client-modal-stats" aria-label="Client stats">
          <div>
            <strong>{client.visits}</strong>
            <span>Visits</span>
          </div>
          <div>
            <strong className="is-success">
              {formatMoney(client.totalRevenue)}
            </strong>
            <span>Revenue</span>
          </div>
          <div>
            <strong>{daysSince === null ? "—" : `${daysSince}d`}</strong>
            <span>Since Last</span>
          </div>
        </div>

        <div className="sp-client-detail-body">
          <h3 className="sp-client-section-title">Preferences</h3>
          {editing ? (
            <div className="sp-pref-list">
              {preferences.map((pref, index) => (
                <div key={`pref-${index}`} className="sp-pref-item is-editing">
                  <Scissors size={15} strokeWidth={2} aria-hidden />
                  <input
                    className="sp-client-edit-input"
                    value={pref}
                    onChange={(event) => {
                      const next = [...preferences];
                      next[index] = event.target.value;
                      setPreferences(next);
                    }}
                    disabled={saving || deleting}
                  />
                  <button
                    type="button"
                    className="sp-pref-delete"
                    aria-label="Remove preference"
                    disabled={saving || deleting}
                    onClick={() =>
                      setPreferences((prev) =>
                        prev.filter((_, itemIndex) => itemIndex !== index),
                      )
                    }
                  >
                    <X size={14} strokeWidth={2.25} aria-hidden />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="sp-pref-add"
                disabled={saving || deleting}
                onClick={() => setPreferences((prev) => [...prev, ""])}
              >
                <Plus size={14} strokeWidth={2.25} aria-hidden />
                Add preference
              </button>
            </div>
          ) : preferences.length || client.preferences.length ? (
            <div className="sp-pref-list">
              {(preferences.length ? preferences : client.preferences).map(
                (pref) => (
                  <div key={pref} className="sp-pref-item">
                    <Scissors size={15} strokeWidth={2} aria-hidden />
                    <span>{pref}</span>
                  </div>
                ),
              )}
            </div>
          ) : (
            <p className="sp-muted sp-client-empty">No preferences yet</p>
          )}

          <h3 className="sp-client-section-title">Photos</h3>
          <div className="sp-photo-grid">
            <button
              type="button"
              className="sp-photo-add"
              onClick={() => onToast("Photo uploads coming soon")}
            >
              <Camera size={18} strokeWidth={2} aria-hidden />
              <span>Add photo</span>
            </button>
          </div>

          <h3 className="sp-client-section-title">Visit History</h3>
          {client.recentVisits.length === 0 ? (
            <p className="sp-muted sp-client-empty">No visits yet</p>
          ) : (
            <ul className="sp-visit-history">
              {client.recentVisits.map((visit) => (
                <li key={visit.id} className="sp-visit-history-item">
                  <span
                    className={`sp-visit-dot sp-tone-${visit.tone}`}
                    aria-hidden
                  />
                  <span className="sp-visit-history-body">
                    <strong>{visit.serviceName}</strong>
                    <span>{visit.whenLabel}</span>
                  </span>
                  <span className="sp-visit-history-price">{visit.priceLabel}</span>
                </li>
              ))}
            </ul>
          )}

          <h3 className="sp-client-section-title">Notes</h3>
          {editing ? (
            <textarea
              className="sp-client-edit-textarea"
              value={memo}
              onChange={(event) => setMemo(event.target.value)}
              rows={4}
              disabled={saving || deleting}
              placeholder="Notes…"
            />
          ) : (
            <div className="sp-notes-box">
              {client.memo.trim() || (
                <span className="sp-muted">No notes yet…</span>
              )}
            </div>
          )}

          {editing ? (
            <button
              type="button"
              className="sp-delete-client-btn"
              disabled={saving || deleting}
              onClick={() => {
                void onDelete();
              }}
            >
              {deleting ? "Deleting…" : "Delete Client"}
            </button>
          ) : (
            <div className="sp-client-detail-actions">
              <a className="sp-btn sp-btn-soft" href={`sms:${client.phone}`}>
                <MessageSquare size={15} strokeWidth={2} aria-hidden />
                Message
              </a>
              <button
                type="button"
                className="sp-btn sp-btn-success"
                onClick={onBook}
              >
                Book
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ClientsScreen() {
  const { tenantId: bootTenantId } = useDashboard();
  const supabase = getSupabase();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [sort, setSort] = useState<SortMode>("recent");
  const [selected, setSelected] = useState<SalonClient | null>(null);
  const [editing, setEditing] = useState(false);
  const [clients, setClients] = useState<SalonClient[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(bootTenantId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 1800);
  }

  function upsertClient(next: SalonClient, prepend = false) {
    setClients((prev) => {
      const exists = prev.some((client) => client.id === next.id);
      if (exists) {
        return prev.map((client) => (client.id === next.id ? next : client));
      }
      return prepend ? [next, ...prev] : [...prev, next];
    });
    setSelected((current) => (current?.id === next.id ? next : current));
  }

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      setError("Supabase is not configured.");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const nextTenantId = bootTenantId;
        if (!nextTenantId) {
          if (!cancelled) {
            setTenantId(null);
            setClients([]);
            setError("No salon found for this account.");
            setLoading(false);
          }
          return;
        }
        const rows = await listClients(supabase, nextTenantId);
        if (!cancelled) {
          setTenantId(nextTenantId);
          setClients(rows);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setTenantId(null);
          setClients([]);
          setError(err instanceof Error ? err.message : "Failed to load clients");
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [bootTenantId, supabase]);

  const filterCounts = useMemo(() => {
    const counts = { all: clients.length, vip: 0, new: 0, inactive: 0 };
    for (const client of clients) {
      const tags = getClientDisplayTags(client);
      if (tags.includes("vip")) counts.vip += 1;
      if (tags.includes("new")) counts.new += 1;
      if (tags.includes("inactive")) counts.inactive += 1;
    }
    return counts;
  }, [clients]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = clients.filter((client) => {
      if (q) {
        const haystack = [
          client.name,
          client.phone,
          client.email,
          client.lastService,
          ...client.preferences,
        ]
          .join(" ")
          .toLowerCase();
        const phoneDigits = client.phone.replace(/\D/g, "");
        const queryDigits = q.replace(/\D/g, "");
        if (
          !haystack.includes(q) &&
          !(queryDigits && phoneDigits.includes(queryDigits))
        ) {
          return false;
        }
      }
      if (filter === "all") {
        return true;
      }
      return getClientDisplayTags(client).includes(filter);
    });

    list = [...list].sort((a, b) => {
      if (sort === "name") {
        return a.name.localeCompare(b.name);
      }
      if (sort === "visits") {
        return b.visits - a.visits;
      }
      if (sort === "revenue") {
        return b.totalRevenue - a.totalRevenue;
      }
      const aTime = a.lastVisitIso
        ? new Date(a.lastVisitIso).getTime()
        : new Date(a.createdAtIso).getTime();
      const bTime = b.lastVisitIso
        ? new Date(b.lastVisitIso).getTime()
        : new Date(b.createdAtIso).getTime();
      return bTime - aTime;
    });
    return list;
  }, [clients, filter, query, sort]);

  async function resolveTenantId(): Promise<string | null> {
    if (!supabase) {
      return null;
    }
    const resolved = tenantId ?? bootTenantId;
    if (resolved && resolved !== tenantId) {
      setTenantId(resolved);
    }
    return resolved;
  }

  async function handleCreate(input: ClientFormInput) {
    if (!supabase) {
      setSheetError("Supabase is not configured.");
      return;
    }
    setSaving(true);
    setSheetError(null);
    try {
      const resolvedTenantId = await resolveTenantId();
      if (!resolvedTenantId) {
        setSheetError("No salon found for this account.");
        return;
      }
      const created = await createClient(supabase, resolvedTenantId, input);
      upsertClient(created, true);
      setSheetOpen(false);
      setSelected(created);
      setEditing(false);
      flash("Client added");
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : "Failed to save client");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(input: ClientFormInput): Promise<boolean> {
    if (!supabase || !selected) {
      setDetailError("No client selected.");
      return false;
    }
    setSaving(true);
    setDetailError(null);
    try {
      const resolvedTenantId = await resolveTenantId();
      if (!resolvedTenantId) {
        setDetailError("No salon found for this account.");
        return false;
      }
      const updated = await updateClient(
        supabase,
        resolvedTenantId,
        selected.id,
        input,
      );
      upsertClient(updated);
      setEditing(false);
      flash("Client updated");
      return true;
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Failed to update client",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!supabase || !selected) {
      return;
    }
    if (!window.confirm("Delete this client?")) {
      return;
    }
    setDeleting(true);
    setDetailError(null);
    try {
      const resolvedTenantId = await resolveTenantId();
      if (!resolvedTenantId) {
        setDetailError("No salon found for this account.");
        return;
      }
      await deleteClient(supabase, resolvedTenantId, selected.id);
      setClients((prev) => prev.filter((client) => client.id !== selected.id));
      setSelected(null);
      setEditing(false);
      flash("Client deleted");
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Failed to delete client",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="sp-screen sp-screen-clients">
      <div className="sp-clients-sticky">
        <label className="sp-search">
          <Search size={16} strokeWidth={2} aria-hidden />
          <span className="sr-only">Search clients</span>
          <input
            type="search"
            placeholder="Search clients..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        <div className="sp-filter-row" role="tablist" aria-label="Filter clients">
          {(
            [
              ["all", "All", filterCounts.all],
              ["vip", "VIP", filterCounts.vip],
              ["new", "New", filterCounts.new],
              ["inactive", "Inactive", filterCounts.inactive],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={filter === id ? "sp-filter-chip is-active" : "sp-filter-chip"}
              onClick={() => setFilter(id)}
            >
              {label}
              <span className="sp-filter-chip-count">{count}</span>
            </button>
          ))}
        </div>

        <div className="sp-sort-row">
          <span className="sp-sort-label">{SORT_META[sort].label}</span>
          <button
            type="button"
            className="sp-sort-btn"
            onClick={() => {
              const index = SORT_ORDER.indexOf(sort);
              setSort(SORT_ORDER[(index + 1) % SORT_ORDER.length]!);
            }}
          >
            {SORT_META[sort].short} ↕
          </button>
        </div>
      </div>

      <div className="sp-clients-scroll">
        {loading ? (
          <p className="sp-muted" style={{ padding: "1.25rem 0" }}>
            Loading clients…
          </p>
        ) : error ? (
          <p className="sp-muted" style={{ padding: "1.25rem 0" }}>
            {error}
          </p>
        ) : rows.length === 0 ? (
          <p className="sp-muted" style={{ padding: "1.25rem 0", textAlign: "center" }}>
            {query.trim() || filter !== "all"
              ? "No clients found"
              : "No clients yet. Tap + to add one."}
          </p>
        ) : (
          <ul className="sp-client-card-list">
            {rows.map((client) => {
              const nameTags = getClientNameTags(client);
              const relative = formatRelativeDayLabel(
                client.lastVisitIso || client.createdAtIso,
              );
              const birthdaySoon = isBirthdaySoon(client.birthday);
              const pref = client.preferences[0] || "";
              return (
                <li key={client.id}>
                  <button
                    type="button"
                    className={[
                      "sp-client-card",
                      nameTags.includes("inactive") ? "is-inactive" : "",
                      birthdaySoon ? "is-birthday" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => {
                      setSelected(client);
                      setEditing(false);
                      setDetailError(null);
                    }}
                  >
                    <span
                      className={`sp-avatar sp-avatar-tone-${client.avatarTone}`}
                      aria-hidden
                    >
                      {client.initials}
                      {birthdaySoon ? (
                        <span className="sp-avatar-badge" aria-hidden>
                          <Cake size={12} strokeWidth={2.25} />
                        </span>
                      ) : null}
                    </span>
                    <span className="sp-client-card-body">
                      <span className="sp-client-card-name">
                        <strong>{client.name}</strong>
                        {nameTags.length > 0 ? (
                          <span className="sp-client-tags-inline">
                            {nameTags.map((tag) => (
                              <span
                                key={tag}
                                className={`sp-client-tag sp-client-tag-${tag}`}
                              >
                                {tagLabel(tag)}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </span>
                      <span className="sp-client-card-sub">
                        {client.visits > 0
                          ? `${client.lastService} · ${relative}`
                          : "No visits yet"}
                      </span>
                      {pref ? (
                        <span className="sp-client-card-pref">“{pref}”</span>
                      ) : null}
                    </span>
                    <span className="sp-client-card-meta">
                      <span className="sp-client-card-visits">{client.visits}x</span>
                      <span className="sp-client-card-revenue">
                        {formatMoney(client.totalRevenue)}
                      </span>
                      <span className="sp-client-card-last">{relative}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!sheetOpen && !selected ? (
        <BookingFab
          ariaLabel="Add client"
          onClick={() => {
            setSheetError(null);
            setSheetOpen(true);
          }}
        />
      ) : null}

      {selected ? (
        <ClientDetailSheet
          client={selected}
          editing={editing}
          saving={saving}
          deleting={deleting}
          error={detailError}
          onClose={() => {
            if (!saving && !deleting) {
              setSelected(null);
              setEditing(false);
              setDetailError(null);
            }
          }}
          onToggleEdit={() => setEditing(true)}
          onSave={handleUpdate}
          onDelete={handleDelete}
          onBook={() => flash("Book coming soon")}
          onToast={flash}
        />
      ) : null}

      <ClientAddSheet
        open={sheetOpen}
        saving={saving}
        error={sheetError}
        onClose={() => {
          if (!saving) {
            setSheetOpen(false);
            setSheetError(null);
          }
        }}
        onSubmit={handleCreate}
      />

      {toast ? (
        <div className="sp-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
