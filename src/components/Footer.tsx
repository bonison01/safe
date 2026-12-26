// 📁 safesight/src/components/Footer.tsx
// Small footer: company name, legal links, delete account (needed by Google Play).
// Values in src/lib/legalInfo.ts still shown as "[…]" placeholders are hidden until filled in.
import { Link } from "react-router-dom";
import { Mail, Phone } from "lucide-react";
import { useCompany } from "@/hooks/useCompany";
import { LEGAL } from "@/lib/legalInfo";

const filled = (v: string) => !!v && !/^\[.*\]$/.test(v.trim());

const Footer = () => {
  const { name } = useCompany();
  return (
    <footer className="mt-12 border-t border-black/[0.06] bg-white">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-6 text-sm text-[#132A20]/60 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div className="space-y-1">
          <p className="font-semibold text-[#132A20]">© {new Date().getFullYear()} {filled(LEGAL.legalName) ? LEGAL.legalName : name}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {filled(LEGAL.supportEmail) && (
              <a href={`mailto:${LEGAL.supportEmail}`} className="inline-flex items-center gap-1.5 hover:text-[#173B2E]"><Mail className="h-3.5 w-3.5" />{LEGAL.supportEmail}</a>
            )}
            {filled(LEGAL.phone) && (
              <a href={`tel:${LEGAL.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 hover:text-[#173B2E]"><Phone className="h-3.5 w-3.5" />{LEGAL.phone}</a>
            )}
          </div>
        </div>
        <nav className="flex flex-wrap gap-x-4 gap-y-2">
          <Link to="/book" className="hover:text-[#173B2E]">Book appointment</Link>
          <Link to="/careers" className="hover:text-[#173B2E]">Careers</Link>
          <Link to="/privacy" className="hover:text-[#173B2E]">Privacy</Link>
          <Link to="/terms" className="hover:text-[#173B2E]">Terms</Link>
          <Link to="/refund-policy" className="hover:text-[#173B2E]">Refunds</Link>
          <Link to="/delete-account" className="hover:text-[#173B2E]">Delete account</Link>
        </nav>
      </div>
    </footer>
  );
};

export default Footer;