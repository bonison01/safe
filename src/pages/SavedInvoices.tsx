// 📁 safesight/src/pages/SavedInvoices.tsx
import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { ArrowLeft, Download, Eye, Trash2, Building2, Printer, FileSpreadsheet, ChevronLeft, ChevronRight, MapPin, Settings2,
  Search, X, FileText, Receipt, TrendingUp, CheckCircle2, Clock, CircleDot, XCircle, Smartphone,
  Banknote, Percent, Tag, Wallet, AlertTriangle,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import InvoicePreview from "@/components/InvoicePreview";
import DoctorSelector from "@/components/doctors/DoctorSelector";
import { doctorErrorText, setInvoiceDoctor } from "@/lib/doctorData";
import InvoiceDownload from "@/components/InvoiceDownload";
import { listDrafts, deleteDraft, type InvoiceDraftRow } from "@/lib/invoiceDrafts";
import { DraftsList } from "@/pages/DraftInvoices";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Invoice, PaymentMode } from "@/pages/Invoices";
import { useCompany } from "@/hooks/useCompany";
import {
  deleteInvoice as deleteInvoiceRow, invoiceErrorText, loadBusinessSettings, loadInvoices, paymentsFrom,
  savedToInvoice, setInvoicePayment, type SavedInvoice,
} from "@/lib/invoiceData";
import { useRole } from "@/hooks/useRole";
import { useLocationAccess } from "@/hooks/useLocationAccess";
import { usePermissions } from "@/hooks/usePermissions";

type PaymentStatus = "Paid" | "Unpaid" | "Partial";

const ROWS_PER_PAGE = 20;

// ── Summary cards the user can switch on/off (choice kept in this browser) ──
const SUMMARY_CARD_KEYS = [
  "Total Sales",
  "Paid",
  "Pending",
  "Partial",
  "Unpaid",
  "Online (GPay)",
  "Cash",
  "Tax Collected",
  "Discount Given",
  "Average Invoice",
  "Overdue Amount",
  "Overdues",
  "Invoices",
] as const;
type SummaryCardKey = (typeof SUMMARY_CARD_KEYS)[number];
const DEFAULT_VISIBLE_CARDS: SummaryCardKey[] = [
  "Total Sales", "Paid", "Pending", "Online (GPay)", "Cash", "Overdues", "Invoices",
];
const SUMMARY_PREFS_KEY = "savedInvoices.summaryCards";
const loadVisibleCards = (): SummaryCardKey[] => {
  try {
    const raw = localStorage.getItem(SUMMARY_PREFS_KEY);
    if (!raw) return DEFAULT_VISIBLE_CARDS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_VISIBLE_CARDS;
    return parsed.filter((k: string) => (SUMMARY_CARD_KEYS as readonly string[]).includes(k));
  } catch {
    return DEFAULT_VISIBLE_CARDS;
  }
};

// Invoices with no created_by were made by the owner
const OWNER_LABEL = "Owner";
const creatorOf = (inv: { created_by?: string | null }) => inv.created_by || OWNER_LABEL;

type AmountMode = "any" | "above" | "below" | "between";
type AmountFilter = { mode: AmountMode; min: string; max: string };
const DEFAULT_AMOUNT_FILTER: AmountFilter = { mode: "any", min: "", max: "" };
const AMOUNT_PREFS_KEY = "savedInvoices.amountFilter";
const loadAmountFilter = (): AmountFilter => {
  try {
    const raw = localStorage.getItem(AMOUNT_PREFS_KEY);
    if (!raw) return DEFAULT_AMOUNT_FILTER;
    const p = JSON.parse(raw);
    const mode: AmountMode = ["any", "above", "below", "between"].includes(p?.mode) ? p.mode : "any";
    return { mode, min: typeof p?.min === "string" ? p.min : "", max: typeof p?.max === "string" ? p.max : "" };
  } catch {
    return DEFAULT_AMOUNT_FILTER;
  }
};

// ── Current-month default date range (YYYY-MM-DD, local time) ──
const toDateInputValue = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const getMonthStart = () => {
  const now = new Date();
  return toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1));
};
const getToday = () => toDateInputValue(new Date());

// ── Team members may only see invoices inside their history window (set in Team access) ──
// Default range = this month, kept inside that window
const defaultRange = (min: string | null, max: string | null) => {
  let from = getMonthStart();
  let to = getToday();
  if (max && max < from) { // the whole window is in the past: show the window itself
    from = min ?? `${max.slice(0, 8)}01`;
    to = max;
  }
  if (min && from < min) from = min;
  if (max && to > max) to = max;
  return { from, to };
};
const clampDate = (v: string, min: string | null, max: string | null) =>
  !v ? v : min && v < min ? min : max && v > max ? max : v;

// ── Short, readable label for the Payment column ──
const formatPaymentMode = (invoice: SavedInvoice): string => {
  const mode = invoice.payment_mode;
  if (!mode) return "—";
  if (mode === "Cash") return "Cash";
  if (mode === "GPay") return "GPay";
  const online = invoice.online_amount ?? 0;
  const cash = invoice.cash_amount ?? Math.max(invoice.total - online, 0);
  return `Both (₹${online.toFixed(2)} GPay / ₹${cash.toFixed(2)} Cash)`;
};

const SavedInvoices = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { locations, loading: companyLoading } = useCompany();
  const { canDelete, isAdmin } = useRole();
  const { restricted: locationRestricted, allowed: allowedLocations } = useLocationAccess();
  const perms = usePermissions();
  const historyFrom = perms.loading ? null : perms.historyFrom;
  const historyTo = perms.loading ? null : perms.historyTo;
  const [locationFilter, setLocationFilter] = useState("All");

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [shouldDownload, setShouldDownload] = useState(false);
  const [shouldPrint, setShouldPrint] = useState(false);

  const [businessName, setBusinessName] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [sealUrl, setSealUrl] = useState("");
  const [signatureUrl, setSignatureUrl] = useState("");
  const [upiId, setUpiId] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifscCode, setIfscCode] = useState("");

  // ?search=INV-123 (from a customer's page) pre-fills the search box
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedSearch = searchParams.get("search") ?? "";

  // ── Invoices | Drafts on one page (?view=drafts). Drafts share the search, date, customer,
  //    created-by and value filters; payment, location and overdue filters only apply to invoices. ──
  const view: "invoices" | "drafts" = searchParams.get("view") === "drafts" ? "drafts" : "invoices";
  const isDraftView = view === "drafts";
  const setView = (v: "invoices" | "drafts") => {
    const next = new URLSearchParams(searchParams);
    if (v === "drafts") next.set("view", "drafts"); else next.delete("view");
    setSearchParams(next, { replace: true });
  };
  const [drafts, setDrafts, hasDrafts] = useCachedState<InvoiceDraftRow[]>("invoice-drafts", []);
  const [draftsLoading, setDraftsLoading] = useState(true);
  const [draftBusyId, setDraftBusyId] = useState<string | null>(null);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    setDraftsLoading(true);
    listDrafts()
      .then((rows) => { if (alive) setDrafts(rows); })
      .catch((e: any) => {
        if (!alive) return;
        setDrafts([]);
        if (isDraftView) toast({ title: "Couldn't load drafts", description: e?.message, variant: "destructive" });
      })
      .finally(() => { if (alive) setDraftsLoading(false); });
    return () => { alive = false; };
    // Reload when switching to Drafts so it's always current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isDraftView]);

  const removeDraft = async (r: InvoiceDraftRow) => {
    if (!window.confirm(`Delete draft #${r.invoice_number || "—"}${r.customer_name ? ` for ${r.customer_name}` : ""}? This can't be undone.`)) return;
    setDraftBusyId(r.id);
    try {
      await deleteDraft(r.id);
      setDrafts((prev) => prev.filter((x) => x.id !== r.id));
      toast({ title: "Draft deleted" });
    } catch (e: any) {
      toast({ title: "Couldn't delete draft", description: e?.message, variant: "destructive" });
    }
    setDraftBusyId(null);
  };
  const [search, setSearch] = useState(linkedSearch);
  const [statusFilter, setStatusFilter] = useState("All");
  const [customerFilter, setCustomerFilter] = useState("All");
  const [paymentModeFilter, setPaymentModeFilter] = useState("All");
  const [createdByFilter, setCreatedByFilter] = useState("All");

  // ── Invoice value filter: Above / Below / Between an amount (kept in this browser) ──
  const [amountFilter, setAmountFilterState] = useState<AmountFilter>(loadAmountFilter);
  const setAmountFilter = (patch: Partial<AmountFilter>) => {
    setAmountFilterState((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem(AMOUNT_PREFS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  };
  const amountMinNum = amountFilter.min.trim() === "" ? NaN : parseFloat(amountFilter.min);
  const amountMaxNum = amountFilter.max.trim() === "" ? NaN : parseFloat(amountFilter.max);
  const amountFilterActive =
    (amountFilter.mode === "above" && !isNaN(amountMinNum)) ||
    (amountFilter.mode === "below" && !isNaN(amountMaxNum)) ||
    (amountFilter.mode === "between" && (!isNaN(amountMinNum) || !isNaN(amountMaxNum)));
  const amountRangeInvalid =
    amountFilter.mode === "between" && !isNaN(amountMinNum) && !isNaN(amountMaxNum) && amountMinNum > amountMaxNum;
  const [visibleCards, setVisibleCards] = useState<SummaryCardKey[]>(loadVisibleCards);
  const toggleCard = (key: SummaryCardKey, on: boolean) => {
    setVisibleCards((prev) => {
      const next = on ? SUMMARY_CARD_KEYS.filter((k) => k === key || prev.includes(k)) : prev.filter((k) => k !== key);
      try { localStorage.setItem(SUMMARY_PREFS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  };
  const resetCards = () => {
    setVisibleCards(DEFAULT_VISIBLE_CARDS);
    try { localStorage.removeItem(SUMMARY_PREFS_KEY); } catch { /* storage unavailable */ }
  };
  const [fromDate, setFromDate] = useState(getMonthStart());
  const [toDate, setToDate] = useState(getToday());
  // Kept per date range, so coming back to the page shows them at once
  const [invoices, setInvoices, hasInvoices] = useCachedState<SavedInvoice[]>(`invoices:${fromDate}:${toDate}`, []);
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);

  // ── Payment-mode prompt shown when an invoice is moved to Paid / Partial ──
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    invoice: SavedInvoice;
    status: "Paid" | "Partial";
  } | null>(null);
  const [dialogPaymentMode, setDialogPaymentMode] = useState<PaymentMode | undefined>(undefined);
  const [dialogOnlineAmount, setDialogOnlineAmount] = useState("");
  const [dialogPaidAmount, setDialogPaidAmount] = useState("");
  const [isSavingStatus, setIsSavingStatus] = useState(false);

  useEffect(() => {
    if (user && !perms.loading) fetchBusinessSettings();
  }, [user, perms.loading]);

  // Invoices are fetched for the chosen dates only (and again when the dates change),
  // so the page stays quick however many invoices the company has.
  useEffect(() => {
    if (!user || perms.loading || companyLoading) return;
    const t = setTimeout(fetchSavedInvoices, 250);
    return () => clearTimeout(t);
  }, [user, perms.loading, companyLoading, historyFrom, historyTo, fromDate, toDate]);

  // Start the date filter inside the person's history window
  useEffect(() => {
    if (perms.loading) return;
    const r = defaultRange(historyFrom, historyTo);
    // Opened from a customer's page: search every date they're allowed to see
    setFromDate(linkedSearch ? historyFrom ?? "" : r.from);
    setToDate(linkedSearch ? historyTo ?? "" : r.to);
  }, [perms.loading, historyFrom, historyTo, linkedSearch]);

  // ── Reset to page 1 whenever a filter changes ──
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, customerFilter, paymentModeFilter, fromDate, toDate, overdueOnly, locationFilter, createdByFilter, amountFilter]);

  const fetchBusinessSettings = async () => {
    try {
      const data = await loadBusinessSettings();
      setBusinessName(data.business_name || "");
      setBusinessAddress(data.business_address || "");
      setBusinessPhone(data.business_phone || "");
      setSealUrl(data.seal_url || "");
      setSignatureUrl(data.signature_url || "");
      setUpiId(data.upi_id || "");
      setBankName(data.bank_name || "");
      setAccountNumber(data.account_number || "");
      setIfscCode(data.ifsc_code || "");
    } catch {
      toast({ title: "Error", description: "Failed to load company details.", variant: "destructive" });
    }
  };

  const latestFetch = useRef(0);
  const [fetchingInvoices, setLoadingInvoices] = useState(true);
  const loadingInvoices = fetchingInvoices && !hasInvoices;
  const fetchSavedInvoices = async () => {
    const req = ++latestFetch.current;
    setLoadingInvoices(true);
    // The chosen dates, kept inside what this person may see (the database enforces that as well)
    const from = [fromDate, historyFrom].filter(Boolean).sort().pop() || null;
    const to = [toDate, historyTo].filter(Boolean).sort()[0] || null;
    try {
      const data = await loadInvoices({ from, to, locations });
      if (req !== latestFetch.current) return; // a newer date range was asked for meanwhile
      setInvoices(data);
    } catch {
      if (req === latestFetch.current) toast({ title: "Error", description: "Failed to load saved invoices.", variant: "destructive" });
    } finally {
      if (req === latestFetch.current) setLoadingInvoices(false);
    }
  };

  // ── Replaces what was received for the invoice; the status follows from the amount ──
  const saveStatusUpdate = async (
    invoice: SavedInvoice,
    status: PaymentStatus,
    mode: PaymentMode | null,
    paid: number,
    online: number,
  ): Promise<boolean> => {
    try {
      const payments = paymentsFrom({ status, mode: mode ?? undefined, total: invoice.total, paid, online });
      await setInvoicePayment(invoice.id, payments);
      const onl = payments.filter((x) => x.method !== "cash").reduce((t, x) => t + x.amount, 0);
      const csh = payments.filter((x) => x.method === "cash").reduce((t, x) => t + x.amount, 0);
      const amountPaid = onl + csh;
      const newStatus: PaymentStatus = amountPaid <= 0 ? "Unpaid" : amountPaid < invoice.total ? "Partial" : "Paid";
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === invoice.id
            ? {
                ...inv,
                payment_status: newStatus,
                amount_paid: amountPaid,
                payment_mode: amountPaid > 0 ? mode ?? undefined : undefined,
                online_amount: onl,
                cash_amount: csh,
              }
            : inv
        )
      );
      toast({ title: "Updated", description: `Status changed to ${newStatus}` });
      return true;
    } catch (e: any) {
      toast({ title: "Couldn't update status", description: invoiceErrorText(e), variant: "destructive" });
      return false;
    }
  };

  // ── Status dropdown handler:
  //    - Unpaid → nothing received, so clear payment mode and the split right away
  //    - Paid / Partial → ask how it was paid (Cash / GPay / Both) first ──
  const handleStatusChange = (invoice: SavedInvoice, status: PaymentStatus) => {
    if (status === (invoice.payment_status ?? "Unpaid")) return;

    if (status === "Unpaid") {
      saveStatusUpdate(invoice, "Unpaid", null, 0, 0);
      return;
    }

    setPendingStatusChange({ invoice, status });
    setDialogPaymentMode(invoice.payment_mode);
    setDialogOnlineAmount(
      invoice.payment_mode === "Both" && invoice.online_amount != null
        ? String(invoice.online_amount)
        : ""
    );
    setDialogPaidAmount(status === "Partial" && invoice.amount_paid > 0 && invoice.amount_paid < invoice.total ? String(invoice.amount_paid) : "");
  };

  const closeStatusDialog = () => {
    setPendingStatusChange(null);
    setDialogPaymentMode(undefined);
    setDialogOnlineAmount("");
    setDialogPaidAmount("");
  };

  const confirmStatusChange = async () => {
    if (!pendingStatusChange) return;
    const { invoice, status } = pendingStatusChange;

    if (!dialogPaymentMode) {
      toast({ title: "Payment mode required", description: "Please select how the customer paid (Cash, GPay, or Both).", variant: "destructive" });
      return;
    }

    const total = invoice.total || 0;
    const paid = status === "Partial" ? parseFloat(dialogPaidAmount) : total;
    if (status === "Partial" && (isNaN(paid) || paid <= 0 || paid >= total)) {
      toast({
        title: "Check the amount received",
        description: `Enter an amount more than ₹0 and less than ₹${total.toFixed(2)}.`,
        variant: "destructive",
      });
      return;
    }
    let online = 0;
    if (dialogPaymentMode === "GPay") {
      online = paid;
    } else if (dialogPaymentMode === "Both") {
      const entered = parseFloat(dialogOnlineAmount);
      if (isNaN(entered) || entered < 0 || entered > paid) {
        toast({
          title: "Invalid online amount",
          description: `Enter an online (GPay) amount between ₹0 and ₹${paid.toFixed(2)}.`,
          variant: "destructive",
        });
        return;
      }
      online = entered;
    }

    setIsSavingStatus(true);
    const ok = await saveStatusUpdate(invoice, status, dialogPaymentMode, paid, online);
    setIsSavingStatus(false);
    if (ok) closeStatusDialog();
  };

  const deleteInvoice = async (invoiceId: string) => {
    if (!canDelete) {
      toast({ title: "Access denied", description: "Only admins can delete invoices.", variant: "destructive" });
      return;
    }
    if (!user) return;
    const confirmed = window.confirm("Delete this invoice? Its items go back into stock and its payments are removed.");
    if (!confirmed) return;
    try {
      const result = await deleteInvoiceRow(invoiceId);
      toast({
        title: "Deleted",
        description: result === "cancelled"
          ? "Invoice removed and its stock returned. Its number stays used, so it won't be given to a new invoice."
          : "Invoice deleted.",
      });
      setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceId));
    } catch (e: any) {
      toast({ title: "Couldn't delete invoice", description: invoiceErrorText(e), variant: "destructive" });
    }
  };

  const convertToInvoice = savedToInvoice;

  // ── Reference doctor on a saved invoice (add, change or remove it from the preview) ──
  const [savingDoctor, setSavingDoctor] = useState(false);
  const changeDoctor = async (d: { id: string; name: string } | null) => {
    const inv = selectedInvoice;
    if (!inv) return;
    setSavingDoctor(true);
    try {
      const name = await setInvoiceDoctor(inv.id, d?.id ?? null);
      setInvoices((prev) => prev.map((x) => (x.id === inv.id ? { ...x, doctor_id: d?.id ?? null, doctor_name: name } : x)));
      setSelectedInvoice((cur) => (cur?.id === inv.id ? { ...cur, doctorId: d?.id ?? null, doctorName: name } : cur));
      toast({ title: d ? "Reference doctor saved" : "Reference doctor removed" });
    } catch (e) {
      toast({ title: "Couldn't change the doctor", description: doctorErrorText(e), variant: "destructive" });
    }
    setSavingDoctor(false);
  };

  const viewInvoice = (invoice: SavedInvoice) => {
    setSelectedInvoice(convertToInvoice(invoice));
    setShowPreview(true);
  };

  const downloadInvoice = (invoice: SavedInvoice) => {
    setSelectedInvoice(convertToInvoice(invoice));
    setShouldDownload(true);
  };

  const printInvoice = (invoice: SavedInvoice) => {
    setSelectedInvoice(convertToInvoice(invoice));
    setShowPreview(true);
    setShouldPrint(true);
  };

  useEffect(() => {
    if (shouldPrint && showPreview && selectedInvoice) {
      const timer = setTimeout(() => {
        window.print();
        setShouldPrint(false);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [shouldPrint, showPreview, selectedInvoice]);

  // ── Build the full, readable list of an invoice's line-item descriptions ──
  const getInvoiceDescription = (invoice: SavedInvoice): string => {
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const descriptions = items
      .map((item: any) => (item?.description || "").trim())
      .filter((d: string) => d.length > 0);

    if (descriptions.length === 0) return "—";
    return descriptions.join(", ");
  };

  // All locations of an invoice: its own location first, then any other its stock came from
  const locsOf = (i: SavedInvoice): string[] =>
    [...new Set([i.location, ...(i.locations ?? [])].filter(Boolean) as string[])];

  // Locations seen on invoices (for the filter); limited staff only ever get their own
  const invoiceLocations = [...new Set(invoices.flatMap(locsOf))].sort();

  const filteredInvoices = invoices.filter((invoice) => {
    // Limited staff: only invoices from their locations (the database enforces this too)
    const locs = locsOf(invoice);
    if (historyFrom && invoice.date < historyFrom) return false;
    if (historyTo && invoice.date > historyTo) return false;
    if (locationRestricted && !locs.some((l) => allowedLocations?.includes(l))) return false;
    if (locationFilter !== "All" && (locationFilter === "__none__" ? locs.length > 0 : !locs.includes(locationFilter))) return false;
    const matchesSearch =
      invoice.invoice_number.toLowerCase().includes(search.toLowerCase()) ||
      invoice.customer_name.toLowerCase().includes(search.toLowerCase()) ||
      (invoice.doctor_name ?? "").toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "All" || invoice.payment_status === statusFilter;
    const matchesCustomer = customerFilter === "All" || invoice.customer_name === customerFilter;
    const matchesPaymentMode = paymentModeFilter === "All" || invoice.payment_mode === paymentModeFilter;
    const matchesCreatedBy = createdByFilter === "All" || creatorOf(invoice) === createdByFilter;
    // Invoice value: limits are inclusive (₹5,000 "above 5000" is kept)
    const t = invoice.total || 0;
    const matchesAmount =
      amountFilter.mode === "above" ? isNaN(amountMinNum) || t >= amountMinNum
      : amountFilter.mode === "below" ? isNaN(amountMaxNum) || t <= amountMaxNum
      : amountFilter.mode === "between"
        ? (isNaN(amountMinNum) || t >= amountMinNum) && (isNaN(amountMaxNum) || t <= amountMaxNum)
      : true;
    const invoiceDate = new Date(invoice.date);
    const matchesFrom = fromDate ? invoiceDate >= new Date(fromDate) : true;
    const matchesTo = toDate ? invoiceDate <= new Date(toDate) : true;
    const isOverdue =
      invoice.number_of_days &&
      new Date(invoice.date).getTime() + invoice.number_of_days * 86400000 < Date.now();
    const matchesOverdue = overdueOnly ? isOverdue : true;
    return matchesSearch && matchesStatus && matchesCustomer && matchesPaymentMode && matchesCreatedBy && matchesAmount && matchesFrom && matchesTo && matchesOverdue;
  });

  // ── Pagination ──
  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / ROWS_PER_PAGE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedInvoices = filteredInvoices.slice(
    (safeCurrentPage - 1) * ROWS_PER_PAGE,
    safeCurrentPage * ROWS_PER_PAGE
  );

  // ── Drafts, through the filters that make sense for them ──
  const draftCreator = (d: InvoiceDraftRow) => d.updated_by_name || d.created_by_name || OWNER_LABEL;
  const draftDay = (d: InvoiceDraftRow) => (d.invoice_date || d.updated_at || "").slice(0, 10);
  const filteredDrafts = drafts.filter((d) => {
    const q = search.trim().toLowerCase();
    if (q && !`${d.invoice_number} ${d.customer_name}`.toLowerCase().includes(q)) return false;
    if (customerFilter !== "All" && d.customer_name !== customerFilter) return false;
    if (createdByFilter !== "All" && draftCreator(d) !== createdByFilter) return false;
    const t = d.total || 0;
    if (amountFilter.mode === "above" && !isNaN(amountMinNum) && t < amountMinNum) return false;
    if (amountFilter.mode === "below" && !isNaN(amountMaxNum) && t > amountMaxNum) return false;
    if (amountFilter.mode === "between" && ((!isNaN(amountMinNum) && t < amountMinNum) || (!isNaN(amountMaxNum) && t > amountMaxNum))) return false;
    const day = draftDay(d);
    if (fromDate && day && day < fromDate) return false;
    if (toDate && day && day > toDate) return false;
    return true;
  });

  const totalSales = filteredInvoices.reduce((s, i) => s + i.total, 0);
  // Money actually received (a partly paid invoice counts what was paid so far)
  const totalPaid = filteredInvoices.reduce((s, i) => s + (i.amount_paid || 0), 0);
  const totalPending = filteredInvoices.reduce((s, i) => s + Math.max(i.total - (i.amount_paid || 0), 0), 0);
  const totalOverdues = filteredInvoices.filter(
    (i) => i.number_of_days && new Date(i.date).getTime() + i.number_of_days * 86400000 < Date.now()
  ).length;
  // ── Payment-mode totals (based on the actual online/cash split, not just the mode label) ──
  const totalOnline = filteredInvoices.reduce((s, i) => s + (i.online_amount ?? 0), 0);
  const totalCash = filteredInvoices.reduce((s, i) => s + (i.cash_amount ?? 0), 0);

  // ── CSV export of the currently filtered invoices (respects date range + other filters) ──
  const escapeCsvField = (value: string | number): string => {
    const str = String(value ?? "");
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const exportToCSV = () => {
    if (filteredInvoices.length === 0) {
      toast({ title: "Nothing to export", description: "No invoices match the current filters.", variant: "destructive" });
      return;
    }

    const headers = [
      "Invoice Number",
      "Date",
      "Customer Name",
      "Customer Email",
      "Customer Phone",
      "Customer GSTIN",
      "Customer State",
      "Shipping Name",
      "Shipping Phone",
      "Shipping Email",
      "Shipping Address",
      "Shipping GSTIN",
      "Shipping State",
      "Description",
      "Status",
      "Subtotal",
      "Tax Rate (%)",
      "Tax Amount",
      "Discount",
      "Total",
      "Payment Mode",
      "Online (GPay) Amount",
      "Cash Amount",
      "Created By",
      "Location",
      "Stock From",
      "Reference Doctor",
    ];

    const rows = filteredInvoices.map((invoice) => {
      const online = invoice.online_amount ?? 0;
      const cash = invoice.cash_amount ?? 0;
      return [
        invoice.invoice_number,
        invoice.date,
        invoice.customer_name,
        invoice.customer_email || "",
        invoice.customer_phone || "",
        invoice.customer_gstin || "",
        invoice.customer_state || "",
        invoice.shipping_name || "",
        invoice.shipping_phone || "",
        invoice.shipping_email || "",
        invoice.shipping_address || "",
        invoice.shipping_gstin || "",
        invoice.shipping_state || "",
        getInvoiceDescription(invoice),
        invoice.payment_status || "Unpaid",
        invoice.subtotal?.toFixed(2) ?? "0.00",
        invoice.tax_rate ?? 0,
        invoice.tax_amount?.toFixed(2) ?? "0.00",
        invoice.discount?.toFixed(2) ?? "0.00",
        invoice.total.toFixed(2),
        invoice.payment_mode || "",
        online.toFixed(2),
        cash.toFixed(2),
        invoice.created_by || "Owner",
        invoice.location || "",
        locsOf(invoice).join(" | "),
        invoice.doctor_name || "",
      ];
    });

    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCsvField).join(","))
      .join("\n");

    // Prefix with BOM so Excel opens UTF-8 (₹ symbol etc.) correctly
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const rangeLabel = fromDate || toDate
      ? `_${fromDate || "start"}_to_${toDate || "end"}`
      : "";
    const filename = `saved-invoices${rangeLabel}.csv`;

    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({ title: "Exported", description: `${filteredInvoices.length} invoice${filteredInvoices.length !== 1 ? "s" : ""} exported to CSV.` });
  };

  const totalPartial = filteredInvoices.reduce((s, i) => s + (i.payment_status === "Partial" ? i.total : 0), 0);
  const totalUnpaid = filteredInvoices.reduce((s, i) => s + ((i.payment_status ?? "Unpaid") === "Unpaid" ? i.total : 0), 0);
  const totalTax = filteredInvoices.reduce((s, i) => s + (i.tax_amount || 0), 0);
  const totalDiscount = filteredInvoices.reduce((s, i) => s + (i.discount || 0), 0);
  const averageInvoice = filteredInvoices.length ? totalSales / filteredInvoices.length : 0;
  const overdueAmount = filteredInvoices.reduce(
    (s, i) =>
      s +
      (i.number_of_days &&
      i.payment_status !== "Paid" &&
      new Date(i.date).getTime() + i.number_of_days * 86400000 < Date.now()
        ? i.total
        : 0),
    0
  );

  // ── Summary cards — admin only; which ones show is chosen via the gear button ──
  const allSummaryCards: { label: SummaryCardKey; value: string; color: string }[] = [
    { label: "Total Sales", value: `₹${totalSales.toFixed(2)}`, color: "text-gray-900" },
    { label: "Paid", value: `₹${totalPaid.toFixed(2)}`, color: "text-green-600" },
    { label: "Pending", value: `₹${totalPending.toFixed(2)}`, color: "text-yellow-600" },
    { label: "Partial", value: `₹${totalPartial.toFixed(2)}`, color: "text-yellow-700" },
    { label: "Unpaid", value: `₹${totalUnpaid.toFixed(2)}`, color: "text-red-600" },
    { label: "Online (GPay)", value: `₹${totalOnline.toFixed(2)}`, color: "text-blue-600" },
    { label: "Cash", value: `₹${totalCash.toFixed(2)}`, color: "text-emerald-600" },
    { label: "Tax Collected", value: `₹${totalTax.toFixed(2)}`, color: "text-gray-700" },
    { label: "Discount Given", value: `₹${totalDiscount.toFixed(2)}`, color: "text-orange-600" },
    { label: "Average Invoice", value: `₹${averageInvoice.toFixed(2)}`, color: "text-gray-700" },
    { label: "Overdue Amount", value: `₹${overdueAmount.toFixed(2)}`, color: "text-red-600" },
    { label: "Overdues", value: String(totalOverdues), color: "text-red-600" },
    { label: "Invoices", value: String(filteredInvoices.length), color: "text-gray-900" },
  ];
  const summaryCards = allSummaryCards.filter((c) => visibleCards.includes(c.label));

  // People who created invoices in the loaded range (for the Created By filter)
  const creatorOptions = [...new Set(isDraftView ? drafts.map(draftCreator) : invoices.map(creatorOf))].sort((a, b) =>
    a === OWNER_LABEL ? -1 : b === OWNER_LABEL ? 1 : a.localeCompare(b)
  );

  // ── Derived values for the payment-mode dialog ──
  const invoiceTotal = pendingStatusChange?.invoice.total ?? 0;
  const isPartialDialog = pendingStatusChange?.status === "Partial";
  const dialogPaidNumber = parseFloat(dialogPaidAmount);
  const dialogPaidInvalid = isPartialDialog && (isNaN(dialogPaidNumber) || dialogPaidNumber <= 0 || dialogPaidNumber >= invoiceTotal);
  // What the Cash / GPay split applies to: the whole total, or the part received
  const pendingTotal = isPartialDialog ? (isNaN(dialogPaidNumber) ? 0 : Math.max(dialogPaidNumber, 0)) : invoiceTotal;
  const dialogOnlineNumber = parseFloat(dialogOnlineAmount);
  const dialogOnlineInvalid =
    dialogPaymentMode === "Both" &&
    dialogOnlineAmount !== "" &&
    (isNaN(dialogOnlineNumber) || dialogOnlineNumber < 0 || dialogOnlineNumber > pendingTotal);
  const dialogRemainingCash =
    dialogPaymentMode === "Both" && !isNaN(dialogOnlineNumber)
      ? Math.max(pendingTotal - Math.min(Math.max(dialogOnlineNumber, 0), pendingTotal), 0)
      : pendingTotal;

  // ── Shared bits, used by both the mobile cards and the desktop table ──
  const isInvoiceOverdue = (invoice: SavedInvoice) =>
    !!(
      invoice.number_of_days &&
      new Date(invoice.date).getTime() + invoice.number_of_days * 86400000 < Date.now() &&
      invoice.payment_status !== "Paid"
    );

  const statusTone = (status?: string) =>
    status === "Paid" ? "border-green-200 text-green-700"
    : status === "Partial" ? "border-yellow-200 text-yellow-700"
    : "border-red-200 text-red-600";

  const paymentModeTone = (mode?: string) =>
    mode === "Cash" ? "bg-emerald-50 text-emerald-700 border-emerald-200"
    : mode === "GPay" ? "bg-blue-50 text-blue-700 border-blue-200"
    : "bg-purple-50 text-purple-700 border-purple-200";

  // "Imphal" or "Imphal +1" (hover shows every location the stock came from)
  const renderLocation = (invoice: SavedInvoice, size: "sm" | "md" = "md") => {
    const locs = locsOf(invoice);
    if (locs.length === 0) return <span className="text-xs text-gray-400">—</span>;
    return (
      <span title={locs.length > 1 ? `Stock from: ${locs.join(", ")}` : undefined}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-700 ${size === "sm" ? "text-[11px]" : "text-xs"}`}>
        <MapPin className="h-3 w-3" />{locs[0]}
        {locs.length > 1 && <span className="rounded-full bg-sky-100 px-1 font-semibold">+{locs.length - 1}</span>}
      </span>
    );
  };

  const renderStatusSelect = (invoice: SavedInvoice, triggerClass: string) => (
    <Select
      value={invoice.payment_status ?? "Unpaid"}
      onValueChange={(v) => handleStatusChange(invoice, v as PaymentStatus)}
    >
      <SelectTrigger className={`${triggerClass} text-xs rounded-full ${statusTone(invoice.payment_status)}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="Paid"><span className="text-green-600">Paid</span></SelectItem>
        <SelectItem value="Partial"><span className="text-yellow-600">Partial</span></SelectItem>
        <SelectItem value="Unpaid"><span className="text-red-600">Unpaid</span></SelectItem>
      </SelectContent>
    </Select>
  );

  // ── Look of each summary card: icon + tint ──
  const cardStyle: Record<SummaryCardKey, { icon: typeof Wallet; tint: string }> = {
    "Total Sales": { icon: TrendingUp, tint: "bg-slate-100 text-slate-700" },
    "Paid": { icon: CheckCircle2, tint: "bg-green-100 text-green-700" },
    "Pending": { icon: Clock, tint: "bg-amber-100 text-amber-700" },
    "Partial": { icon: CircleDot, tint: "bg-yellow-100 text-yellow-700" },
    "Unpaid": { icon: XCircle, tint: "bg-red-100 text-red-600" },
    "Online (GPay)": { icon: Smartphone, tint: "bg-blue-100 text-blue-700" },
    "Cash": { icon: Banknote, tint: "bg-emerald-100 text-emerald-700" },
    "Tax Collected": { icon: Percent, tint: "bg-indigo-100 text-indigo-700" },
    "Discount Given": { icon: Tag, tint: "bg-orange-100 text-orange-700" },
    "Average Invoice": { icon: Wallet, tint: "bg-violet-100 text-violet-700" },
    "Overdue Amount": { icon: AlertTriangle, tint: "bg-red-100 text-red-600" },
    "Overdues": { icon: AlertTriangle, tint: "bg-rose-100 text-rose-600" },
    "Invoices": { icon: Receipt, tint: "bg-slate-100 text-slate-700" },
  };

  // How many filters differ from their defaults (shown on the Clear button)
  const defaults = defaultRange(historyFrom, historyTo);
  const activeFilterCount = [
    search !== "",
    !isDraftView && statusFilter !== "All",
    customerFilter !== "All",
    !isDraftView && paymentModeFilter !== "All",
    createdByFilter !== "All",
    !isDraftView && locationFilter !== "All",
    !isDraftView && overdueOnly,
    fromDate !== defaults.from || toDate !== defaults.to,
    amountFilterActive,
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearch(""); setStatusFilter("All"); setCustomerFilter("All"); setPaymentModeFilter("All");
    setFromDate(defaults.from); setToDate(defaults.to); setOverdueOnly(false); setLocationFilter("All"); setCreatedByFilter("All");
    setAmountFilter(DEFAULT_AMOUNT_FILTER);
  };

  // Short label like "≥ ₹5,000" for the header chip
  const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const amountLabel = !amountFilterActive
    ? ""
    : amountFilter.mode === "above" ? `≥ ${inr(amountMinNum)}`
    : amountFilter.mode === "below" ? `≤ ${inr(amountMaxNum)}`
    : !isNaN(amountMinNum) && !isNaN(amountMaxNum) ? `${inr(amountMinNum)} – ${inr(amountMaxNum)}`
    : !isNaN(amountMinNum) ? `≥ ${inr(amountMinNum)}` : `≤ ${inr(amountMaxNum)}`;

  const fieldLabel = "mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-slate-500";
  const fieldInput =
    "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-base text-slate-800 shadow-sm outline-none transition focus:border-green-500 focus:ring-2 focus:ring-green-500/20 sm:text-sm";

  const rangeText =
    fromDate || toDate ? `${fromDate || "start"} → ${toDate || "today"}` : "All dates";

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-8 lg:px-10">

        {/* ── Page Header ── */}
        <div className="mb-6">
          <Button onClick={() => navigate("/")} variant="ghost" size="sm" className="-ml-2 mb-2 h-8 px-2 text-slate-500 hover:text-slate-900">
            <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
          </Button>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green-600 text-white shadow-sm">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{isDraftView ? "Draft Invoices" : "Saved Invoices"}</h1>
                <p className="text-sm text-slate-500">
                  {rangeText} · {isDraftView
                    ? `${filteredDrafts.length} draft${filteredDrafts.length !== 1 ? "s" : ""}`
                    : `${filteredInvoices.length} invoice${filteredInvoices.length !== 1 ? "s" : ""}`}
                </p>
              </div>
            </div>
            {!isDraftView && (
              <div className="flex w-full gap-2 sm:w-auto">
                <Button onClick={exportToCSV} variant="outline" className="h-11 flex-1 rounded-lg bg-white shadow-sm sm:h-10 sm:flex-none">
                  <FileSpreadsheet className="mr-2 h-4 w-4 text-green-600" /> Export CSV
                </Button>
              </div>
            )}
          </div>

          {/* ── Invoices | Drafts ── */}
          <div role="tablist" aria-label="Show" className="mt-5 inline-flex w-full gap-1 rounded-xl bg-slate-200/70 p-1 sm:w-auto">
            {([
              ["invoices", "Invoices", invoices.length],
              ["drafts", "Drafts", drafts.length],
            ] as const).map(([key, label, n]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold transition sm:flex-none ${
                  view === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {key === "drafts" ? <FileText className="h-4 w-4 text-amber-600" /> : <Receipt className="h-4 w-4 text-green-600" />}
                {label}
                <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
                  key === "drafts" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
                }`}>{n}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Context banners ── */}
        {locationRestricted ? (
          <div className="mb-5 flex flex-col gap-2 sm:flex-row">
            {locationRestricted && (
              <div className="flex flex-1 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-800">
                <MapPin className="h-4 w-4 shrink-0" />
                <span>You can see invoices for: <b>{(allowedLocations ?? []).join(", ")}</b></span>
              </div>
            )}
          </div>
        ) : null}

        {/* ── Summary Cards (admin only), customizable via the gear button ── */}
        {isAdmin && !isDraftView && (
          <section className="mb-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-700">Summary</h2>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-8 rounded-lg bg-white px-3 text-slate-600 shadow-sm">
                    <Settings2 className="mr-1.5 h-4 w-4" /> Customize
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 rounded-xl p-0">
                  <div className="border-b px-4 py-3">
                    <p className="text-sm font-semibold text-slate-900">Summary values</p>
                    <p className="text-xs text-slate-500">Choose what shows at the top. Saved on this device.</p>
                  </div>
                  <div className="max-h-72 space-y-0.5 overflow-y-auto p-2">
                    {SUMMARY_CARD_KEYS.map((key) => {
                      const { icon: Icon, tint } = cardStyle[key];
                      return (
                        <label key={key} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                          <Checkbox
                            checked={visibleCards.includes(key)}
                            onCheckedChange={(c) => toggleCard(key, c === true)}
                          />
                          <span className={`flex h-6 w-6 items-center justify-center rounded-md ${tint}`}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-slate-700">{key}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="border-t p-2">
                    <Button variant="ghost" size="sm" className="w-full text-slate-600" onClick={resetCards}>
                      Reset to default
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
            {summaryCards.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-4 text-center text-sm text-slate-400">
                No summary values selected. Click <b>Customize</b> to pick some.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
                {summaryCards.map(({ label, value, color }, i) => {
                  const { icon: Icon, tint } = cardStyle[label];
                  return (
                    <div
                      key={label}
                      className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
                        i === 0 && summaryCards.length % 2 === 1 ? "col-span-2 sm:col-span-1" : ""
                      }`}
                    >
                      <div className="mb-3 flex items-center justify-between">
                        <p className="text-xs font-medium text-slate-500">{label}</p>
                        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${tint}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                      </div>
                      <p className={`truncate text-xl font-bold tabular-nums ${color}`}>
                        {loadingInvoices ? <span className="inline-block h-6 w-20 animate-pulse rounded bg-slate-100" /> : value}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ── Filters ── */}
        <section className="mb-6 rounded-xl border border-slate-200 bg-white shadow-sm">
          {/* Search + quick status */}
          <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:p-4 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                placeholder={isDraftView ? "Search draft # or customer" : "Search invoice # or customer"}
                className={`${fieldInput} pl-9`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {!isDraftView && <div className="flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
              {(["All", "Paid", "Partial", "Unpaid"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition lg:flex-none ${
                    statusFilter === s ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>}
          </div>

          {/* Detailed filters */}
          <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 sm:p-4 lg:grid-cols-4 xl:grid-cols-7 xl:items-end">
            <div>
              <label className={fieldLabel}>From</label>
              <input
                type="date"
                className={fieldInput}
                value={fromDate}
                min={historyFrom ?? undefined}
                max={historyTo ?? undefined}
                onChange={(e) => setFromDate(clampDate(e.target.value, historyFrom, historyTo))}
              />
            </div>
            <div>
              <label className={fieldLabel}>To</label>
              <input
                type="date"
                className={fieldInput}
                value={toDate}
                min={historyFrom ?? undefined}
                max={historyTo ?? undefined}
                onChange={(e) => setToDate(clampDate(e.target.value, historyFrom, historyTo))}
              />
            </div>

            {!isDraftView && <div>
              <label className={fieldLabel}>Payment Mode</label>
              <Select value={paymentModeFilter} onValueChange={setPaymentModeFilter}>
                <SelectTrigger className="h-10 rounded-lg border-slate-200 shadow-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All modes</SelectItem>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="GPay">GPay</SelectItem>
                  <SelectItem value="Both">Both</SelectItem>
                </SelectContent>
              </Select>
            </div>}

            <div>
              <label className={fieldLabel}>Customer</label>
              <Select value={customerFilter} onValueChange={setCustomerFilter}>
                <SelectTrigger className="h-10 rounded-lg border-slate-200 shadow-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All customers</SelectItem>
                  {[...new Set(isDraftView ? drafts.map((d) => d.customer_name).filter(Boolean) : invoices.map((i) => i.customer_name))].sort().map((name) => (
                    <SelectItem key={name} value={name}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className={fieldLabel}>Created By</label>
              <Select value={createdByFilter} onValueChange={setCreatedByFilter}>
                <SelectTrigger className="h-10 rounded-lg border-slate-200 shadow-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">Everyone</SelectItem>
                  {creatorOptions.map((name) => (
                    <SelectItem key={name} value={name}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* ── Invoice value: Above / Below / Between ── */}
            <div className="col-span-2">
              <label className={fieldLabel}>Invoice Value</label>
              <div className="flex gap-2">
                <Select
                  value={amountFilter.mode}
                  onValueChange={(v) => setAmountFilter({ mode: v as AmountMode })}
                >
                  <SelectTrigger className="h-10 w-[120px] shrink-0 rounded-lg border-slate-200 shadow-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any value</SelectItem>
                    <SelectItem value="above">Above</SelectItem>
                    <SelectItem value="below">Below</SelectItem>
                    <SelectItem value="between">Between</SelectItem>
                  </SelectContent>
                </Select>
                {(amountFilter.mode === "above" || amountFilter.mode === "between") && (
                  <div className="relative min-w-0 flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">₹</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      placeholder={amountFilter.mode === "between" ? "Min" : "Amount"}
                      className={`${fieldInput} pl-7 ${amountRangeInvalid ? "border-red-300 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                      value={amountFilter.min}
                      onChange={(e) => setAmountFilter({ min: e.target.value })}
                    />
                  </div>
                )}
                {(amountFilter.mode === "below" || amountFilter.mode === "between") && (
                  <div className="relative min-w-0 flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">₹</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      placeholder={amountFilter.mode === "between" ? "Max" : "Amount"}
                      className={`${fieldInput} pl-7 ${amountRangeInvalid ? "border-red-300 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                      value={amountFilter.max}
                      onChange={(e) => setAmountFilter({ max: e.target.value })}
                    />
                  </div>
                )}
                {amountFilter.mode === "any" && (
                  <p className="flex h-10 flex-1 items-center rounded-lg border border-dashed border-slate-200 px-3 text-xs text-slate-400">
                    Pick Above, Below or Between
                  </p>
                )}
              </div>
              {amountRangeInvalid && (
                <p className="mt-1 text-xs text-red-500">Min is higher than Max — no invoices will match.</p>
              )}
            </div>

            {!isDraftView && (invoiceLocations.length > 0 || locationRestricted) && (
              <div>
                <label className={fieldLabel}>Location</label>
                <Select value={locationFilter} onValueChange={setLocationFilter}>
                  <SelectTrigger className="h-10 rounded-lg border-slate-200 shadow-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">{locationRestricted ? "All my locations" : "All locations"}</SelectItem>
                    {(locationRestricted ? allowedLocations ?? [] : invoiceLocations).map((l) => (
                      <SelectItem key={l} value={l}>{l}</SelectItem>
                    ))}
                    {!locationRestricted && <SelectItem value="__none__">No location</SelectItem>}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1 xl:col-span-1">
              {isDraftView ? <span /> : (
                <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg px-1 text-sm text-slate-700">
                  <Checkbox checked={overdueOnly} onCheckedChange={(c) => setOverdueOnly(c === true)} />
                  Overdue only
                </label>
              )}
              {activeFilterCount > 0 && (
                <Button variant="ghost" size="sm" className="h-10 text-slate-500 hover:text-red-600" onClick={clearFilters}>
                  <X className="mr-1 h-4 w-4" /> Clear ({activeFilterCount})
                </Button>
              )}
            </div>
          </div>
        </section>

        {isDraftView ? (
          <DraftsList
            rows={filteredDrafts}
            totalCount={drafts.length}
            loading={draftsLoading && !hasDrafts}
            busyId={draftBusyId}
            onOpen={(r) => navigate(`/invoices?draft=${r.id}`)}
            onDelete={removeDraft}
            hasFilters={activeFilterCount > 0}
            onClearFilters={clearFilters}
          />
        ) : (
        <>
        {/* ── Invoice list ── */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-6">
            <div>
              <h2 className="font-semibold text-slate-900">Invoices</h2>
              <p className="text-xs text-slate-500">
                {filteredInvoices.length} result{filteredInvoices.length !== 1 ? "s" : ""}
                {filteredInvoices.length > 0 && <> · ₹{totalSales.toFixed(2)} total</>}
              </p>
            </div>
            {amountFilterActive && (
              <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-green-700">
                Value {amountLabel}
                <button
                  type="button"
                  aria-label="Remove value filter"
                  className="rounded-full p-0.5 hover:bg-green-100"
                  onClick={() => setAmountFilter(DEFAULT_AMOUNT_FILTER)}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>

          {/* Loading / empty states (shared) */}
          {paginatedInvoices.length === 0 && (
            loadingInvoices ? (
              <div className="space-y-3 p-4 sm:p-6">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
                  <Receipt className="h-6 w-6 text-slate-400" />
                </div>
                <p className="font-medium text-slate-700">No invoices found</p>
                <p className="mt-1 text-sm text-slate-500">Try a different date range or clear the filters.</p>
                {activeFilterCount > 0 && (
                  <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>Clear filters</Button>
                )}
              </div>
            )
          )}

          {paginatedInvoices.length > 0 && (
            <>
              {/* Mobile: cards */}
              <ul className="divide-y divide-slate-100 md:hidden">
                {paginatedInvoices.map((invoice) => {
                  const overdue = isInvoiceOverdue(invoice);
                  return (
                    <li key={invoice.id} className={`p-4 ${overdue ? "bg-red-50/60" : ""}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-semibold text-slate-900">{invoice.customer_name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            #{invoice.invoice_number} · {invoice.date}
                          </p>
                          {invoice.doctor_name && <p className="mt-0.5 truncate text-xs text-slate-500">Ref. {invoice.doctor_name}</p>}
                        </div>
                        <p className="shrink-0 text-base font-bold tabular-nums text-slate-900">₹{invoice.total.toFixed(2)}</p>
                      </div>

                      <p className="mt-2 line-clamp-2 break-words text-sm text-slate-600">
                        {getInvoiceDescription(invoice)}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {renderStatusSelect(invoice, "h-8 w-[104px]")}
                        {invoice.payment_mode && (
                          <span className={`max-w-full rounded-full border px-2 py-0.5 text-xs ${paymentModeTone(invoice.payment_mode)}`}>
                            {formatPaymentMode(invoice)}
                          </span>
                        )}
                        {overdue && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-600">Overdue</span>
                        )}
                        {locsOf(invoice).length > 0 && renderLocation(invoice)}
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                          {creatorOf(invoice)}
                        </span>
                      </div>

                      <div className={`mt-3 grid gap-2 ${canDelete ? "grid-cols-4" : "grid-cols-3"}`}>
                        <Button size="sm" variant="outline" className="h-10 flex-col gap-0.5 rounded-lg px-1 text-[11px] leading-none" onClick={() => viewInvoice(invoice)}>
                          <Eye className="h-4 w-4" /> View
                        </Button>
                        <Button size="sm" variant="outline" className="h-10 flex-col gap-0.5 rounded-lg px-1 text-[11px] leading-none" onClick={() => downloadInvoice(invoice)}>
                          <Download className="h-4 w-4" /> Download
                        </Button>
                        <Button size="sm" variant="outline" className="h-10 flex-col gap-0.5 rounded-lg px-1 text-[11px] leading-none" onClick={() => printInvoice(invoice)}>
                          <Printer className="h-4 w-4" /> Print
                        </Button>
                        {canDelete && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-10 flex-col gap-0.5 rounded-lg border-red-200 px-1 text-[11px] leading-none text-red-600 hover:bg-red-50 hover:text-red-700"
                            aria-label="Delete invoice"
                            onClick={() => deleteInvoice(invoice.id)}
                          >
                            <Trash2 className="h-4 w-4" /> Delete
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Desktop / tablet: table */}
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 hover:bg-slate-50">
                      <TableHead className="w-[48px] text-xs font-semibold uppercase tracking-wide text-slate-500">#</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Invoice</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Customer</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Description</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Location</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Status</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Payment</TableHead>
                      <TableHead className="text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Total</TableHead>
                      <TableHead className="text-xs font-semibold uppercase tracking-wide text-slate-500">Created By</TableHead>
                      <TableHead className="text-right text-xs font-semibold uppercase tracking-wide text-slate-500">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedInvoices.map((invoice, index) => {
                      const serialNumber = (safeCurrentPage - 1) * ROWS_PER_PAGE + index + 1;
                      const isOverdue = isInvoiceOverdue(invoice);
                      return (
                        <TableRow
                          key={invoice.id}
                          className={`group transition ${isOverdue ? "bg-red-50/60 hover:bg-red-50" : "hover:bg-slate-50"}`}
                        >
                          <TableCell className="text-xs text-slate-400">{serialNumber}</TableCell>
                          <TableCell>
                            <p className="font-medium text-slate-900">#{invoice.invoice_number}</p>
                            <p className="text-xs text-slate-500">{invoice.date}</p>
                          </TableCell>
                          <TableCell className="font-medium text-slate-800">
                            <div className="flex items-center gap-2">
                              <span className="max-w-[180px] truncate">{invoice.customer_name}</span>
                              {isOverdue && (
                                <span className="shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-600">Overdue</span>
                              )}
                            </div>
                            {invoice.doctor_name && <p className="max-w-[180px] truncate text-xs font-normal text-slate-500">Ref. {invoice.doctor_name}</p>}
                          </TableCell>
                          <TableCell className="max-w-[280px]">
                            <span className="line-clamp-2 break-words text-sm text-slate-600" title={getInvoiceDescription(invoice)}>
                              {getInvoiceDescription(invoice)}
                            </span>
                          </TableCell>
                          <TableCell>{renderLocation(invoice)}</TableCell>
                          <TableCell>{renderStatusSelect(invoice, "h-8 w-[104px]")}</TableCell>
                          <TableCell className="max-w-[220px]">
                            {invoice.payment_mode ? (
                              <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${paymentModeTone(invoice.payment_mode)}`}>
                                {formatPaymentMode(invoice)}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums text-slate-900">₹{invoice.total.toFixed(2)}</TableCell>
                          <TableCell>
                            <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${invoice.created_by ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                              {creatorOf(invoice)}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-500 hover:text-slate-900" title="View" aria-label="View invoice" onClick={() => viewInvoice(invoice)}>
                                <Eye className="h-4 w-4" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-500 hover:text-slate-900" title="Download PDF" aria-label="Download invoice" onClick={() => downloadInvoice(invoice)}>
                                <Download className="h-4 w-4" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-500 hover:text-slate-900" title="Print" aria-label="Print invoice" onClick={() => printInvoice(invoice)}>
                                <Printer className="h-4 w-4" />
                              </Button>
                              {canDelete && (
                                <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Delete" aria-label="Delete invoice" onClick={() => deleteInvoice(invoice.id)}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* ── Pagination ── */}
              <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p className="text-center text-sm text-slate-500 sm:text-left">
                  Showing <b className="text-slate-700">{(safeCurrentPage - 1) * ROWS_PER_PAGE + 1}–{Math.min(safeCurrentPage * ROWS_PER_PAGE, filteredInvoices.length)}</b> of{" "}
                  <b className="text-slate-700">{filteredInvoices.length}</b>
                </p>
                <div className="flex items-center justify-between gap-2 sm:justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 rounded-lg"
                    disabled={safeCurrentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <span className="px-2 text-sm text-slate-600">
                    Page {safeCurrentPage} of {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 rounded-lg"
                    disabled={safeCurrentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
        </>
        )}
        {/* ── Print-only styling: hide everything except the open preview when printing ── */}
        <style>{`
          @media print {
            body * { visibility: hidden; }
            .print-area, .print-area * { visibility: visible; }
            .print-area { position: absolute; top: 0; left: 0; width: 100%; }
          }
        `}</style>

        {/* ── Payment Mode Dialog (shown when moving an invoice to Paid / Partial) ── */}
        <Dialog
          open={!!pendingStatusChange}
          onOpenChange={(open) => { if (!open && !isSavingStatus) closeStatusDialog(); }}
        >
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle>
                Mark as {pendingStatusChange?.status}
                {pendingStatusChange && (
                  <span className="mt-1 block break-words text-sm font-normal text-gray-500">
                    Invoice #{pendingStatusChange.invoice.invoice_number} · {pendingStatusChange.invoice.customer_name} · ₹{invoiceTotal.toFixed(2)}
                  </span>
                )}
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4">
              {isPartialDialog && (
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">
                    Amount received so far <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    className="h-11 text-base sm:text-sm"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={invoiceTotal}
                    value={dialogPaidAmount}
                    onChange={(e) => setDialogPaidAmount(e.target.value)}
                    placeholder="Enter how much the customer paid"
                  />
                  {dialogPaidAmount !== "" && dialogPaidInvalid ? (
                    <p className="mt-1 text-xs text-red-500">
                      Enter an amount more than ₹0 and less than ₹{invoiceTotal.toFixed(2)}.
                    </p>
                  ) : !dialogPaidInvalid ? (
                    <p className="mt-1 text-xs text-gray-400">Balance due: ₹{Math.max(invoiceTotal - dialogPaidNumber, 0).toFixed(2)}</p>
                  ) : null}
                </div>
              )}
              <div>
                <Label className="mb-1 block text-xs text-gray-500">
                  Mode of Payment <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={dialogPaymentMode ?? ""}
                  onValueChange={(v: PaymentMode) => {
                    setDialogPaymentMode(v);
                    if (v !== "Both") setDialogOnlineAmount("");
                  }}
                >
                  <SelectTrigger className="h-11"><SelectValue placeholder="Select payment mode" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="GPay">GPay</SelectItem>
                    <SelectItem value="Both">Both (Cash + GPay)</SelectItem>
                  </SelectContent>
                </Select>
                {!dialogPaymentMode && <p className="mt-1 text-xs text-red-500">Payment mode is required.</p>}
              </div>

              {dialogPaymentMode === "Both" && (
                <div className="space-y-2">
                  <div>
                    <Label className="mb-1 block text-xs text-gray-500">Online Payment (GPay) Amount</Label>
                    <Input
                      className="h-11 text-base sm:text-sm"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={pendingTotal}
                      value={dialogOnlineAmount}
                      onChange={(e) => setDialogOnlineAmount(e.target.value)}
                      placeholder="Enter amount received via GPay"
                    />
                    {dialogOnlineInvalid && (
                      <p className="mt-1 text-xs text-red-500">
                        Online amount must be between ₹0 and ₹{pendingTotal.toFixed(2)}.
                      </p>
                    )}
                  </div>
                  <div className="flex justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
                    <span className="text-gray-500">Remaining Cash Payment</span>
                    <span className="font-semibold text-gray-800">₹{dialogRemainingCash.toFixed(2)}</span>
                  </div>
                </div>
              )}

              {dialogPaymentMode && dialogPaymentMode !== "Both" && (
                <div className="flex justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
                  <span className="text-gray-500">
                    {dialogPaymentMode === "Cash" ? "Cash Payment" : "Online Payment (GPay)"}
                  </span>
                  <span className="font-semibold text-gray-800">₹{pendingTotal.toFixed(2)}</span>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button variant="outline" className="h-11" onClick={closeStatusDialog} disabled={isSavingStatus}>
                  Cancel
                </Button>
                <Button
                  className="h-11"
                  onClick={confirmStatusChange}
                  disabled={
                    isSavingStatus ||
                    !dialogPaymentMode ||
                    dialogPaidInvalid ||
                    (dialogPaymentMode === "Both" && (dialogOnlineAmount === "" || dialogOnlineInvalid))
                  }
                >
                  {isSavingStatus ? "Saving..." : "Confirm"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* ── Preview Dialog: the A4 preview scrolls sideways inside the dialog on phones ── */}
        <Dialog open={showPreview} onOpenChange={(open) => { setShowPreview(open); if (!open) setShouldPrint(false); }}>
          <DialogContent className="print-area max-h-[90vh] w-[calc(100%-1rem)] max-w-4xl overflow-auto rounded-2xl p-3 sm:p-6">
            <DialogHeader />
            {selectedInvoice && (
              <div className="max-w-sm print:hidden">
                <p className="mb-1 text-xs text-slate-500">Reference doctor</p>
                <DoctorSelector doctorId={selectedInvoice.doctorId} doctorName={selectedInvoice.doctorName} busy={savingDoctor} onChange={(d) => void changeDoctor(d)} />
              </div>
            )}
            {selectedInvoice && (
              <div className="overflow-x-auto">
                <div className="min-w-[640px]">
                  <InvoicePreview
                    invoice={selectedInvoice}
                    businessName={businessName}
                    businessAddress={businessAddress}
                    businessPhone={businessPhone}
                    sealUrl={sealUrl}
                    signatureUrl={signatureUrl}
                    isPrint={true}
                    upiId={upiId}
                    bankName={bankName}
                    accountNumber={accountNumber}
                    ifscCode={ifscCode}
                  />
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* ── Hidden PDF Generator ── */}
        {selectedInvoice && (
          <InvoiceDownload
            invoice={selectedInvoice}
            businessName={businessName}
            businessAddress={businessAddress}
            businessPhone={businessPhone}
            sealUrl={sealUrl}
            signatureUrl={signatureUrl}
            upiId={upiId}
            bankName={bankName}
            accountNumber={accountNumber}
            ifscCode={ifscCode}
            triggerDownload={shouldDownload}
            onComplete={() => setShouldDownload(false)}
          />
        )}
      </div>
    </div>
  );
};

export default SavedInvoices;