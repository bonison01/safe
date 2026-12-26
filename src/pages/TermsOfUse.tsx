// src/pages/TermsOfUse.tsx
import { Link } from "react-router-dom";
import LegalPage, { LegalSection } from "@/components/legal/LegalPage";
import { LEGAL } from "@/lib/legalInfo";

const mail = (e: string) => <a href={`mailto:${e}`}>{e}</a>;

const sections: LegalSection[] = [
  {
    id: "acceptance",
    title: "Accepting these terms",
    body: (
      <p>
        These Terms of Use are an agreement between you and <strong>{LEGAL.legalName}</strong> ("{LEGAL.brand}", "we").
        By creating an account or using the app you agree to them and to our <Link to="/privacy">Privacy Policy</Link>.
        If you use {LEGAL.brand} for a business, you confirm you are allowed to accept these terms for that business.
      </p>
    ),
  },
  {
    id: "eligibility",
    title: "Who can use it",
    body: <p>You must be at least 18 and able to enter a binding contract under Indian law.</p>,
  },
  {
    id: "account",
    title: "Your account and team",
    body: (
      <ul>
        <li>Keep your sign-in details private. You are responsible for activity in your account.</li>
        <li>
          The business owner decides who joins the team, what role they have and which locations they can access, and
          is responsible for what team members do in the account.
        </li>
        <li>Remove access promptly when a team member leaves, and tell us straight away if you suspect misuse.</li>
      </ul>
    ),
  },
  {
    id: "your-data",
    title: "Your data",
    body: (
      <p>
        You own the data you put into {LEGAL.brand} — invoices, customers, stock, cash records and so on. You give us
        permission to store and process it only to provide and improve the service. You can export your data (for
        example, invoice and activity exports) at any time while your account is active.
      </p>
    ),
  },
  {
    id: "your-responsibility",
    title: "Accuracy, tax and compliance",
    body: (
      <>
        <p>
          {LEGAL.brand} is a tool to help you keep records. It does not give tax, legal or accounting advice. You are
          responsible for:
        </p>
        <ul>
          <li>the accuracy of invoices, GST rates, HSN codes, prices and customer details you enter;</li>
          <li>filing your GST and other returns correctly and on time;</li>
          <li>checking stock counts, cash balances and loan balances shown in the app against reality;</li>
          <li>having consent to record staff photos and locations at punch-in, and customer data you store.</li>
        </ul>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Things you must not do",
    body: (
      <ul>
        <li>Create fake or misleading invoices, or use the app for fraud, tax evasion or any illegal purpose.</li>
        <li>Upload content you don't have the right to use, or anything harmful, such as malware.</li>
        <li>Try to access another business's data, bypass permissions, or overload or attack the service.</li>
        <li>Copy, resell or reverse-engineer the app except as the law allows.</li>
      </ul>
    ),
  },
  {
    id: "fees",
    title: "Plans and fees",
    body: (
      <p>
        Some features may be free and others part of a paid plan. Prices, taxes and billing periods are shown before
        you pay. Paid plans renew automatically until cancelled. Refunds follow our{" "}
        <Link to="/refund-policy">Refund &amp; Cancellation Policy</Link>. We will give notice before changing prices for
        an existing plan.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes",
    body: (
      <p>
        We work to keep {LEGAL.brand} running smoothly but cannot promise it will always be available or error-free.
        We may add, change or remove features, and we may pause the service for maintenance. Please keep your own
        copies of important records.
      </p>
    ),
  },
  {
    id: "termination",
    title: "Ending your account",
    body: (
      <p>
        You can stop using {LEGAL.brand} and ask us to delete your account at any time. We may suspend or close an
        account that breaks these terms or the law, or puts others at risk; where reasonable, we will warn you first
        and give you a chance to export your data.
      </p>
    ),
  },
  {
    id: "ip",
    title: "Our intellectual property",
    body: (
      <p>
        The app, its design, logo and software belong to {LEGAL.legalName}. These terms give you a limited,
        non-transferable right to use them for your business while your account is active.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Disclaimer and limit of liability",
    body: (
      <>
        <p>The service is provided "as is". To the extent the law allows, we are not liable for indirect losses such as lost profit, lost data, penalties or business interruption.</p>
        <p>Our total liability for any claim is limited to the amount you paid us in the 12 months before the claim (or ₹1,000 if you use a free plan). Nothing here limits liability that cannot be limited by law.</p>
      </>
    ),
  },
  {
    id: "indemnity",
    title: "Indemnity",
    body: (
      <p>
        You agree to compensate us for claims, losses or penalties caused by your misuse of the service, your breach of
        these terms, or data you entered without the right to do so.
      </p>
    ),
  },
  {
    id: "law",
    title: "Governing law and disputes",
    body: (
      <p>
        These terms are governed by the laws of India. We will first try to resolve any dispute informally — please
        write to {mail(LEGAL.supportEmail)}. If it cannot be resolved, the courts at {LEGAL.jurisdictionCity} will have
        exclusive jurisdiction.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms. Significant changes will be announced in the app or by email before they take
        effect. Continuing to use {LEGAL.brand} after that means you accept the updated terms.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        {LEGAL.legalName}, {LEGAL.address}
        <br />
        Email: {mail(LEGAL.supportEmail)} · Phone: {LEGAL.phone}
      </p>
    ),
  },
];

const TermsOfUse = () => (
  <LegalPage
    title="Terms of Use"
    intro={<p>The rules for using {LEGAL.brand}, written to be read — not just scrolled past.</p>}
    sections={sections}
  />
);

export default TermsOfUse;