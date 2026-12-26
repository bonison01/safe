// 📁 safesight/src/hooks/useInvoicePrefs.ts
// Safesight's invoice design (shared by the preview, the PDF and the settings page).
// It is part of Company settings (company_settings.invoice_*).
import { useMemo } from "react";
import { useCompany } from "@/hooks/useCompany";
import { DEFAULT_PREFS, prefsFromCompany, type InvoicePrefs } from "@/lib/invoiceTemplates";

export const useInvoicePrefs = (): { prefs: InvoicePrefs; loading: boolean; refresh: () => Promise<void> } => {
  const { company, loading, refresh } = useCompany();
  // Same object until the settings change (the settings page compares against it)
  const prefs = useMemo(() => (company ? prefsFromCompany(company) : DEFAULT_PREFS), [company]);
  return {
    prefs,
    loading,
    refresh,
  };
};
