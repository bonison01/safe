// 📁 invoicenov2/src/pages/DraftInvoices.tsx
// Draft invoices now live on the Saved Invoices page (Invoices | Drafts switch, same filters).
//   • DraftsList — the drafts table/cards that page shows in its Drafts view.
//   • default export — old /draft-invoices links redirect to /saved-invoices?view=drafts.
// Drafts can be edited (opens /invoices?draft=<id>) or deleted. They can't be downloaded or printed,
// and they don't count in sales, dues or stock until they're saved as an invoice.
import { Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import type { InvoiceDraftRow } from "@/lib/invoiceDrafts";
import { FileText, Lock, PenLine, Trash2 } from "lucide-react";

const inr = (n: number) => `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const niceDate = (d?: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
export const draftAgo = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

export function DraftsList({
  rows, totalCount, loading, busyId, onOpen, onDelete, hasFilters, onClearFilters,
}: {
  rows: InvoiceDraftRow[];
  /** Drafts before filtering (to tell "no drafts" from "none match") */
  totalCount: number;
  loading: boolean;
  busyId: string | null;
  onOpen: (r: InvoiceDraftRow) => void;
  onDelete: (r: InvoiceDraftRow) => void;
  hasFilters: boolean;
  onClearFilters: () => void;
}) {
  const totalValue = rows.reduce((s, r) => s + r.total, 0);
  const by = (r: InvoiceDraftRow) => r.updated_by_name || r.created_by_name || "Owner";

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-6">
        <div>
          <h2 className="font-semibold text-slate-900">Drafts</h2>
          <p className="text-xs text-slate-500">
            {rows.length} result{rows.length !== 1 ? "s" : ""}
            {rows.length > 0 && <> · {inr(totalValue)} total</>}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
          <Lock className="h-3.5 w-3.5" /> Can't be downloaded or printed until saved as an invoice
        </span>
      </div>

      {loading && rows.length === 0 ? (
        <div className="space-y-3 p-4 sm:p-6">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50">
            <FileText className="h-6 w-6 text-amber-500" />
          </div>
          <p className="font-medium text-slate-700">{totalCount ? "No drafts match these filters" : "No drafts"}</p>
          <p className="mt-1 text-sm text-slate-500">
            {totalCount ? "Try a different date range or clear the filters." : "While making an invoice, use “Save as Draft” to finish it later."}
          </p>
          {totalCount > 0 && hasFilters && (
            <Button variant="outline" size="sm" className="mt-4" onClick={onClearFilters}>Clear filters</Button>
          )}
        </div>
      ) : (
        <>
          {/* Phone: cards */}
          <ul className="divide-y divide-slate-100 md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="p-4">
                <button onClick={() => onOpen(r)} className="flex w-full items-start justify-between gap-3 text-left">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">{r.customer_name || "No customer yet"}</p>
                    <p className="truncate text-xs text-slate-500">
                      #{r.invoice_number || "—"} · {r.item_count} item{r.item_count === 1 ? "" : "s"} · {niceDate(r.invoice_date)}
                    </p>
                    <p className="truncate text-xs text-slate-400">Edited {draftAgo(r.updated_at)} by {by(r)}</p>
                  </div>
                  <p className="shrink-0 font-bold tabular-nums text-slate-900">{inr(r.total)}</p>
                </button>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="outline" className="h-10 flex-1" onClick={() => onOpen(r)}>
                    <PenLine className="mr-1 h-4 w-4" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" className="h-10 text-red-600 hover:bg-red-50" disabled={busyId === r.id} onClick={() => onDelete(r)}>
                    <Trash2 className="mr-1 h-4 w-4" /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop: table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-3">Invoice</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3 text-right">Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Last edited</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3">
                      <button onClick={() => onOpen(r)} className="text-left font-medium text-slate-900 hover:underline">
                        #{r.invoice_number || "—"}
                      </button>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        {niceDate(r.invoice_date)}
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-semibold uppercase text-amber-700">Draft</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">{r.customer_name || <span className="text-slate-400">Not chosen yet</span>}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.item_count}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{inr(r.total)}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {draftAgo(r.updated_at)}
                      <div className="text-xs text-slate-400">by {by(r)}</div>
                    </td>
                    <td className="px-6 py-3">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => onOpen(r)}><PenLine className="mr-1 h-4 w-4" />Edit</Button>
                        <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700" disabled={busyId === r.id}
                          onClick={() => onDelete(r)} aria-label="Delete draft"><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Old /draft-invoices links: drafts are a view of the Saved Invoices page now */
export default function DraftInvoicesRedirect() {
  return <Navigate to="/saved-invoices?view=drafts" replace />;
}
