"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Phone,
  Search,
} from "lucide-react";

import { ClientAddSheet } from "@/components/dashboard/clients/ClientAddSheet";
import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { BookingFab } from "@/components/dashboard/today/BookingFab";
import {
  createClient,
  listClients,
  updateClient,
  updateClientMemo,
  type ClientFormInput,
  type SalonClient,
} from "@/lib/clients-api";
import { findExistingTenantId } from "@/lib/ensure-tenant";
import { getSupabase } from "@/lib/supabase";

type SortMode = "recent" | "alpha" | "frequency";

function ClientDetail({
  client,
  memoSaving,
  onBack,
  onEdit,
  onSaveMemo,
}: {
  client: SalonClient;
  memoSaving: boolean;
  onBack: () => void;
  onEdit: () => void;
  onSaveMemo: (memo: string) => Promise<void>;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const [memoEditing, setMemoEditing] = useState(false);
  const [memoDraft, setMemoDraft] = useState(client.memo);
  const visits = client.recentVisits;

  useEffect(() => {
    if (!memoEditing) {
      setMemoDraft(client.memo);
    }
  }, [client.memo, memoEditing]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 1600);
  }

  async function handleMemoButton() {
    if (!memoEditing) {
      setMemoDraft(client.memo);
      setMemoEditing(true);
      return;
    }
    try {
      await onSaveMemo(memoDraft);
      setMemoEditing(false);
      flash("Memo saved");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to save memo");
    }
  }

  return (
    <div className="sp-screen sp-screen-client-detail">
      <header className="sp-detail-nav">
        <button type="button" className="sp-detail-back" onClick={onBack}>
          <ChevronLeft size={22} strokeWidth={2} aria-hidden />
          Clients
        </button>
        <div className="sp-page-header-actions">
          <button type="button" className="sp-text-link" onClick={onEdit}>
            Edit
          </button>
          <ColorModeToggle />
        </div>
      </header>

      <header className="sp-client-detail-header">
        <div
          className={`sp-avatar-lg sp-avatar-tone-${client.avatarTone}`}
          aria-hidden
        >
          {client.initials}
        </div>
        <div className="sp-client-detail-identity">
          <h1>{client.name}</h1>
          <p className="sp-muted">{client.phone}</p>
        </div>
      </header>

      <div className="sp-client-actions">
        <button
          type="button"
          className="sp-btn sp-btn-primary"
          onClick={() => flash("Book coming soon")}
        >
          <CalendarPlus size={16} strokeWidth={2} aria-hidden />
          Book
        </button>
        <a className="sp-btn sp-btn-soft" href={`tel:${client.phone}`}>
          <Phone size={16} strokeWidth={2} aria-hidden />
          Call
        </a>
        <a className="sp-btn sp-btn-soft" href={`sms:${client.phone}`}>
          <MessageSquare size={16} strokeWidth={2} aria-hidden />
          Text
        </a>
      </div>

      <section className="sp-memo-card">
        <div className="sp-memo-card-head">
          <h2 className="sp-section-label">Memo</h2>
          <button
            type="button"
            className="sp-text-link"
            disabled={memoSaving}
            onClick={() => {
              void handleMemoButton();
            }}
          >
            {memoEditing ? (memoSaving ? "Saving…" : "Save") : "Edit"}
          </button>
        </div>
        {memoEditing ? (
          <textarea
            className="sp-memo-input"
            value={memoDraft}
            onChange={(event) => setMemoDraft(event.target.value)}
            placeholder="Preferences, allergies, notes…"
            rows={4}
            disabled={memoSaving}
            autoFocus
          />
        ) : (
          <p className="sp-memo">
            {client.memo.trim() || "No memo yet — add preferences here."}
          </p>
        )}
      </section>

      <section className="sp-stats-row sp-client-stats" aria-label="Client stats">
        <div>
          <strong>{client.visits}</strong>
          <span>Visits</span>
        </div>
        <div>
          <strong>{client.noShows}</strong>
          <span>No-shows</span>
        </div>
        <div>
          <strong>{client.clientSince}</strong>
          <span>Since</span>
        </div>
      </section>

      <section className="sp-recent-visits" aria-label="Recent visits">
        <h2 className="sp-section-label">Recent visits</h2>
        {visits.length === 0 ? (
          <p className="sp-muted">No visits yet.</p>
        ) : (
          <ul className="sp-visit-list">
            {visits.map((visit) => (
              <li key={visit.id} className="sp-visit-row">
                <span
                  className={`sp-visit-mark sp-tone-${visit.tone}`}
                  aria-hidden
                >
                  {visit.serviceName.charAt(0)}
                </span>
                <span className="sp-visit-body">
                  <strong>{visit.serviceName}</strong>
                  <span className="sp-muted">{visit.whenLabel}</span>
                </span>
                <span className="sp-visit-duration">{visit.durationLabel}</span>
              </li>
            ))}
          </ul>
        )}
        {client.visits > visits.length ? (
          <button
            type="button"
            className="sp-view-all-link"
            onClick={() => flash("Full visit history coming soon")}
          >
            View all {client.visits} visits
          </button>
        ) : null}
      </section>

      {toast ? <div className="sp-toast">{toast}</div> : null}
    </div>
  );
}

export function ClientsScreen() {
  const { session } = useDashboard();
  const supabase = getSupabase();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");
  const [selected, setSelected] = useState<SalonClient | null>(null);
  const [clients, setClients] = useState<SalonClient[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheetMode, setSheetMode] = useState<"create" | "edit">("create");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [memoSaving, setMemoSaving] = useState(false);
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
        const nextTenantId = await findExistingTenantId(
          supabase,
          session.user.id,
        );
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
  }, [session.user.id, supabase]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = clients.filter((client) => {
      if (!q) return true;
      return (
        client.name.toLowerCase().includes(q) ||
        client.phone.replace(/\D/g, "").includes(q.replace(/\D/g, ""))
      );
    });
    if (sort === "alpha") {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    } else if (sort === "frequency") {
      list = [...list].sort((a, b) => b.visits - a.visits);
    } else {
      list = [...list].sort((a, b) => {
        const aTime = a.lastVisitIso
          ? new Date(a.lastVisitIso).getTime()
          : new Date(a.createdAtIso).getTime();
        const bTime = b.lastVisitIso
          ? new Date(b.lastVisitIso).getTime()
          : new Date(b.createdAtIso).getTime();
        return bTime - aTime;
      });
    }
    return list;
  }, [clients, query, sort]);

  async function resolveTenantId(): Promise<string | null> {
    if (!supabase) {
      return null;
    }
    const resolved =
      tenantId ?? (await findExistingTenantId(supabase, session.user.id));
    if (resolved && resolved !== tenantId) {
      setTenantId(resolved);
    }
    return resolved;
  }

  async function handleSheetSubmit(input: ClientFormInput) {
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

      if (sheetMode === "edit") {
        if (!selected) {
          setSheetError("No client selected.");
          return;
        }
        const updated = await updateClient(
          supabase,
          resolvedTenantId,
          selected.id,
          input,
        );
        upsertClient(updated);
        setSheetOpen(false);
        flash("Client updated");
        return;
      }

      const created = await createClient(supabase, resolvedTenantId, input);
      upsertClient(created, true);
      setSheetOpen(false);
      setSelected(created);
      flash("Client added");
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : "Failed to save client");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveMemo(memo: string) {
    if (!supabase || !selected) {
      throw new Error("No client selected.");
    }
    setMemoSaving(true);
    try {
      const resolvedTenantId = await resolveTenantId();
      if (!resolvedTenantId) {
        throw new Error("No salon found for this account.");
      }
      const savedMemo = await updateClientMemo(
        supabase,
        resolvedTenantId,
        selected.id,
        memo,
      );
      upsertClient({ ...selected, memo: savedMemo });
    } finally {
      setMemoSaving(false);
    }
  }

  if (selected) {
    return (
      <>
        <ClientDetail
          client={selected}
          memoSaving={memoSaving}
          onBack={() => setSelected(null)}
          onEdit={() => {
            setSheetMode("edit");
            setSheetError(null);
            setSheetOpen(true);
          }}
          onSaveMemo={handleSaveMemo}
        />
        <ClientAddSheet
          open={sheetOpen}
          mode="edit"
          initialClient={selected}
          saving={saving}
          error={sheetError}
          onClose={() => {
            if (!saving) {
              setSheetOpen(false);
              setSheetError(null);
            }
          }}
          onSubmit={handleSheetSubmit}
        />
        {toast && !sheetOpen ? (
          <div className="sp-toast" role="status">
            {toast}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className="sp-screen sp-screen-clients">
      <div className="sp-clients-sticky">
        <header className="sp-page-header sp-clients-header">
          <h1>Clients</h1>
          <div className="sp-page-header-actions">
            <span className="sp-count-pill">
              {loading ? "…" : `${clients.length} total`}
            </span>
            <ColorModeToggle />
          </div>
        </header>

        <label className="sp-search">
          <Search size={16} strokeWidth={2} aria-hidden />
          <span className="sr-only">Search clients</span>
          <input
            type="search"
            placeholder="Search by name..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        <div className="sp-chips" role="tablist" aria-label="Sort">
          {(
            [
              ["recent", "Recent"],
              ["alpha", "A–Z"],
              ["frequency", "Frequent"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={sort === id}
              className={sort === id ? "sp-chip is-active" : "sp-chip"}
              onClick={() => setSort(id)}
            >
              {label}
            </button>
          ))}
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
          <p className="sp-muted" style={{ padding: "1.25rem 0" }}>
            {query.trim()
              ? "No clients match your search."
              : "No clients yet. Tap + to add one."}
          </p>
        ) : (
          <ul className="sp-client-list">
            {rows.map((client) => (
              <li key={client.id}>
                <button
                  type="button"
                  className="sp-client-row"
                  onClick={() => setSelected(client)}
                >
                  <span
                    className={`sp-avatar sp-avatar-tone-${client.avatarTone}`}
                    aria-hidden
                  >
                    {client.initials}
                  </span>
                  <span className="sp-client-row-body">
                    <span className="sp-client-row-top">
                      <strong>{client.name}</strong>
                      {client.noShows > 0 ? (
                        <span className="sp-badge-warn">
                          {client.noShows} no-show
                          {client.noShows === 1 ? "" : "s"}
                        </span>
                      ) : null}
                    </span>
                    <span className="sp-muted">
                      {client.visits > 0
                        ? `${client.lastService} · ${client.lastVisitDate}`
                        : "No visits yet"}
                    </span>
                  </span>
                  <span className="sp-client-row-meta">
                    <span className="sp-visit-count">
                      {client.visits} visit{client.visits === 1 ? "" : "s"}
                    </span>
                    <ChevronRight size={18} strokeWidth={2} aria-hidden />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!sheetOpen ? (
        <BookingFab
          ariaLabel="Add client"
          onClick={() => {
            setSheetMode("create");
            setSheetError(null);
            setSheetOpen(true);
          }}
        />
      ) : null}

      <ClientAddSheet
        open={sheetOpen}
        mode="create"
        saving={saving}
        error={sheetError}
        onClose={() => {
          if (!saving) {
            setSheetOpen(false);
            setSheetError(null);
          }
        }}
        onSubmit={handleSheetSubmit}
      />

      {toast ? (
        <div className="sp-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
