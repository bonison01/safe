// src/pages/RefundPolicy.tsx
// ⚠️ Adjust the numbers (7 days, 5–7 working days) to match how you actually bill.
import { Link } from "react-router-dom";
import LegalPage, { LegalSection } from "@/components/legal/LegalPage";
import { LEGAL } from "@/lib/legalInfo";

const mail = (e: string) => <a href={`mailto:${e}`}>{e}</a>;

const sections: LegalSection[] = [
  {
    id: "cancel",
    title: "Cancelling a plan",
    body: (
      <p>
        You can cancel a paid plan at any time by writing to {mail(LEGAL.supportEmail)} from your account email. The
        plan stays active until the end of the period you have already paid for and will not renew after that. Your
        data stays available to export during that time.
      </p>
    ),
  },
  {
    id: "refunds",
    title: "When you can get a refund",
    body: (
      <ul>
        <li><strong>New subscription:</strong> ask within 7 days of your first payment for a full refund.</li>
        <li><strong>Charged by mistake:</strong> duplicate payments or charges after you cancelled are refunded in full.</li>
        <li><strong>Service failure:</strong> if a major problem on our side stops you using the app for a long stretch, we may give a partial refund or credit.</li>
      </ul>
    ),
  },
  {
    id: "no-refunds",
    title: "When refunds don't apply",
    body: (
      <ul>
        <li>Renewals, once the 7-day window for a new subscription has passed.</li>
        <li>Unused days in the middle of a billing period after cancelling.</li>
        <li>Accounts suspended for breaking the <Link to="/terms">Terms of Use</Link>.</li>
      </ul>
    ),
  },
  {
    id: "how",
    title: "How refunds are paid",
    body: (
      <p>
        Approved refunds go back to the original payment method within 5–7 working days. Your bank or payment provider
        may take a few extra days to show it. Any GST charged is refunded with the amount.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Need help?",
    body: (
      <p>
        Email {mail(LEGAL.supportEmail)} with your account email and payment reference. We reply within 2 working days.
      </p>
    ),
  },
];

const RefundPolicy = () => (
  <LegalPage
    title="Refund & Cancellation Policy"
    intro={<p>How cancelling and refunds work for paid {LEGAL.brand} plans.</p>}
    sections={sections}
  />
);

export default RefundPolicy;