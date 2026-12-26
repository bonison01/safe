// 📁 safesight/src/pages/Invoices.tsx
import { useState, useEffect, useRef } from "react";
import { BarcodeScanField, type ScanResult } from "@/components/inventory/BarcodeScanField";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { normalizeBarcode } from "@/lib/barcode";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { priceAt } from "@/lib/locationPricing";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { ArrowLeft, Plus, Save, Download, Upload, Package, Eye, EyeOff, LayoutPanelLeft, Rows, ScanBarcode, Minus, X, Check } from "lucide-react";
import InvoiceItem from "@/components/InvoiceItem";
import { InventorySearchResult } from "@/components/InvoiceItem";
import CustomerSelector from "@/components/CustomerSelector";
import DoctorSelector from "@/components/doctors/DoctorSelector";
import InvoicePreview from "@/components/InvoicePreview";
import BulkUploadDialog from "@/components/BulkUploadDialog";
import ProductSelector from "@/components/ProductSelector";
import InvoiceDownload from "@/components/InvoiceDownload";
import type { InventoryProduct } from "@/lib/inventoryData";
import { loadInventory } from "@/lib/inventoryData";
import { createInvoice, invoiceErrorText, loadBusinessSettings, paymentsFrom } from "@/lib/invoiceData";
import { useMe } from "@/hooks/useMe";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCompany } from "@/hooks/useCompany";
import { useLocationAccess } from "@/hooks/useLocationAccess";
import { MapPin, AlertTriangle, FileText, Lock } from "lucide-react";
import { getDraft, saveDraft as saveDraftRow, deleteDraft, countDrafts } from "@/lib/invoiceDrafts";

// ── Indian states + union territories, for the customer's "State" field ──
export const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

// ── Payment mode: how the customer paid for this invoice ──
export const PAYMENT_MODES = ["Cash", "GPay", "Both"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export interface InvoiceItem {
  id: string;
  date: string;
  orderId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  hsnCode?: string;
  itemTaxRate?: number;
  itemDiscountType?: "flat" | "percentage";
  itemDiscountValue?: number;
  itemDiscountAmount?: number;
  itemTaxAmount?: number;
  variantId?: string;
  variantDetails?: string;
  inventoryProductId?: string;
  /** Location whose price was used, and whether it was the default location */
  priceLocation?: string;
  priceIsDefault?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  // Email is optional — a customer can be created without one.
  email?: string | null;
  address: string;
  phone?: string;
  gstin?: string;
  state?: string;
}

// ── Full shipping contact — same shape as billing, every field optional.
//    Only populated/used when shippingSameAsBilling is false. ──
export interface ShippingDetails {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstin?: string;
  state?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  date: string;
  customer: Customer | null;
  items: InvoiceItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  discountType: "fixed" | "percentage";
  discountValue: number;
  discountAmount: number;
  total: number;
  numberOfDays?: number;
  paymentStatus?: "Paid" | "Unpaid" | "Partial";
  paymentInstructions: string;
  thankYouNote: string;
  inclusiveTax: boolean;
  created_by?: string | null;
  // ── Shipping ──
  shippingSameAsBilling?: boolean;
  shippingDetails?: ShippingDetails;
  // ── Payment mode: Cash / GPay / Both. When "Both", onlineAmount holds
  //    the GPay portion the customer entered and the remaining balance
  //    (total - onlineAmount) is treated as the cash portion.
  //    Not applicable (and hidden) when paymentStatus is "Unpaid". ──
  paymentMode?: PaymentMode;
  onlineAmount?: number;
  /** Partial: how much the customer has paid so far (cash + GPay) */
  paidAmount?: number;
  /** Reference doctor (Company settings → Doctors); the name is printed on the invoice */
  doctorId?: string | null;
  doctorName?: string | null;
}

// ── Resolves the shipping contact that should actually be shown/printed:
//    the customer's own details when "same as billing" is on (the
//    default), otherwise whatever was manually entered. Every field is
//    independently optional in both cases. ──
export const getEffectiveShippingDetails = (invoice: Invoice): ShippingDetails => {
  const sameAsBilling = invoice.shippingSameAsBilling ?? true;
  if (sameAsBilling) {
    return {
      name: invoice.customer?.name,
      phone: invoice.customer?.phone,
      email: invoice.customer?.email || undefined,
      address: invoice.customer?.address,
      gstin: invoice.customer?.gstin,
      state: invoice.customer?.state,
    };
  }
  return invoice.shippingDetails || {};
};

// ── Resolves the actual online/cash split for an invoice based on its
//    payment mode:
//    - Unpaid → nothing has been received yet (0 / 0)
//    - Cash   → everything is cash
//    - GPay   → everything is online
//    - Both   → online = the entered amount (clamped to [0, total]),
//               cash = whatever remains of the total ──
export const receivedAmount = (invoice: Invoice): number => {
  const total = invoice.total || 0;
  if (invoice.paymentStatus === "Paid") return total;
  if (invoice.paymentStatus === "Partial") return Math.min(Math.max(invoice.paidAmount ?? 0, 0), total);
  return 0;
};

export const getEffectivePaymentSplit = (invoice: Invoice): { online: number; cash: number } => {
  const received = receivedAmount(invoice);
  if (received <= 0) return { online: 0, cash: 0 };
  const mode = invoice.paymentMode;
  if (mode === "GPay") return { online: received, cash: 0 };
  if (mode === "Both") {
    const online = Math.min(Math.max(invoice.onlineAmount ?? 0, 0), received);
    return { online, cash: Math.max(received - online, 0) };
  }
  // Default / "Cash"
  return { online: 0, cash: received };
};

// ── Whether the payment section is complete enough to save/export:
//    not required when the invoice is Unpaid; otherwise a mode must be chosen,
//    Partial needs the amount received (more than 0, less than the total), and
//    "Both" needs a valid online amount (within what was received). ──
export const isPaymentModeValid = (invoice: Invoice): boolean => {
  if (invoice.paymentStatus === "Unpaid") return true;
  if (!invoice.paymentMode) return false;
  if (invoice.paymentStatus === "Partial") {
    const paid = invoice.paidAmount ?? 0;
    if (!(paid > 0 && paid < invoice.total)) return false;
  }
  if (invoice.paymentMode !== "Both") return true;
  return (
    typeof invoice.onlineAmount === "number" &&
    invoice.onlineAmount >= 0 &&
    invoice.onlineAmount <= receivedAmount(invoice)
  );
};

// ─────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────

const AUTO_LOCATION = "__auto__";

const InvoiceDetailsCard = ({
  invoice, setInvoice, user, businessName, setBusinessName,
  locations = [], saleLocation = AUTO_LOCATION, onSaleLocation, allowAuto = true, defaultLocation,
}: {
  invoice: Invoice;
  setInvoice: React.Dispatch<React.SetStateAction<Invoice>>;
  user: any;
  businessName: string;
  setBusinessName: (v: string) => void;
  locations?: string[];
  saleLocation?: string;
  onSaleLocation?: (v: string) => void;
  allowAuto?: boolean;
  defaultLocation?: string | null;
}) => (
  <Card className="shadow-sm border-0 ring-1 ring-gray-200">
    <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
      <CardTitle className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Invoice Details</CardTitle>
    </CardHeader>
    <CardContent className="px-4 pb-5 space-y-4 sm:px-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Invoice Number</Label>
          <Input className="h-11 sm:h-10" value={invoice.invoiceNumber} onChange={(e) => setInvoice((p) => ({ ...p, invoiceNumber: e.target.value }))} />
        </div>
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Invoice Date</Label>
          <Input className="h-11 sm:h-10" type="date" value={invoice.date} onChange={(e) => setInvoice((p) => ({ ...p, date: e.target.value }))} />
        </div>
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Due in (days)</Label>
          <Input className="h-11 sm:h-10" type="number" inputMode="numeric" value={invoice.numberOfDays} onChange={(e) => setInvoice((p) => ({ ...p, numberOfDays: parseInt(e.target.value) || 0 }))} />
        </div>
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Payment Status</Label>
          <Select
            value={invoice.paymentStatus}
            onValueChange={(v: "Paid" | "Unpaid" | "Partial") =>
              setInvoice((p) => ({
                ...p,
                paymentStatus: v,
                // Unpaid → no payment received, so clear any payment mode data
                ...(v === "Unpaid" ? { paymentMode: undefined, onlineAmount: undefined, paidAmount: undefined } : {}),
                ...(v === "Paid" ? { paidAmount: undefined } : {}),
              }))
            }
          >
            <SelectTrigger className="h-11 sm:h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Paid">Paid</SelectItem>
              <SelectItem value="Unpaid">Unpaid</SelectItem>
              <SelectItem value="Partial">Partial</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {invoice.paymentStatus && (
        <div className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${invoice.paymentStatus === "Paid" ? "bg-green-100 text-green-700 border-green-200"
            : invoice.paymentStatus === "Unpaid" ? "bg-red-100 text-red-700 border-red-200"
              : "bg-yellow-100 text-yellow-700 border-yellow-200"
          }`}>{invoice.paymentStatus}</div>
      )}
      {locations.length > 0 && onSaleLocation && (
        <div>
          <Label className="text-xs text-gray-500 mb-1 flex items-center gap-1">
            <MapPin className="h-3 w-3" /> Sell from location {!allowAuto && <span className="text-red-500">*</span>}
          </Label>
          <Select value={saleLocation} onValueChange={onSaleLocation}>
            <SelectTrigger className="h-11 sm:h-10"><SelectValue placeholder="Select location" /></SelectTrigger>
            <SelectContent>
              {allowAuto && (
                <SelectItem value={AUTO_LOCATION}>
                  Any location{defaultLocation ? ` (${defaultLocation} first)` : ""}
                </SelectItem>
              )}
              {locations.map((l) => <SelectItem key={l} value={l}>{l}{l === defaultLocation ? " ★" : ""}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="mt-1 text-xs text-gray-400">Stock is checked and deducted at this location.</p>
        </div>
      )}
      {!user && (
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Business Name</Label>
          <Input className="h-11 sm:h-10" placeholder="Enter your business name" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
        </div>
      )}
    </CardContent>
  </Card>
);

const CustomerCard = ({
  invoice, setInvoice, onAddNew,
}: {
  invoice: Invoice;
  setInvoice: React.Dispatch<React.SetStateAction<Invoice>>;
  onAddNew: () => void;
}) => (
  <Card className="shadow-sm border-0 ring-1 ring-gray-200">
    <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
      <CardTitle className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Customer</CardTitle>
    </CardHeader>
    <CardContent className="px-4 pb-5 space-y-3 sm:px-5">
      <CustomerSelector
        selectedCustomer={invoice.customer}
        onCustomerSelect={(customer) => setInvoice((p) => ({ ...p, customer }))}
      />
      <Button variant="outline" size="sm" className="h-10 w-full sm:w-auto" onClick={onAddNew}>
        <Plus className="w-4 h-4 mr-1" /> Add New Customer
      </Button>
      {invoice.customer && (
        <div className="mt-2 p-3 bg-gray-50 rounded-lg text-sm space-y-0.5 break-words">
          <p className="font-semibold text-gray-800">{invoice.customer.name}</p>
          {invoice.customer.email && <p className="text-gray-500">{invoice.customer.email}</p>}
          {invoice.customer.phone && <p className="text-gray-500">{invoice.customer.phone}</p>}
          {invoice.customer.address && <p className="text-gray-500">{invoice.customer.address}</p>}
          {invoice.customer.gstin && <p className="text-gray-500">GSTIN: {invoice.customer.gstin}</p>}
          {invoice.customer.state && <p className="text-gray-500">State: {invoice.customer.state}</p>}
        </div>
      )}
      <div className="border-t pt-3">
        <Label className="text-xs text-gray-500 mb-1 block">Reference doctor</Label>
        <DoctorSelector doctorId={invoice.doctorId} doctorName={invoice.doctorName}
          onChange={(d) => setInvoice((p) => ({ ...p, doctorId: d?.id ?? null, doctorName: d?.name ?? null }))} />
      </div>
    </CardContent>
  </Card>
);

// ── Shipping details: full contact info mirroring billing. Defaults to
//    "same as billing" (a read-only summary of the customer's own
//    details); unchecking reveals independent, all-optional fields. ──
const ShippingAddressCard = ({
  invoice, setInvoice,
}: {
  invoice: Invoice;
  setInvoice: React.Dispatch<React.SetStateAction<Invoice>>;
}) => {
  const sameAsBilling = invoice.shippingSameAsBilling ?? true;
  const shipping = invoice.shippingDetails || {};

  const updateShippingField = (field: keyof ShippingDetails, value: string) => {
    setInvoice((p) => ({
      ...p,
      shippingDetails: { ...(p.shippingDetails || {}), [field]: value },
    }));
  };

  const hasAnyBillingDetails = !!(
    invoice.customer?.name || invoice.customer?.phone || invoice.customer?.email ||
    invoice.customer?.address || invoice.customer?.gstin || invoice.customer?.state
  );

  return (
    <Card className="shadow-sm border-0 ring-1 ring-gray-200">
      <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
        <CardTitle className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Shipping Details</CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-5 space-y-3 sm:px-5">
        <label className="flex min-h-[40px] items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={sameAsBilling}
            onChange={(e) => setInvoice((p) => ({ ...p, shippingSameAsBilling: e.target.checked }))}
            className="w-4 h-4 accent-green-600"
          />
          <span className="text-sm text-gray-700 font-medium">Same as billing details</span>
        </label>

        {sameAsBilling ? (
          <div className="p-3 bg-gray-50 rounded-lg text-sm text-gray-500 space-y-0.5 min-h-[3rem] break-words">
            {hasAnyBillingDetails ? (
              <>
                {invoice.customer?.name && <p className="font-medium text-gray-700">{invoice.customer.name}</p>}
                {invoice.customer?.phone && <p>{invoice.customer.phone}</p>}
                {invoice.customer?.email && <p>{invoice.customer.email}</p>}
                {invoice.customer?.address && <p className="whitespace-pre-line">{invoice.customer.address}</p>}
                {invoice.customer?.gstin && <p>GSTIN: {invoice.customer.gstin}</p>}
                {invoice.customer?.state && <p>State: {invoice.customer.state}</p>}
              </>
            ) : (
              "Select a customer to use their billing details, or uncheck above to enter shipping details manually."
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs text-gray-500 mb-1 block">Name</Label>
                <Input
                  className="h-11 sm:h-10"
                  placeholder="Recipient name"
                  autoComplete="off"
                  value={shipping.name || ""}
                  onChange={(e) => updateShippingField("name", e.target.value)}
                />
              </div>
              <div>
                <Label className="text-xs text-gray-500 mb-1 block">Phone</Label>
                <Input
                  className="h-11 sm:h-10"
                  type="tel"
                  inputMode="tel"
                  placeholder="Phone number"
                  value={shipping.phone || ""}
                  onChange={(e) => updateShippingField("phone", e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label className="text-xs text-gray-500 mb-1 block">Email</Label>
              <Input
                className="h-11 sm:h-10"
                type="email"
                inputMode="email"
                placeholder="Email address"
                value={shipping.email || ""}
                onChange={(e) => updateShippingField("email", e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs text-gray-500 mb-1 block">Address</Label>
              <Textarea
                rows={3}
                placeholder="Enter the address this order should ship to"
                value={shipping.address || ""}
                onChange={(e) => updateShippingField("address", e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs text-gray-500 mb-1 block">GSTIN</Label>
                <Input
                  className="h-11 sm:h-10"
                  placeholder="e.g. 22AAAAA0000A1Z5"
                  value={shipping.gstin || ""}
                  onChange={(e) => updateShippingField("gstin", e.target.value.toUpperCase())}
                  maxLength={15}
                />
              </div>
              <div>
                <Label className="text-xs text-gray-500 mb-1 block">State</Label>
                <Select value={shipping.state || ""} onValueChange={(v) => updateShippingField("state", v)}>
                  <SelectTrigger className="h-11 sm:h-10"><SelectValue placeholder="Select state" /></SelectTrigger>
                  <SelectContent>
                    {INDIAN_STATES.map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-gray-400">All fields above are optional.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

// ── A scanned product waiting to be added to the invoice ──
export interface PendingScan {
  key: string;               // productId:variantId
  productId: string;
  variantId?: string;
  name: string;
  label: string;             // variant text, e.g. "M / Black"
  description: string;
  sku: string;
  hsn: string;
  unitPrice: number;
  qty: number;
  max: number;               // units available at the sell-from location when scanned
  barcode: string;
  priceLocation?: string;
  priceIsDefault: boolean;
}

// List of scanned products: check quantities, then add them all to the invoice
const ScannedItemsPanel = ({
  items, onQty, onRemove, onClear, onConfirm,
}: {
  items: PendingScan[];
  onQty: (key: string, qty: number) => void;
  onRemove: (key: string) => void;
  onClear: () => void;
  onConfirm: () => void;
}) => {
  if (items.length === 0) return null;
  const units = items.reduce((s, p) => s + p.qty, 0);
  const total = items.reduce((s, p) => s + p.qty * p.unitPrice, 0);
  return (
    <section aria-label="Scanned items" className="mb-4 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/60">
      <div className="flex items-center justify-between gap-2 border-b border-emerald-100 px-3 py-2.5">
        <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-emerald-900">
          <ScanBarcode className="h-4 w-4 shrink-0" />
          Scanned items
          <span className="font-normal text-emerald-800/70">· {items.length} product{items.length === 1 ? "" : "s"}, {units} unit{units === 1 ? "" : "s"}</span>
        </p>
        <button type="button" onClick={onClear} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-gray-500 hover:bg-red-50 hover:text-red-600">
          Clear all
        </button>
      </div>

      <ul className="divide-y divide-emerald-100">
        {items.map((s) => (
          <li key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-white/70 px-3 py-2.5">
            <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
              <p className="truncate text-sm font-medium text-gray-900" title={s.name}>{s.name}</p>
              <p className="truncate text-xs text-gray-500">
                {[s.label, `₹${s.unitPrice.toFixed(2)} each`, `${s.max} in stock`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex items-center rounded-lg border border-gray-200 bg-white" role="group" aria-label={`Quantity of ${s.name}`}>
              <button type="button" onClick={() => onQty(s.key, s.qty - 1)} disabled={s.qty <= 1} aria-label="One less"
                className="flex h-9 w-9 items-center justify-center text-gray-600 hover:bg-gray-50 disabled:opacity-30">
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="number" inputMode="numeric" min={1} max={s.max} value={s.qty}
                onChange={(e) => onQty(s.key, parseInt(e.target.value) || 1)}
                aria-label="Quantity"
                className="h-9 w-12 border-x border-gray-200 text-center text-sm font-semibold [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button type="button" onClick={() => onQty(s.key, s.qty + 1)} disabled={s.qty >= s.max} aria-label="One more"
                title={s.qty >= s.max ? "No more stock" : undefined}
                className="flex h-9 w-9 items-center justify-center text-gray-600 hover:bg-gray-50 disabled:opacity-30">
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <span className="ml-auto w-24 text-right text-sm font-semibold tabular-nums text-gray-900">₹{(s.qty * s.unitPrice).toFixed(2)}</span>
            <button type="button" onClick={() => onRemove(s.key)} aria-label={`Remove ${s.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600">
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">Total <b className="text-gray-900">₹{total.toFixed(2)}</b> <span className="text-xs text-gray-400">(before tax & discounts)</span></p>
        <Button type="button" onClick={onConfirm} className="h-11 bg-green-600 font-semibold text-white hover:bg-green-700">
          <Check className="mr-1.5 h-4 w-4" />Add {items.length} item{items.length === 1 ? "" : "s"} to invoice
        </Button>
      </div>
    </section>
  );
};

const ItemsCard = ({
  invoice, onAddItem, onUpdate, onDelete, onBulkUpload, onProductSelector, onInventorySearch,
  allowManualItems, onToggleManualItems, onScanBarcode,
  pendingScans, onPendingQty, onPendingRemove, onPendingClear, onPendingConfirm,
}: {
  onScanBarcode: (code: string) => Promise<ScanResult>;
  pendingScans: PendingScan[];
  onPendingQty: (key: string, qty: number) => void;
  onPendingRemove: (key: string) => void;
  onPendingClear: () => void;
  onPendingConfirm: () => void;
  invoice: Invoice;
  onAddItem: () => void;
  onUpdate: (id: string, updated: Partial<InvoiceItem>) => void;
  onDelete: (id: string) => void;
  onBulkUpload: () => void;
  onProductSelector: () => void;
  onInventorySearch: (query: string) => Promise<InventorySearchResult[]>;
  allowManualItems: boolean;
  onToggleManualItems: (v: boolean) => void;
}) => (
  <Card className="shadow-sm border-0 ring-1 ring-gray-200">
    <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide text-gray-700">Line Items</CardTitle>
        <label className="flex cursor-pointer items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 sm:order-2">
          <input
            type="checkbox"
            checked={allowManualItems}
            onChange={(e) => onToggleManualItems(e.target.checked)}
            className="h-4 w-4 accent-green-600"
          />
          Allow manual items (skip inventory link)
        </label>
        <div className="grid grid-cols-3 gap-2 sm:order-1 sm:flex">
          <Button onClick={onProductSelector} size="sm" variant="outline" className="h-10 px-2 sm:px-3">
            <Package className="mr-1 h-4 w-4" /> Inventory
          </Button>
          <Button onClick={onBulkUpload} size="sm" variant="outline" className="h-10 px-2 sm:px-3">
            <Upload className="mr-1 h-4 w-4" /> Bulk
          </Button>
          <Button onClick={onAddItem} size="sm" className="h-10 bg-green-600 px-2 text-white hover:bg-green-700 sm:px-3">
            <Plus className="mr-1 h-4 w-4" /> Add
          </Button>
        </div>
      </div>
      {allowManualItems && (
        <p className="text-xs text-amber-600 bg-amber-50 border border-amber-100 rounded-md px-3 py-1.5 mt-2">
          Manual items allowed — items not linked to inventory can be saved and downloaded, but their stock won't be tracked or deducted.
        </p>
      )}
    </CardHeader>
    <CardContent className="px-4 pb-5 sm:px-5">
      {/* Scan to add: scanner, typed code + Enter, or camera (keeps scanning item after item) */}
      <BarcodeScanField
        onScan={onScanBarcode}
        placeholder="Scan barcode, or type its number"
        className="mb-4"
      />
      <ScannedItemsPanel
        items={pendingScans}
        onQty={onPendingQty}
        onRemove={onPendingRemove}
        onClear={onPendingClear}
        onConfirm={onPendingConfirm}
      />
      {invoice.items.length === 0 ? (
        <div className="text-center py-12 text-gray-400 border-2 border-dashed rounded-lg">
          <Package className="w-8 h-8 mx-auto mb-2 opacity-30" />
          <p className="text-sm">No items yet. Scan a barcode, pick from inventory, or upload in bulk.</p>
        </div>
      ) : (
        invoice.items.map((item) => (
          <InvoiceItem
            key={item.id}
            item={item}
            onUpdate={(updated) => onUpdate(item.id, updated)}
            onDelete={() => onDelete(item.id)}
            onInventorySearch={onInventorySearch}
          />
        ))
      )}
    </CardContent>
  </Card>
);

const TotalsCard = ({
  invoice, setInvoice,
}: {
  invoice: Invoice;
  setInvoice: React.Dispatch<React.SetStateAction<Invoice>>;
}) => (
  <Card className="shadow-sm border-0 ring-1 ring-gray-200">
    <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
      <CardTitle className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Totals & Tax</CardTitle>
    </CardHeader>
    <CardContent className="px-4 pb-5 space-y-4 sm:px-5">
      <label className="flex min-h-[40px] items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={invoice.inclusiveTax}
          onChange={(e) => setInvoice((p) => ({ ...p, inclusiveTax: e.target.checked, taxRate: e.target.checked ? 0 : 18 }))}
          className="w-4 h-4 accent-green-600"
        />
        <span className="text-sm text-gray-700 font-medium">Prices include GST (inclusive tax)</span>
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Overall Tax Rate (%)</Label>
          <Input
            className="h-11 sm:h-10"
            type="number" inputMode="decimal" min={0}
            disabled={invoice.inclusiveTax}
            value={invoice.taxRate}
            onChange={(e) => setInvoice((p) => ({ ...p, taxRate: parseFloat(e.target.value) || 0 }))}
          />
          {invoice.inclusiveTax && <p className="text-xs text-gray-400 mt-1">Disabled — tax included in item prices</p>}
        </div>
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Overall Discount</Label>
          <div className="flex gap-1">
            <Select value={invoice.discountType} onValueChange={(v: "fixed" | "percentage") => setInvoice((p) => ({ ...p, discountType: v, discountValue: 0 }))}>
              <SelectTrigger className="h-11 w-20 sm:h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="percentage">%</SelectItem>
                <SelectItem value="fixed">₹</SelectItem>
              </SelectContent>
            </Select>
            <Input
              className="h-11 sm:h-10"
              type="number" inputMode="decimal" min={0}
              value={invoice.discountValue}
              onChange={(e) => setInvoice((p) => ({ ...p, discountValue: parseFloat(e.target.value) || 0 }))}
            />
          </div>
        </div>
      </div>
      {invoice.items.some((i) => (i.itemDiscountAmount ?? 0) > 0) && (
        <div className="bg-red-50 border border-red-100 rounded-lg px-3 py-2 space-y-1">
          <p className="text-xs font-medium text-red-600 mb-1">Per-item discounts applied:</p>
          {invoice.items.filter((i) => (i.itemDiscountAmount ?? 0) > 0).map((i) => (
            <div key={i.id} className="flex justify-between gap-2 text-xs text-red-500">
              <span className="truncate max-w-[60%]">{i.description || "Unnamed item"}</span>
              <span className="shrink-0">−₹{(i.itemDiscountAmount ?? 0).toFixed(2)}{i.itemDiscountType === "percentage" ? ` (${i.itemDiscountValue}%)` : ""}</span>
            </div>
          ))}
        </div>
      )}
      <div className="border-t pt-4 space-y-2 text-sm">
        <div className="flex justify-between gap-2 text-gray-500 text-xs">
          <span>Items subtotal (after per-item disc. & tax)</span>
          <span className="shrink-0">₹{invoice.subtotal.toFixed(2)}</span>
        </div>
        <div className="flex justify-between text-gray-600">
          <span className="flex items-center gap-1">
            {invoice.inclusiveTax ? "Overall Tax" : `Overall Tax (${invoice.taxRate}%)`}
            {invoice.inclusiveTax && <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded">Included</span>}
          </span>
          <span>{invoice.inclusiveTax ? "—" : `₹${invoice.taxAmount.toFixed(2)}`}</span>
        </div>
        {invoice.discountAmount > 0 && (
          <div className="flex justify-between text-red-500">
            <span>Overall Discount {invoice.discountType === "percentage" ? `(${invoice.discountValue}%)` : "(fixed)"}</span>
            <span>−₹{invoice.discountAmount.toFixed(2)}</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-base border-t pt-3 text-gray-900">
          <span>Total</span>
          <span className="text-green-600 text-lg">₹{invoice.total.toFixed(2)}</span>
        </div>
      </div>
    </CardContent>
  </Card>
);

// ── Payment mode: Cash / GPay / Both. Required before saving/downloading
//    unless the invoice is Unpaid (the card is hidden in that case).
//    When "Both" is picked, the user enters how much came in online (GPay)
//    and the remaining balance of the invoice total is treated as cash. ──
const PaymentModeCard = ({
  invoice, setInvoice,
}: {
  invoice: Invoice;
  setInvoice: React.Dispatch<React.SetStateAction<Invoice>>;
}) => {
  const mode = invoice.paymentMode;
  const { online, cash } = getEffectivePaymentSplit(invoice);
  const isPartial = invoice.paymentStatus === "Partial";
  const received = receivedAmount(invoice);
  const paidInvalid = isPartial && !((invoice.paidAmount ?? 0) > 0 && (invoice.paidAmount ?? 0) < invoice.total);
  const onlineExceedsTotal = mode === "Both" && (invoice.onlineAmount ?? 0) > received;

  return (
    <Card className="shadow-sm border-0 ring-1 ring-gray-200">
      <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
        <CardTitle className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
          Payment Mode <span className="text-red-500 normal-case font-normal">*</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-5 space-y-4 sm:px-5">
        {isPartial && (
          <div>
            <Label className="text-xs text-gray-500 mb-1 block">Amount received so far</Label>
            <Input
              className="h-11 sm:h-10"
              type="number"
              inputMode="decimal"
              min={0}
              max={invoice.total}
              value={invoice.paidAmount ?? ""}
              onChange={(e) => setInvoice((p) => ({ ...p, paidAmount: parseFloat(e.target.value) || 0 }))}
              placeholder="Enter how much the customer paid"
            />
            {paidInvalid ? (
              <p className="text-xs text-red-500 mt-1">
                Enter an amount more than ₹0 and less than the total (₹{invoice.total.toFixed(2)}).
              </p>
            ) : (
              <p className="text-xs text-gray-400 mt-1">Balance due: ₹{Math.max(invoice.total - received, 0).toFixed(2)}</p>
            )}
          </div>
        )}
        <div>
          <Label className="text-xs text-gray-500 mb-1 block">Mode of Payment</Label>
          <Select
            value={mode ?? ""}
            onValueChange={(v: PaymentMode) =>
              setInvoice((p) => ({
                ...p,
                paymentMode: v,
                // Reset the online amount whenever the mode changes away from "Both"
                onlineAmount: v === "Both" ? (p.onlineAmount ?? 0) : undefined,
              }))
            }
          >
            <SelectTrigger className="h-11 sm:h-10"><SelectValue placeholder="Select payment mode" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Cash">Cash</SelectItem>
              <SelectItem value="GPay">GPay</SelectItem>
              <SelectItem value="Both">Both (Cash + GPay)</SelectItem>
            </SelectContent>
          </Select>
          {!mode && <p className="text-xs text-red-500 mt-1">Payment mode is required.</p>}
        </div>

        {mode === "Both" && (
          <div className="space-y-2">
            <div>
              <Label className="text-xs text-gray-500 mb-1 block">Online Payment (GPay) Amount</Label>
              <Input
                className="h-11 sm:h-10"
                type="number"
                inputMode="decimal"
                min={0}
                max={received}
                value={invoice.onlineAmount ?? ""}
                onChange={(e) =>
                  setInvoice((p) => ({ ...p, onlineAmount: parseFloat(e.target.value) || 0 }))
                }
                placeholder="Enter amount received via GPay"
              />
              {onlineExceedsTotal && (
                <p className="text-xs text-red-500 mt-1">
                  Online amount can't be more than {isPartial ? "the amount received" : "the invoice total"} (₹{received.toFixed(2)}).
                </p>
              )}
            </div>
            <div className="flex justify-between bg-gray-50 rounded-lg px-3 py-2 text-sm">
              <span className="text-gray-500">Remaining Cash Payment</span>
              <span className="font-semibold text-gray-800">₹{cash.toFixed(2)}</span>
            </div>
          </div>
        )}

        {mode && mode !== "Both" && (
          <div className="flex justify-between bg-gray-50 rounded-lg px-3 py-2 text-sm">
            <span className="text-gray-500">{mode === "Cash" ? "Cash Payment" : "Online Payment (GPay)"}</span>
            <span className="font-semibold text-gray-800">₹{received.toFixed(2)}</span>
          </div>
        )}

        {mode === "Both" && (
          <p className="text-xs text-gray-400">
            Online: ₹{online.toFixed(2)} · Cash: ₹{cash.toFixed(2)}
          </p>
        )}
      </CardContent>
    </Card>
  );
};

const NotesCard = ({
  invoice, setInvoice,
}: {
  invoice: Invoice;
  setInvoice: React.Dispatch<React.SetStateAction<Invoice>>;
}) => (
  <Card className="shadow-sm border-0 ring-1 ring-gray-200">
    <CardHeader className="pb-3 pt-5 px-4 sm:px-5">
      <CardTitle className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Notes</CardTitle>
    </CardHeader>
    <CardContent className="px-4 pb-5 space-y-4 sm:px-5">
      <div>
        <Label className="text-xs text-gray-500 mb-1 block">Payment Instructions</Label>
        <Textarea rows={3} value={invoice.paymentInstructions} onChange={(e) => setInvoice((p) => ({ ...p, paymentInstructions: e.target.value }))} />
      </div>
      <div>
        <Label className="text-xs text-gray-500 mb-1 block">Thank You Note</Label>
        <Textarea rows={2} value={invoice.thankYouNote} onChange={(e) => setInvoice((p) => ({ ...p, thankYouNote: e.target.value }))} />
      </div>
    </CardContent>
  </Card>
);

const AddCustomerDialog = ({
  open, onOpenChange, newCustomer, setNewCustomer, onSave, isSaving,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  newCustomer: { name: string; email: string; address: string; phone: string; gstin: string; state: string };
  setNewCustomer: (v: any) => void;
  onSave: () => void;
  isSaving: boolean;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
      <DialogHeader><DialogTitle>Add New Customer</DialogTitle></DialogHeader>
      <div className="space-y-4">
        <div><Label>Name *</Label><Input className="h-11" value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} /></div>
        <div><Label>Email</Label><Input className="h-11" type="email" inputMode="email" value={newCustomer.email} onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })} /></div>
        <div><Label>Phone</Label><Input className="h-11" type="tel" inputMode="tel" value={newCustomer.phone} onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })} /></div>
        <div><Label>Address</Label><Textarea value={newCustomer.address} onChange={(e) => setNewCustomer({ ...newCustomer, address: e.target.value })} /></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>GSTIN</Label>
            <Input
              className="h-11"
              placeholder="e.g. 22AAAAA0000A1Z5"
              value={newCustomer.gstin}
              onChange={(e) => setNewCustomer({ ...newCustomer, gstin: e.target.value.toUpperCase() })}
              maxLength={15}
            />
          </div>
          <div>
            <Label>State</Label>
            <Select value={newCustomer.state} onValueChange={(v) => setNewCustomer({ ...newCustomer, state: v })}>
              <SelectTrigger className="h-11"><SelectValue placeholder="Select state" /></SelectTrigger>
              <SelectContent>
                {INDIAN_STATES.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button className="h-11" onClick={onSave} disabled={isSaving}>{isSaving ? "Saving..." : "Add Customer"}</Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
);

// ─────────────────────────────────────────────────────────
// HELPER: compute real stock (mirrors searchInventory logic)
// ─────────────────────────────────────────────────────────
// Units in one variant: per-location stock when the business uses locations, else stock_quantity
const variantUnits = (v: any): number => {
  const byLoc = v?.stock_by_location as Record<string, unknown> | null | undefined;
  if (byLoc && typeof byLoc === "object" && Object.keys(byLoc).length > 0) {
    return Object.values(byLoc).reduce<number>((s, q) => s + (Number(q) || 0), 0);
  }
  return Number(v?.stock_quantity) || 0;
};

// Units of a variant at the given locations (null = every location).
// Older stock without a location breakdown counts as the default location.
const variantUnitsAt = (v: any, order: string[] | null, defaultLoc: string | null): number => {
  if (!order) return variantUnits(v);
  const byLoc = v?.stock_by_location as Record<string, unknown> | null | undefined;
  if (byLoc && typeof byLoc === "object" && Object.keys(byLoc).length > 0) {
    return order.reduce<number>((s, l) => s + (Number(byLoc[l]) || 0), 0);
  }
  return defaultLoc && order.includes(defaultLoc) ? Number(v?.stock_quantity) || 0 : 0;
};

// Units of a product (all variants) at the given locations
const productUnitsAt = (prod: { current_stock: number; variants?: string | null }, order: string[] | null, defaultLoc: string | null): number => {
  let variants: any[] = [];
  try { variants = prod.variants ? JSON.parse(prod.variants) : []; } catch { variants = []; }
  if (variants.length === 0) {
    return !order || (defaultLoc && order.includes(defaultLoc)) ? Number(prod.current_stock) || 0 : 0;
  }
  return variants.reduce<number>((s, v) => s + variantUnitsAt(v, order, defaultLoc), 0);
};

const firstLine = (s: string) => (s || "").split("\n")[0].trim() || "item";

// ── Barcode helpers ──
// "M / Black / Nike" from a variant's own fields (whatever the business type uses)
const VARIANT_CORE_KEYS = new Set(["id", "stock_quantity", "unit_price", "cost_price", "hsn_code", "min_stock_level", "stock_by_location", "price_by_location", "stock_base_by_location", "label", "sku", "barcode"]);
const variantText = (v: any): string =>
  Object.entries(v || {})
    .filter(([k, val]) => !VARIANT_CORE_KEYS.has(k) && val !== "" && val !== null && val !== undefined && typeof val !== "object")
    .slice(0, 3).map(([, val]) => String(val)).join(" / ");


// One more of an item already on the invoice: scale its amount, tax and % discount with the quantity
const bumpQuantity = (it: InvoiceItem, add: number): InvoiceItem => {
  const q = Number(it.quantity) || 0;
  const nq = q + add;
  if (q <= 0) return { ...it, quantity: nq, amount: nq * (Number(it.unitPrice) || 0) };
  const ratio = nq / q;
  const flat = it.itemDiscountType === "flat" ? Number(it.itemDiscountAmount) || 0 : 0;
  return {
    ...it,
    quantity: nq,
    amount: Math.round(((Number(it.amount) + flat) * ratio - flat) * 100) / 100,
    itemTaxAmount: it.itemTaxAmount ? Math.round(it.itemTaxAmount * ratio * 100) / 100 : it.itemTaxAmount,
    itemDiscountAmount: it.itemDiscountType === "flat" ? it.itemDiscountAmount : it.itemDiscountAmount ? Math.round(it.itemDiscountAmount * ratio * 100) / 100 : it.itemDiscountAmount,
  };
};

// A blank invoice form (also used when leaving a draft for a new invoice)
const blankInvoice = (): Invoice => ({
  id: "",
  invoiceNumber: `INV-${Date.now()}`,
  date: new Date().toISOString().split("T")[0],
  customer: null,
  items: [],
  subtotal: 0,
  taxRate: 0,
  taxAmount: 0,
  discountType: "percentage",
  discountValue: 0,
  discountAmount: 0,
  total: 0,
  numberOfDays: 0,
  paymentStatus: "Unpaid",
  paymentInstructions: "Payment due within 10 days. Thank you for your business!",
  thankYouNote: "Thank you for choosing our services.",
  inclusiveTax: true,
  created_by: null,
  shippingSameAsBilling: true,
  shippingDetails: {},
  paymentMode: undefined,
  onlineAmount: undefined,
  doctorId: null,
  doctorName: null,
});

// ─────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────
const Invoices = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin } = useMe();
  const { activeLocations, defaultLocation, loading: companyLoading } = useCompany();

  const [layoutMode, setLayoutMode] = useState<"original" | "new">("new");
  const [showPreview, setShowPreview] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [triggerDownload, setTriggerDownload] = useState(false);
  const [businessSettings, setBusinessSettings] = useState<any>(null);
  const [businessName, setBusinessName] = useState("Your Business Name");
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [showProductSelector, setShowProductSelector] = useState(false);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: "", email: "", address: "", phone: "", gstin: "", state: "" });
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  // ── Store locations: which location this sale takes stock from ──
  const { restricted: locationRestricted, filterLocations } = useLocationAccess();
  const storeLocations = activeLocations.map((l) => l.name);
  const companyDefault: string | null = defaultLocation?.is_active ? defaultLocation.name : (storeLocations[0] ?? null);
  const [saleLocation, setSaleLocation] = useState<string>(AUTO_LOCATION);
  const myLocations = filterLocations(storeLocations);
  const hasLocations = storeLocations.length > 0;

  // Every product with its stock and prices per location (searched and scanned in memory;
  // the server checks stock again when the invoice is saved)
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const productsRef = useRef<InventoryProduct[]>([]);
  productsRef.current = products;
  const [productsLoaded, setProductsLoaded] = useState(false);
  const reloadProducts = async () => {
    try {
      const { products: list } = await loadInventory(activeLocations, isAdmin);
      setProducts(list);
    } catch (e) {
      console.error("Couldn't load inventory:", e);
    } finally {
      setProductsLoaded(true);
    }
  };
  useEffect(() => {
    if (companyLoading) return;
    reloadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyLoading, activeLocations.map((l) => l.id).join("|")]);

  // Limited staff must sell from one of their locations; everyone else defaults to "Any location"
  useEffect(() => {
    if (!locationRestricted) { setSaleLocation((cur) => (cur === AUTO_LOCATION || myLocations.includes(cur) ? cur : AUTO_LOCATION)); return; }
    setSaleLocation((cur) => (myLocations.includes(cur) ? cur
      : companyDefault && myLocations.includes(companyDefault) ? companyDefault : (myLocations[0] ?? "")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationRestricted, myLocations.join("|"), companyDefault]);

  // The locations stock may come from for this invoice (null = no locations set up → old behaviour)
  const saleOrder: string[] | null = !hasLocations
    ? null
    : saleLocation === AUTO_LOCATION
      ? [
          ...(companyDefault && myLocations.includes(companyDefault) ? [companyDefault] : []),
          ...myLocations.filter((l) => l !== companyDefault),
        ]
      : [saleLocation];

  // ── Toggle: when true, items don't need to be linked to an inventory product to save/export ──
  const [allowManualItems, setAllowManualItems] = useState(false);
  // ── "Why aren't these items linked to inventory?" (asked when saving with manual items) ──
  const [manualPromptOpen, setManualPromptOpen] = useState(false);
  const [manualChoice, setManualChoice] = useState("");
  const [manualDetails, setManualDetails] = useState("");

  const [invoice, setInvoice] = useState<Invoice>(blankInvoice);

  // ── Drafts: /invoices?draft=<id> opens a saved draft. A draft can be edited and saved again,
  //    but it can't be downloaded or printed until it's saved as a final invoice. ──
  const [searchParams, setSearchParams] = useSearchParams();
  const draftParam = searchParams.get("draft");
  // /invoices?bulk=1 (the old Bulk upload page) opens the bulk upload dialog
  useEffect(() => {
    if (searchParams.get("bulk") !== "1") return;
    setShowBulkUpload(true);
    const next = new URLSearchParams(searchParams);
    next.delete("bulk");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [draftId, setDraftId] = useState<string | null>(draftParam);
  const [draftLoading, setDraftLoading] = useState(!!draftParam);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const isDraft = !!draftId;

  const lastDraftParam = useRef<string | null>(draftParam);
  useEffect(() => {
    const was = lastDraftParam.current;
    lastDraftParam.current = draftParam;
    if (!draftParam) {
      setDraftId(null);
      setDraftLoading(false);
      // Left a draft for "New invoice" (same page, no remount): start from a clean form
      if (was) {
        setInvoice(blankInvoice());
        setAllowManualItems(false);
        setSaleLocation(AUTO_LOCATION);
        setPendingScans([]);
        fetchBusinessSettings();
      }
      return;
    }
    let alive = true;
    setDraftLoading(true);
    getDraft(draftParam)
      .then((d) => {
        if (!alive) return;
        const saved = d.data?.invoice ?? {};
        setInvoice((prev) => ({
          ...prev,
          ...saved,
          items: Array.isArray(saved.items) ? saved.items : [],
          shippingDetails: saved.shippingDetails ?? {},
        }));
        if (typeof d.data?.saleLocation === "string") setSaleLocation(d.data.saleLocation);
        if (typeof d.data?.allowManualItems === "boolean") setAllowManualItems(d.data.allowManualItems);
        setDraftId(d.id);
      })
      .catch((e: any) => {
        if (!alive) return;
        toast({ title: "Couldn't open draft", description: e?.message, variant: "destructive" });
        setDraftId(null);
        setSearchParams({}, { replace: true });
      })
      .finally(() => { if (alive) setDraftLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftParam]);

  useEffect(() => { if (user) countDrafts().then(setDraftCount); }, [user, draftId]);

  useEffect(() => { calculateTotals(); }, [invoice.items, invoice.taxRate, invoice.discountType, invoice.discountValue, invoice.inclusiveTax]);
  useEffect(() => { if (user) fetchBusinessSettings(); }, [user]);

  const fetchBusinessSettings = async () => {
    try {
      const data = await loadBusinessSettings();
      setBusinessSettings(data);
      setBusinessName(data.business_name || "");
      // An opened draft keeps its own notes
      if (draftParam) return;
      setInvoice((prev) => ({
        ...prev,
        paymentInstructions: data.payment_instructions || prev.paymentInstructions,
        thankYouNote: data.thank_you_note || prev.thankYouNote,
      }));
    } catch { console.error("Error fetching business settings"); }
  };

  // ── Inventory search for autocomplete ─────────────────
  const searchInventory = async (query: string): Promise<InventorySearchResult[]> => {
    if (!query.trim() || query.length < 2) return [];
    try {
      const q = query.trim().toLowerCase();
      const data = productsRef.current
        .filter((p) => p.name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase() === q)
        .slice(0, 8);

      // Price comes from the location this invoice sells from — the default location when none is chosen
      const priceLocation = hasLocations ? (saleLocation !== AUTO_LOCATION ? saleLocation : companyDefault) : null;
      const results = (data || []).map((product: any) => {
        let variants: any[] = [];
        try { variants = product.variants ? JSON.parse(product.variants) : []; } catch { variants = []; }
        // The variant that will be sold first: one with stock here, otherwise the first one
        const v = variants.find((x) => variantUnitsAt(x, saleOrder, companyDefault) > 0) ?? variants[0];
        return {
          id: product.id,
          name: product.name,
          description: product.description,
          sku: product.sku,
          unit_price: v ? priceAt(v, priceLocation).unit_price : Number(product.unit_price) || 0,
          // ── Stock at the location(s) this invoice sells from (same logic as save validation) ──
          current_stock: productUnitsAt(product, saleOrder, companyDefault),
          hsn_code: product.hsn_code || v?.hsn_code || "",
          price_location: priceLocation ?? undefined,
          price_is_default: !!priceLocation && saleLocation === AUTO_LOCATION,
        };
      });

      // ── In-stock items first (highest stock first), out-of-stock pushed to the bottom ──
      return results.sort((a, b) => {
        const inStockA = a.current_stock > 0;
        const inStockB = b.current_stock > 0;
        if (inStockA !== inStockB) return inStockA ? -1 : 1;
        return b.current_stock - a.current_stock;
      });
    } catch {
      return [];
    }
  };

  const calculateTotals = () => {
    const subtotal = invoice.items.reduce((sum, item) => sum + item.amount, 0);
    let taxAmount = 0;
    let total = subtotal;
    if (!invoice.inclusiveTax) {
      taxAmount = (subtotal * invoice.taxRate) / 100;
      total = subtotal + taxAmount;
    }
    const discountAmount = invoice.discountType === "percentage"
      ? (subtotal * invoice.discountValue) / 100
      : invoice.discountValue;
    total = Math.max(0, total - discountAmount);
    setInvoice((prev) => ({ ...prev, subtotal, taxAmount, discountAmount, total }));
  };

  const addItem = () => {
    const newItem: InvoiceItem = {
      id: Date.now().toString(),
      date: new Date().toISOString().split("T")[0],
      orderId: "", description: "", quantity: 1, unitPrice: 0, amount: 0,
      hsnCode: "", itemTaxRate: 0, itemDiscountType: "flat",
      itemDiscountValue: 0, itemDiscountAmount: 0, itemTaxAmount: 0,
    };
    setInvoice((prev) => ({ ...prev, items: [...prev.items, newItem] }));
  };

  const handleBulkItemsAdd = (items: InvoiceItem[]) => {
    setInvoice((prev) => ({ ...prev, items: [...prev.items, ...items] }));
    setShowBulkUpload(false);
    toast({ title: "Items added!", description: `Successfully added ${items.length} items.` });
  };

  const handleProductSelect = (product: InventoryProduct, quantity: number, variant?: any) => {
    let description = product.name;
    if (product.description) description += `\n${product.description}`;
    if (variant) {
      const label = variantText(variant);
      if (label) description += `\nVariant: ${label}`;
      if (variant.hsn_code) description += `\nHSN: ${variant.hsn_code}`;
    }
    // Prices can differ per location: use the price where this invoice sells from
    const priceLocation = saleLocation !== AUTO_LOCATION ? saleLocation : (companyDefault ?? null);
    const unitPrice = variant ? priceAt(variant, priceLocation).unit_price : product.unit_price;
    const newItem: InvoiceItem = {
      id: Date.now().toString(),
      date: new Date().toISOString().split("T")[0],
      orderId: product.sku || "", description, quantity, unitPrice,
      amount: quantity * unitPrice, hsnCode: variant?.hsn_code ?? "",
      itemTaxRate: 0, itemDiscountType: "flat", itemDiscountValue: 0,
      itemDiscountAmount: 0, itemTaxAmount: 0,
      variantId: variant?.id,
      variantDetails: variant ? variantText(variant) || undefined : undefined,
      inventoryProductId: product.id,
    };
    setInvoice((prev) => ({ ...prev, items: [...prev.items, newItem] }));
  };

  // ── Barcode scanning ──────────────────────────────────
  // A scan does NOT go straight onto the invoice. It goes into a "Scanned items" list,
  // where quantities can be checked, then "Add to invoice" moves everything to Line Items.
  const [pendingScans, setPendingScans] = useState<PendingScan[]>([]);
  const invoiceRef = useRef(invoice);
  invoiceRef.current = invoice;
  const pendingRef = useRef(pendingScans);
  pendingRef.current = pendingScans;

  const scanToList = async (raw: string): Promise<ScanResult> => {
    const code = normalizeBarcode(raw);
    if (!code) return { ok: false, message: "Empty barcode" };
    if (!productsLoaded) return { ok: false, message: "Still loading your products. Try again in a moment." };

    const product = productsRef.current.find((p) => normalizeBarcode(p.barcode ?? "") === code) ?? null;
    if (!product) return { ok: false, message: `No product has barcode ${code}. Add it to a product in Inventory first.` };

    let variants: any[] = [];
    try { variants = product.variants ? JSON.parse(product.variants) : []; } catch { variants = []; }
    // The barcode belongs to the product's main variant: offer that one first
    variants.sort((a, b) => (a.id === product.default_variant_id ? -1 : b.id === product.default_variant_id ? 1 : 0));

    // Units already on the invoice / already in the scanned list
    const items = invoiceRef.current.items;
    const pending = pendingRef.current;
    const sameVariant = (vid: string | null, other?: string) => vid === null || (other ?? null) === vid;
    const onInvoice = (vid: string | null) =>
      items.filter((i) => i.inventoryProductId === product.id && sameVariant(vid, i.variantId))
        .reduce((s, i) => s + (Number(i.quantity) || 0), 0);
    const inList = (vid: string | null) =>
      pending.filter((p) => p.productId === product.id && sameVariant(vid, p.variantId))
        .reduce((s, p) => s + p.qty, 0);

    // Which variant: the first one with stock left at the sell-from location(s)
    const where = hasLocations && saleLocation !== AUTO_LOCATION ? ` at ${saleLocation}` : "";
    let variant: any = null;
    let max = 0;
    if (variants.length > 0) {
      variant = variants.find((v) => variantUnitsAt(v, saleOrder, companyDefault) - onInvoice(v.id) - inList(v.id) > 0) ?? null;
      if (variant) max = variantUnitsAt(variant, saleOrder, companyDefault) - onInvoice(variant.id);
    } else {
      max = productUnitsAt(product, saleOrder, companyDefault) - onInvoice(null);
      if (max - inList(null) <= 0) max = 0;
    }
    if ((variants.length > 0 && !variant) || (variants.length === 0 && max <= 0)) {
      const already = onInvoice(null) + inList(null);
      return {
        ok: false,
        message: already > 0
          ? `${product.name}: no more stock${where} (${already} already scanned or on this invoice).`
          : `${product.name} is out of stock${where}.`,
      };
    }

    const label = variant ? variantText(variant) : "";
    const key = `${product.id}:${variant?.id ?? ""}`;
    const priceLocation = hasLocations ? (saleLocation !== AUTO_LOCATION ? saleLocation : companyDefault) : null;
    const unitPrice = variant ? priceAt(variant, priceLocation).unit_price : Number(product.unit_price) || 0;
    const hsn = variant?.hsn_code || product.hsn_code || "";
    let description = product.name;
    if (product.description) description += `\n${product.description}`;
    if (label) description += `\nVariant: ${label}`;
    if (hsn) description += `\nHSN: ${hsn}`;

    const existing = pending.find((p) => p.key === key);
    const nextQty = (existing?.qty ?? 0) + 1;
    setPendingScans((prev) => {
      const i = prev.findIndex((p) => p.key === key);
      if (i >= 0) {
        const p = prev[i];
        if (p.qty >= p.max) return prev;
        const copy = [...prev];
        copy[i] = { ...p, qty: p.qty + 1 };
        return copy;
      }
      return [...prev, {
        key, productId: product.id, variantId: variant?.id, name: product.name, label, description,
        sku: product.sku || "", hsn, unitPrice, qty: 1, max: Math.max(1, max), barcode: code,
        priceLocation: priceLocation ?? undefined, priceIsDefault: !!priceLocation && saleLocation === AUTO_LOCATION,
      }];
    });
    return { ok: true, message: `${product.name}${label ? ` (${label})` : ""} — ${nextQty} in scanned list. Tap “Add to invoice” when done.` };
  };

  const setPendingQty = (key: string, qty: number) =>
    setPendingScans((prev) => prev.map((p) => (p.key === key ? { ...p, qty: Math.max(1, Math.min(p.max, Math.floor(qty) || 1)) } : p)));
  const removePending = (key: string) => setPendingScans((prev) => prev.filter((p) => p.key !== key));
  const clearPending = () => setPendingScans([]);

  // Moves the scanned list onto the invoice (+qty when the same item is already there)
  const confirmPending = () => {
    const list = pendingRef.current;
    if (list.length === 0) return;
    setInvoice((prev) => {
      const items = [...prev.items];
      list.forEach((s, n) => {
        const idx = items.findIndex((i) => i.inventoryProductId === s.productId && (i.variantId ?? null) === (s.variantId ?? null));
        if (idx >= 0) { items[idx] = bumpQuantity(items[idx], s.qty); return; }
        items.push({
          id: `${Date.now()}-${n}-${Math.random().toString(36).slice(2, 7)}`,
          date: new Date().toISOString().split("T")[0],
          orderId: s.sku, description: s.description, quantity: s.qty, unitPrice: s.unitPrice,
          amount: Math.round(s.qty * s.unitPrice * 100) / 100, hsnCode: s.hsn,
          itemTaxRate: 0, itemDiscountType: "flat", itemDiscountValue: 0,
          itemDiscountAmount: 0, itemTaxAmount: 0,
          variantId: s.variantId,
          variantDetails: s.label || undefined,
          inventoryProductId: s.productId,
          priceLocation: s.priceLocation,
          priceIsDefault: s.priceIsDefault,
        });
      });
      return { ...prev, items };
    });
    const units = list.reduce((s, p) => s + p.qty, 0);
    toast({ title: "Added to invoice ✅", description: `${list.length} item${list.length === 1 ? "" : "s"} (${units} unit${units === 1 ? "" : "s"}) added to line items.` });
    setPendingScans([]);
  };

  // Prices and stock in the list belong to the sell-from location: start over if it changes
  useEffect(() => {
    if (pendingRef.current.length === 0) return;
    setPendingScans([]);
    toast({ title: "Scanned list cleared", description: "The sell-from location changed, so prices and stock changed too. Please scan again." });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleLocation]);

  // USB / Bluetooth scanner anywhere on the page (not while typing in a box or a dialog is open)
  useBarcodeScanner(async (code) => {
    const res = await scanToList(code);
    toast({ title: res.ok ? "Item scanned" : "Couldn't add item", description: res.message, variant: res.ok ? "default" : "destructive" });
  }, { enabled: !showBulkUpload && !showProductSelector && !showAddCustomer && !manualPromptOpen });

  const updateItem = (id: string, updatedItem: Partial<InvoiceItem>) => {
    setInvoice((prev) => ({
      ...prev,
      items: prev.items.map((item) => item.id === id ? { ...item, ...updatedItem } : item),
    }));
  };

  const deleteItem = (id: string) => {
    setInvoice((prev) => ({ ...prev, items: prev.items.filter((item) => item.id !== id) }));
  };

  const handleAddCustomer = async () => {
    if (!user) return;
    // Only the name is required — email is optional
    if (!newCustomer.name) {
      toast({ title: "Error", description: "Name is required", variant: "destructive" });
      return;
    }
    setIsSavingCustomer(true);
    try {
      const { data, error } = await supabase
        .from("customers")
        .insert({
          name: newCustomer.name.trim(),
          email: newCustomer.email.trim() || null,
          address: newCustomer.address.trim() || null,
          phone: newCustomer.phone.trim() || null,
          gstin: newCustomer.gstin.trim().toUpperCase() || null,
          state: newCustomer.state || null,
          kind: newCustomer.gstin.trim() ? "b2b" : "b2c",
        })
        .select()
        .single();
      if (error) throw error;
      setInvoice((prev) => ({
        ...prev,
        customer: {
          id: data.id, name: data.name, email: data.email, address: data.address ?? "",
          phone: data.phone ?? undefined, gstin: data.gstin ?? undefined, state: data.state ?? undefined,
        },
      }));
      toast({ title: "Customer added!", description: "Customer added and selected." });
      setShowAddCustomer(false);
      setNewCustomer({ name: "", email: "", address: "", phone: "", gstin: "", state: "" });
    } catch (e: any) {
      const dup = e?.code === "23505" && /gstin/i.test(`${e?.message} ${e?.details}`);
      toast({ title: "Couldn't add customer", description: dup ? "A customer with this GSTIN already exists. Pick them from the list instead." : e?.message || "Please try again.", variant: "destructive" });
    }
    setIsSavingCustomer(false);
  };

  // ── Payment mode only applies when the invoice is not Unpaid ──
  const showPaymentMode = invoice.paymentStatus !== "Unpaid";

  // ── Ready-to-save no longer requires inventory linkage when manual items are allowed.
  //    Payment mode must also be filled in (and, for "Both", a valid online amount),
  //    except for Unpaid invoices where it isn't applicable. ──
  const isInvoiceReadyToSave = !!invoice.customer
    && (!hasLocations || !locationRestricted || myLocations.includes(saleLocation))
    && invoice.items.length > 0
    && (allowManualItems || invoice.items.every((item) => !!item.inventoryProductId))
    && isPaymentModeValid(invoice);

  const readyToSaveHint = showPaymentMode
    ? "Select a customer, link every item to inventory (or enable \"Allow manual items\"), and choose a payment mode"
    : "Select a customer and link every item to inventory (or enable \"Allow manual items\")";

  // Items typed by hand (not picked from inventory) — their stock is NOT deducted
  const manualItems = invoice.items.filter((i) => !i.inventoryProductId && (i.description || "").trim());

  const saveInvoice = async (manualReason?: string) => {
    if (!user) {
      toast({ title: "Authentication required", description: "Please sign in to save invoices.", variant: "destructive" });
      return;
    }
    if (pendingScans.length > 0) {
      toast({ title: "Scanned items not added yet", description: "Tap “Add to invoice” in the Scanned items list, or clear it, before saving.", variant: "destructive" });
      return;
    }
    if (!invoice.customer) {
      toast({ title: "Customer required", description: "Please select a customer before saving.", variant: "destructive" });
      return;
    }
    if (invoice.items.length === 0) {
      toast({ title: "No items added", description: "Add at least one item before saving the invoice.", variant: "destructive" });
      return;
    }
    if (!allowManualItems) {
      const unlinkedItems = invoice.items.filter((item) => !item.inventoryProductId);
      if (unlinkedItems.length > 0) {
        toast({
          title: "Items not linked to inventory",
          description: unlinkedItems.length === 1
            ? `"${unlinkedItems[0].description || "One item"}" isn't linked to an inventory product. Select it from inventory before saving, or enable "Allow manual items".`
            : `${unlinkedItems.length} items aren't linked to an inventory product. Select each one from inventory before saving, or enable "Allow manual items".`,
          variant: "destructive",
        });
        return;
      }
    }
    if (invoice.paymentStatus !== "Unpaid" && !invoice.paymentMode) {
      toast({ title: "Payment mode required", description: "Please select how the customer paid (Cash, GPay, or Both) before saving.", variant: "destructive" });
      return;
    }
    if (!isPaymentModeValid(invoice)) {
      toast({
        title: invoice.paymentStatus === "Partial" ? "Check the amount received" : "Invalid online amount",
        description: invoice.paymentStatus === "Partial"
          ? `For a partly paid invoice, enter the amount received (more than ₹0, less than ₹${invoice.total.toFixed(2)}) and how it was paid.`
          : `Enter an online (GPay) amount between ₹0 and ₹${invoice.total.toFixed(2)}.`,
        variant: "destructive",
      });
      return;
    }

    if (hasLocations && locationRestricted && !myLocations.includes(saleLocation)) {
      toast({ title: "Choose a location", description: "Pick which of your locations this sale is from.", variant: "destructive" });
      return;
    }

    // Manual items skip stock deduction, so ask why before saving (shown in the Activity log)
    if (manualItems.length > 0 && !manualReason) {
      setManualChoice("");
      setManualDetails("");
      setManualPromptOpen(true);
      return;
    }

    setIsLoading(true);
    try {
      // The server numbers the invoice, checks and takes out the stock, and records the payment, all at once
      const { online, cash } = getEffectivePaymentSplit(invoice);
      const saved = await createInvoice(invoice, {
        location: hasLocations && saleLocation !== AUTO_LOCATION ? saleLocation : null,
        payments: paymentsFrom({
          status: invoice.paymentStatus, mode: invoice.paymentMode, total: invoice.total,
          paid: online + cash, online,
        }),
        manualReason: manualItems.length > 0 ? manualReason ?? null : null,
      });

      // The draft is now a real invoice — remove it from Drafts
      if (draftId) {
        try { await deleteDraft(draftId); } catch (e) { console.error("Couldn't remove draft after finalizing:", e); }
      }

      toast({
        title: `Invoice #${saved.invoice_number} saved!`,
        description: draftId ? "Draft finalized — it can now be downloaded and printed." : "Stock has been updated.",
      });
      navigate("/saved-invoices");
    } catch (e: any) {
      toast({ title: "Couldn't save invoice", description: invoiceErrorText(e), variant: "destructive" });
      // Stock may have changed since the page opened: show the latest numbers
      reloadProducts();
    }

    setIsLoading(false);
  };

  // ── Save as draft: no checks on customer / stock / payment, nothing deducted.
  //    Drafts can be opened and edited later, but can't be downloaded or printed. ──
  const saveAsDraft = async () => {
    if (!user) {
      toast({ title: "Authentication required", description: "Please sign in to save drafts.", variant: "destructive" });
      return;
    }
    if (!invoice.customer && invoice.items.length === 0 && pendingScans.length === 0) {
      toast({ title: "Nothing to save yet", description: "Choose a customer or add an item first.", variant: "destructive" });
      return;
    }
    setIsSavingDraft(true);
    try {
      const byName = user.user_metadata?.full_name ?? user.email ?? null;
      const id = await saveDraftRow({
        id: draftId,
        byName,
        payload: { invoice, saleLocation, allowManualItems },
      });
      const isNew = id !== draftId;
      toast({
        title: isNew ? "Saved as draft" : "Draft updated",
        description: pendingScans.length > 0
          ? "Scanned items that weren't added to the invoice are not part of the draft."
          : "Open it from Drafts to keep editing. Save it as an invoice to download or print.",
      });
      // Back to Saved Invoices, showing Drafts
      navigate("/saved-invoices?view=drafts");
    } catch (e: any) {
      toast({ title: "Couldn't save draft", description: e?.message || "Please try again.", variant: "destructive" });
    }
    setIsSavingDraft(false);
  };

  const exportToPDF = () => {
    if (isDraft) {
      toast({ title: "Drafts can't be downloaded", description: "Save it as an invoice first, then download or print it.", variant: "destructive" });
      return;
    }
    if (pendingScans.length > 0) {
      toast({ title: "Scanned items not added yet", description: "Tap “Add to invoice” in the Scanned items list, or clear it, before downloading.", variant: "destructive" });
      return;
    }
    if (!invoice.customer) {
      toast({ title: "Missing Customer", description: "Please select a customer before exporting.", variant: "destructive" });
      return;
    }
    if (invoice.items.length === 0) {
      toast({ title: "No items added", description: "Add at least one item before downloading the invoice.", variant: "destructive" });
      return;
    }
    if (!allowManualItems) {
      const unlinkedItemsForExport = invoice.items.filter((item) => !item.inventoryProductId);
      if (unlinkedItemsForExport.length > 0) {
        toast({
          title: "Items not linked to inventory",
          description: unlinkedItemsForExport.length === 1
            ? `"${unlinkedItemsForExport[0].description || "One item"}" isn't linked to an inventory product. Select it from inventory before downloading, or enable "Allow manual items".`
            : `${unlinkedItemsForExport.length} items aren't linked to an inventory product. Select each one from inventory before downloading, or enable "Allow manual items".`,
          variant: "destructive",
        });
        return;
      }
    }
    if (invoice.paymentStatus !== "Unpaid" && !invoice.paymentMode) {
      toast({ title: "Payment mode required", description: "Please select how the customer paid (Cash, GPay, or Both) before downloading.", variant: "destructive" });
      return;
    }
    if (!isPaymentModeValid(invoice)) {
      toast({
        title: invoice.paymentStatus === "Partial" ? "Check the amount received" : "Invalid online amount",
        description: invoice.paymentStatus === "Partial"
          ? `For a partly paid invoice, enter the amount received (more than ₹0, less than ₹${invoice.total.toFixed(2)}) and how it was paid.`
          : `Enter an online (GPay) amount between ₹0 and ₹${invoice.total.toFixed(2)}.`,
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Preparing Download", description: "Generating your invoice PDF..." });
    setTriggerDownload(true);
  };

  // The A4 preview is fixed-width, so on phones it scrolls sideways inside its own box
  const previewPanel = (
    <div className="relative overflow-x-auto rounded-lg border bg-white">
      {isDraft && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
          <span className="-rotate-[30deg] select-none text-[120px] font-black tracking-[0.2em] text-red-500/15">DRAFT</span>
        </div>
      )}
      <div className="min-w-[640px]">
        <InvoicePreview
          invoice={invoice}
          businessName={businessName || businessSettings?.business_name || ""}
          businessAddress={businessSettings?.business_address || ""}
          businessPhone={businessSettings?.business_phone || ""}
          sealUrl={businessSettings?.seal_url || ""}
          signatureUrl={businessSettings?.signature_url || ""}
          upiId={businessSettings?.upi_id}
          bankName={businessSettings?.bank_name}
          accountNumber={businessSettings?.account_number}
          ifscCode={businessSettings?.ifsc_code}
        />
      </div>
    </div>
  );

  // ── Preview / Save / Download buttons, shared by the desktop bar and the mobile bottom bar ──
  const actionButtons = (mobile: boolean) => (
    <>
      <Button
        onClick={() => setShowPreview((v) => !v)}
        variant="outline"
        size={mobile ? "icon" : layoutMode === "new" ? "sm" : "default"}
        className={mobile ? "h-11 w-11 shrink-0" : ""}
        aria-label={showPreview ? "Hide preview" : "Show preview"}
      >
        {showPreview ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        {!mobile && <span className="ml-1">{showPreview ? "Hide Preview" : "Show Preview"}</span>}
      </Button>
      {user && (
        <Button
          onClick={saveAsDraft}
          variant="outline"
          size={mobile ? "default" : layoutMode === "new" ? "sm" : "default"}
          disabled={isSavingDraft || isLoading || draftLoading}
          title="Save your progress without creating the invoice. Drafts can be edited later but not downloaded or printed."
          className={`border-dashed disabled:cursor-not-allowed disabled:opacity-50 ${mobile ? "h-11 px-3" : ""}`}
        >
          <FileText className={mobile ? "h-4 w-4" : "mr-2 h-4 w-4"} />
          {mobile
            ? <span className="ml-1">{isSavingDraft ? "…" : "Draft"}</span>
            : isSavingDraft ? "Saving..." : isDraft ? "Update Draft" : "Save as Draft"}
        </Button>
      )}
      {user && (
        <Button
          onClick={() => saveInvoice()}
          variant={isDraft ? "default" : "outline"}
          size={mobile ? "default" : layoutMode === "new" ? "sm" : "default"}
          disabled={isLoading || !isInvoiceReadyToSave || draftLoading}
          title={!isInvoiceReadyToSave ? readyToSaveHint : isDraft ? "Save this draft as a final invoice (stock is deducted now)" : undefined}
          className={`disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400 disabled:opacity-50 ${isDraft ? "bg-[#173B2E] text-white hover:bg-[#132A20]" : ""} ${mobile ? `h-11 ${isDraft ? "flex-1" : ""}` : ""}`}
        >
          <Save className="mr-2 h-4 w-4" />{isLoading ? "Saving..." : isDraft ? (mobile ? "Finalize" : "Save as Invoice") : "Save"}
        </Button>
      )}
      {isDraft ? (
        !mobile && (
          <span
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800"
            title="Drafts can't be downloaded or printed. Save it as an invoice first."
          >
            <Lock className="h-3.5 w-3.5" /> Download locked
          </span>
        )
      ) : (
        <Button
          onClick={exportToPDF}
          size={mobile ? "default" : layoutMode === "new" ? "sm" : "default"}
          disabled={!isInvoiceReadyToSave}
          title={!isInvoiceReadyToSave ? readyToSaveHint : undefined}
          className={`bg-gradient-to-r from-green-600 to-yellow-600 text-white hover:from-green-700 hover:to-yellow-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:bg-none disabled:text-gray-400 disabled:opacity-50 ${mobile ? "h-11 flex-1" : ""}`}
        >
          <Download className="mr-2 h-4 w-4" />{mobile ? "Download" : "Download Invoice"}
        </Button>
      )}
    </>
  );

  const topBar = (
    <>
      <div
        className={`mb-5 flex items-center justify-between gap-3 border-b bg-white py-3 shadow-sm md:sticky md:top-16 md:z-20 md:mb-8 ${
          layoutMode === "new" ? "-mx-4 px-4 sm:-mx-6 sm:px-6" : "-mx-4 px-4"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <Button onClick={() => navigate("/")} variant="ghost" size="sm" className="shrink-0" aria-label="Back">
            <ArrowLeft className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">{layoutMode === "new" ? "Back" : "Back to Dashboard"}</span>
          </Button>
          <div className="min-w-0">
            <h1 className={`bg-gradient-to-r from-green-600 to-yellow-600 bg-clip-text font-bold text-transparent ${layoutMode === "new" ? "text-lg" : "text-xl sm:text-3xl"}`}>
              {isDraft ? "Edit Draft Invoice" : "Create Invoice"}
            </h1>
            <p className={`flex items-center gap-2 truncate text-gray-600 ${layoutMode === "new" ? "text-xs" : "text-xs sm:text-sm"}`}>
              {isDraft && (
                <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">Draft</span>
              )}
              <span className="truncate">{businessName} — #{invoice.invoiceNumber}</span>
              {draftCount > 0 && (
                <Link to="/saved-invoices?view=drafts" className="shrink-0 font-medium text-green-700 underline-offset-2 hover:underline">
                  Drafts ({draftCount})
                </Link>
              )}
            </p>
          </div>
        </div>

        {/* Desktop actions */}
        <div className="hidden items-center gap-3 md:flex">
          <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-100 p-1">
            <button onClick={() => setLayoutMode("original")} title="Side-by-side"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${layoutMode === "original" ? "border border-gray-200 bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
              <LayoutPanelLeft className="h-3.5 w-3.5" /> Side
            </button>
            <button onClick={() => setLayoutMode("new")} title="Stacked"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${layoutMode === "new" ? "border border-gray-200 bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
              <Rows className="h-3.5 w-3.5" /> Stacked
            </button>
          </div>
          {actionButtons(false)}
        </div>
      </div>

      {/* Mobile bottom action bar: live total + Preview / Save / Download */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t bg-white/95 px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur md:hidden">
        <div className="min-w-0 pr-1">
          <p className="text-[11px] leading-none text-gray-500">Total</p>
          <p className="mt-1 text-lg font-bold leading-none text-green-600">₹{invoice.total.toFixed(2)}</p>
        </div>
        <div className="ml-auto flex flex-1 items-center justify-end gap-2">
          {actionButtons(true)}
        </div>
      </div>
    </>
  );

  const itemsCardProps = {
    invoice,
    onAddItem: addItem,
    onUpdate: updateItem,
    onDelete: deleteItem,
    onBulkUpload: () => setShowBulkUpload(true),
    onProductSelector: () => setShowProductSelector(true),
    onInventorySearch: searchInventory,
    allowManualItems,
    onToggleManualItems: setAllowManualItems,
    onScanBarcode: scanToList,
    pendingScans,
    onPendingQty: setPendingQty,
    onPendingRemove: removePending,
    onPendingClear: clearPending,
    onPendingConfirm: confirmPending,
  };

  return (
    <div className={`min-h-screen ${layoutMode === "original" ? "bg-gradient-to-br from-green-50 via-white to-yellow-50" : "bg-gray-50"}`}>
      <div className={`${layoutMode === "new" ? "mx-auto max-w-5xl px-4 py-4 sm:px-6 sm:py-6" : "container mx-auto px-4 py-4 sm:py-8"} pb-32 md:pb-8`}>
        {topBar}

        {/* ── Drafts can't be printed (browser print shows a notice instead of the page) ── */}
        {isDraft && (
          <style>{`@media print {
            body > * { display: none !important; }
            body::before {
              content: "This is a draft invoice. Save it as an invoice before printing.";
              display: block; padding: 48px 24px; text-align: center;
              font: 600 16px system-ui, sans-serif; color: #111;
            }
          }`}</style>
        )}
        {draftLoading && (
          <div className="mb-4 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">Opening draft…</div>
        )}
        {isDraft && !draftLoading && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              You're editing a <b>draft</b>. No stock has been taken yet, and it can't be downloaded or printed.
              Use <b>Update Draft</b> to keep your changes, or <b>Save as Invoice</b> to finalize it.
            </p>
          </div>
        )}

        {/* ══ ORIGINAL layout (side-by-side) ══ */}
        {layoutMode === "original" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-6">
              <InvoiceDetailsCard invoice={invoice} setInvoice={setInvoice} user={user} businessName={businessName} setBusinessName={setBusinessName}
                locations={myLocations} saleLocation={saleLocation} onSaleLocation={setSaleLocation}
                allowAuto={!locationRestricted} defaultLocation={companyDefault} />
              <CustomerCard invoice={invoice} setInvoice={setInvoice} onAddNew={() => setShowAddCustomer(true)} />
              <ShippingAddressCard invoice={invoice} setInvoice={setInvoice} />
              <ItemsCard {...itemsCardProps} />
              {showPaymentMode && <PaymentModeCard invoice={invoice} setInvoice={setInvoice} />}
              <Card>
                <div className="flex items-center gap-3 mt-2 p-2 rounded-md hover:bg-gray-50 transition">
                  <input type="checkbox" checked={invoice.inclusiveTax}
                    onChange={(e) => setInvoice((p) => ({ ...p, inclusiveTax: e.target.checked, taxRate: e.target.checked ? 0 : 18 }))}
                    className="w-4 h-4 accent-green-600 cursor-pointer" />
                  <Label className="cursor-pointer text-sm font-medium">Prices include GST</Label>
                </div>
                <CardHeader><CardTitle>Totals & Discounts</CardTitle></CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <Label>Tax Rate (%)</Label>
                      <Input className="h-11 sm:h-10" type="number" inputMode="decimal" value={invoice.taxRate} disabled={invoice.inclusiveTax}
                        onChange={(e) => setInvoice((p) => ({ ...p, taxRate: parseFloat(e.target.value) || 0 }))} />
                      {invoice.inclusiveTax && <p className="text-xs text-gray-500">Tax is already included in prices.</p>}
                    </div>
                    <div>
                      <Label>Discount Type</Label>
                      <Select value={invoice.discountType} onValueChange={(v: "fixed" | "percentage") => setInvoice((p) => ({ ...p, discountType: v }))}>
                        <SelectTrigger className="h-11 sm:h-10"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="percentage">Percentage (%)</SelectItem>
                          <SelectItem value="fixed">Fixed (₹)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="mt-4">
                    <Label>Discount {invoice.discountType === "percentage" ? "(%)" : "(₹)"}</Label>
                    <Input className="h-11 sm:h-10" type="number" inputMode="decimal" value={invoice.discountValue}
                      onChange={(e) => setInvoice((p) => ({ ...p, discountValue: parseFloat(e.target.value) || 0 }))} />
                  </div>
                  <div className="border-t mt-4 pt-4 space-y-2 text-sm">
                    <div className="flex justify-between"><span>Subtotal:</span><span>₹{invoice.subtotal.toFixed(2)}</span></div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2">
                        {invoice.inclusiveTax ? "Tax" : `Tax (${invoice.taxRate}%)`}
                        {invoice.inclusiveTax && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded">Included</span>}
                      </span>
                      <span>{invoice.inclusiveTax ? <span className="text-gray-400">—</span> : <>₹{invoice.taxAmount.toFixed(2)}</>}</span>
                    </div>
                    {invoice.discountAmount > 0 && (
                      <div className="flex justify-between text-red-600"><span>Discount:</span><span>-₹{invoice.discountAmount.toFixed(2)}</span></div>
                    )}
                    <div className="flex justify-between font-bold text-lg border-t pt-2"><span>Total:</span><span>₹{invoice.total.toFixed(2)}</span></div>
                  </div>
                </CardContent>
              </Card>
              <NotesCard invoice={invoice} setInvoice={setInvoice} />
            </div>
            {showPreview && <div className="lg:sticky lg:top-8">{previewPanel}</div>}
          </div>
        )}

        {/* ══ NEW layout (stacked) ══ */}
        {layoutMode === "new" && (
          <div className="space-y-4 sm:space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <InvoiceDetailsCard invoice={invoice} setInvoice={setInvoice} user={user} businessName={businessName} setBusinessName={setBusinessName}
                locations={myLocations} saleLocation={saleLocation} onSaleLocation={setSaleLocation}
                allowAuto={!locationRestricted} defaultLocation={companyDefault} />
              <CustomerCard invoice={invoice} setInvoice={setInvoice} onAddNew={() => setShowAddCustomer(true)} />
            </div>
            <ShippingAddressCard invoice={invoice} setInvoice={setInvoice} />
            <ItemsCard {...itemsCardProps} />
            {showPaymentMode && <PaymentModeCard invoice={invoice} setInvoice={setInvoice} />}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <NotesCard invoice={invoice} setInvoice={setInvoice} />
              <TotalsCard invoice={invoice} setInvoice={setInvoice} />
            </div>
            {showPreview && (
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Invoice Preview</h2>
                  <div className="flex-1 h-px bg-gray-200" />
                </div>
                {previewPanel}
              </div>
            )}
          </div>
        )}
      </div>

      <BulkUploadDialog open={showBulkUpload} onOpenChange={setShowBulkUpload} onItemsAdd={handleBulkItemsAdd} />
      <ProductSelector open={showProductSelector} onOpenChange={setShowProductSelector}
        onSelectProduct={(product, quantity, variant) => handleProductSelect(product, quantity, variant)} />
      <InvoiceDownload
        invoice={invoice}
        businessName={businessName || businessSettings?.business_name || ""}
        businessAddress={businessSettings?.business_address || ""}
        businessPhone={businessSettings?.business_phone || ""}
        sealUrl={businessSettings?.seal_url || ""}
        signatureUrl={businessSettings?.signature_url || ""}
        triggerDownload={triggerDownload}
        onComplete={() => {
          setTriggerDownload(false);
          toast({ title: "Download Complete", description: `Invoice ${invoice.invoiceNumber} downloaded successfully.` });
        }}
      />
      {/* ── Why are some items not linked to inventory? ── */}
      <Dialog open={manualPromptOpen} onOpenChange={(o) => { if (!isLoading) setManualPromptOpen(o); }}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" /> Items not linked to inventory
            </DialogTitle>
            <DialogDescription>
              Stock will <b>not</b> be deducted for {manualItems.length === 1 ? "this item" : `these ${manualItems.length} items`}.
              Say why, so it's clear in the Activity log.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
            {manualItems.map((i) => (
              <li key={i.id} className="flex justify-between gap-2">
                <span className="truncate text-amber-900">{(i.description || "").split("\n")[0]}</span>
                <span className="shrink-0 text-amber-700">× {i.quantity}</span>
              </li>
            ))}
          </ul>
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-sm">Reason <span className="text-red-500">*</span></Label>
              <div className="flex flex-wrap gap-2">
                {["Service / labour charge", "Not in inventory yet", "One-off / custom item", "Stock tracked elsewhere", "Other"].map((r) => (
                  <button key={r} type="button" onClick={() => setManualChoice(r)} aria-pressed={manualChoice === r}
                    className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                      manualChoice === r ? "border-amber-500 bg-amber-500 text-white" : "border-gray-200 bg-white text-gray-700 hover:bg-amber-50"
                    }`}>
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label className="mb-1.5 block text-sm">
                Details {manualChoice === "Other" ? <span className="text-red-500">*</span> : <span className="font-normal text-gray-400">(optional)</span>}
              </Label>
              <Textarea rows={3} maxLength={300} className="text-base sm:text-sm"
                placeholder="e.g. Installation charge, no stock involved"
                value={manualDetails} onChange={(e) => setManualDetails(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" disabled={isLoading} onClick={() => setManualPromptOpen(false)}>Back</Button>
            <Button
              disabled={isLoading || !manualChoice || (manualChoice === "Other" && manualDetails.trim().length < 3)}
              className="bg-amber-500 text-white hover:bg-amber-600"
              onClick={async () => {
                const reason = [manualChoice, manualDetails.trim()].filter(Boolean).join(" — ");
                setManualPromptOpen(false);
                await saveInvoice(reason);
              }}
            >
              {isLoading ? "Saving…" : "Save invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AddCustomerDialog
        open={showAddCustomer}
        onOpenChange={setShowAddCustomer}
        newCustomer={newCustomer}
        setNewCustomer={setNewCustomer}
        onSave={handleAddCustomer}
        isSaving={isSavingCustomer}
      />
    </div>
  );
};

export default Invoices;