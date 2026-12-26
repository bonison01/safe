// src/components/legal/LegalPage.tsx
import { ReactNode, useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ChevronDown, FileText, Printer, ShieldCheck, ReceiptText } from "lucide-react";
import { LEGAL } from "@/lib/legalInfo";

export type LegalSection = { id: string; title: string; body: ReactNode };

const PAGES = [
  { to: "/privacy", label: "Privacy Policy", icon: ShieldCheck },
  { to: "/terms", label: "Terms of Use", icon: FileText },
  { to: "/refund-policy", label: "Refund & Cancellation", icon: ReceiptText },
];

type Props = { title: string; intro: ReactNode; sections: LegalSection[] };

const LegalPage = ({ title, intro, sections }: Props) => {
  const [active, setActive] = useState(sections[0]?.id);

  useEffect(() => {
    document.title = `${title} · ${LEGAL.brand}`;
    window.scrollTo(0, 0);
  }, [title]);

  // highlight the section currently on screen
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "-80px 0px -65% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);

  return (
    <div className="min-h-full">
      {/* Header band */}
      <div className="border-b border-black/[0.06] bg-[#173B2E] text-white print:bg-white print:text-black">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
          <nav className="flex flex-wrap gap-2 print:hidden" aria-label="Legal pages">
            {PAGES.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm transition ${
                    isActive ? "bg-[#F2C14E] font-semibold text-[#132A20]" : "bg-white/10 text-white/85 hover:bg-white/20"
                  }`
                }
              >
                <Icon className="h-4 w-4" /> {label}
              </NavLink>
            ))}
          </nav>
          <h1 className="mt-5 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-2 text-sm text-white/70 print:text-black/60">Last updated: {LEGAL.lastUpdated}</p>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[240px_1fr]">
        {/* Contents – sticky on desktop, collapsible on mobile */}
        <aside className="print:hidden">
          <details className="group rounded-2xl border border-black/[0.08] bg-white lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium text-[#132A20]">
              On this page <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
            </summary>
            <ol className="space-y-0.5 px-2 pb-3">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="block rounded-lg px-2 py-2 text-sm text-[#132A20]/75 hover:bg-black/[0.03]">
                    {i + 1}. {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </details>

          <div className="sticky top-24 hidden lg:block">
            <p className="px-2 text-xs font-semibold uppercase tracking-wide text-[#132A20]/45">On this page</p>
            <ol className="mt-2 space-y-0.5">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className={`block rounded-lg border-l-2 px-2 py-1.5 text-sm transition ${
                      active === s.id
                        ? "border-[#F2C14E] bg-[#F2C14E]/10 font-medium text-[#132A20]"
                        : "border-transparent text-[#132A20]/60 hover:text-[#132A20]"
                    }`}
                  >
                    {i + 1}. {s.title}
                  </a>
                </li>
              ))}
            </ol>
            <button
              onClick={() => window.print()}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3 text-sm text-[#132A20]/75 hover:bg-black/[0.03]"
            >
              <Printer className="h-4 w-4" /> Print / save PDF
            </button>
          </div>
        </aside>

        {/* Body */}
        <article className="min-w-0 rounded-2xl border border-black/[0.06] bg-white p-5 sm:p-8 print:border-0 print:p-0">
          <div className="text-[15px] leading-7 text-[#132A20]/80">{intro}</div>

          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="scroll-mt-24 border-t border-black/[0.06] pt-6 mt-6 first-of-type:mt-8">
              <h2 className="text-lg font-semibold text-[#132A20] sm:text-xl">
                {i + 1}. {s.title}
              </h2>
              <div className="legal-body mt-3 space-y-3 text-[15px] leading-7 text-[#132A20]/80 [&_a]:font-medium [&_a]:text-[#173B2E] [&_a]:underline [&_a]:underline-offset-4 [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_strong]:text-[#132A20] [&_ul]:space-y-1.5">
                {s.body}
              </div>
            </section>
          ))}

          <div className="mt-10 rounded-xl bg-[#FAF8F3] p-4 text-sm text-[#132A20]/70">
            Questions about this page? Write to{" "}
            <a className="font-medium text-[#173B2E] underline underline-offset-4" href={`mailto:${LEGAL.supportEmail}`}>
              {LEGAL.supportEmail}
            </a>{" "}
            or go back <Link to="/" className="font-medium text-[#173B2E] underline underline-offset-4">home</Link>.
          </div>
        </article>
      </div>
    </div>
  );
};

export default LegalPage;