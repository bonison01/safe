// src/pages/PrivacyPolicy.tsx
import LegalPage, { LegalSection } from "@/components/legal/LegalPage";
import { LEGAL } from "@/lib/legalInfo";

const mail = (e: string) => <a href={`mailto:${e}`}>{e}</a>;

const sections: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <p>
        {LEGAL.brand} is operated by <strong>{LEGAL.legalName}</strong>, {LEGAL.address} ("we", "us"). This policy
        explains what personal data we collect when you use the {LEGAL.brand} app and website, why we collect it, and
        the choices you have. It is written to meet the Digital Personal Data Protection Act, 2023 and the Information
        Technology Act, 2000 and its rules.
      </p>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <>
        <p><strong>Account details</strong> — your name, email address, phone number and password (stored in hashed form, never in plain text).</p>
        <p><strong>Business data you enter</strong> — company name, GSTIN, addresses, invoices, customers, products, stock levels, store locations, cashbook and cashflow entries, loans and party balances.</p>
        <p><strong>Team and attendance data</strong> — when staff are added, their name, email, role and which locations they can access. When someone punches in or out we record the time, <strong>a photo taken at that moment</strong> and, if allowed by the device, <strong>their GPS location</strong>. Location and camera are used only during punch-in and only after the device asks for permission.</p>
        <p><strong>Activity records</strong> — an activity log of changes made in the account (for example, who edited a product, changed stock or deleted an invoice, and when), so the business owner can review them.</p>
        <p><strong>Technical data</strong> — device and browser type, IP address, and error logs needed to keep the service secure and working.</p>
      </>
    ),
  },
  {
    id: "your-customers",
    title: "Data about your customers and staff",
    body: (
      <p>
        When you add details of your own customers, suppliers, borrowers or staff, <strong>you decide what is entered
        and why</strong>. For that data you are the Data Fiduciary and we process it on your behalf, only to provide
        the service. You are responsible for having a lawful basis (such as consent) to enter it and for telling those
        people how you use it — for example, informing staff that punch-in captures a photo and location.
      </p>
    ),
  },
  {
    id: "how-we-use",
    title: "How we use it",
    body: (
      <ul>
        <li>To create your account, sign you in and keep it secure.</li>
        <li>To run the features you use — invoices, inventory, cashflow, loans, attendance and team access.</li>
        <li>To show the business owner an activity history of changes in their account.</li>
        <li>To answer support requests and send important service messages (for example, security or policy changes).</li>
        <li>To find and fix errors, prevent misuse, and meet legal obligations such as tax or law-enforcement requests.</li>
      </ul>
    ),
  },
  {
    id: "no-selling",
    title: "We don't sell your data",
    body: (
      <p>
        We do not sell or rent personal data, and we do not use your business records for advertising. We share data
        only with the service providers listed below, with people inside your own company account according to the
        roles you give them, or when the law requires it.
      </p>
    ),
  },
  {
    id: "service-providers",
    title: "Service providers and storage",
    body: (
      <>
        <p>
          We use trusted providers to run the app, mainly <strong>Supabase</strong> for the database, sign-in and file
          storage (such as product images and punch-in photos), plus hosting and email delivery providers. They may
          process data only on our instructions.
        </p>
        <p>
          Some of these providers may store data on servers outside India. Where that happens we rely on their
          contractual and security commitments, and we will follow any restrictions the Government of India notifies
          under the DPDP Act.
        </p>
      </>
    ),
  },
  {
    id: "retention",
    title: "How long we keep data",
    body: (
      <p>
        We keep account and business data while your account is active. If you delete your account, we delete or
        anonymise its data within a reasonable period, except records we must keep longer by law (for example tax or
        accounting records) or to resolve disputes. Backups are overwritten on a rolling basis.
      </p>
    ),
  },
  {
    id: "security",
    title: "How we protect it",
    body: (
      <p>
        Data is sent over encrypted connections (HTTPS). Access inside each company is controlled by roles and
        location permissions, and database rules stop one business from reading another's data. No system is perfectly
        secure, so please use a strong password and remove staff access when someone leaves. If a breach affects your
        personal data, we will inform you and the authorities as the law requires.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and local storage",
    body: (
      <p>
        We use your browser's local storage and essential cookies to keep you signed in and remember settings such as
        your selected company. We do not use advertising cookies. Blocking them may stop sign-in from working.
      </p>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: (
      <>
        <p>Under Indian law you can:</p>
        <ul>
          <li>ask for a summary of the personal data we hold about you;</li>
          <li>ask us to correct, complete or update it;</li>
          <li>ask us to erase it, or withdraw consent (this may mean we can no longer provide the service);</li>
          <li>nominate another person to exercise these rights if you die or become unable to;</li>
          <li>raise a grievance with us, and then with the Data Protection Board of India.</li>
        </ul>
        <p>
          To use any of these, email {mail(LEGAL.privacyEmail)}. If you are a customer or staff member of a business
          that uses {LEGAL.brand}, please contact that business first — we will help them respond.
        </p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        {LEGAL.brand} is meant for businesses and is not intended for anyone under 18. We do not knowingly collect
        data from children. If you think a child has given us data, contact us and we will delete it.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We may update this policy. The date at the top shows the latest version. If a change is significant, we will
        notify you in the app or by email before it takes effect.
      </p>
    ),
  },
  {
    id: "grievance",
    title: "Contact and Grievance Officer",
    body: (
      <>
        <p>
          <strong>Grievance Officer:</strong> {LEGAL.grievanceOfficer}
          <br />
          <strong>Email:</strong> {mail(LEGAL.grievanceEmail)}
          <br />
          <strong>Phone:</strong> {LEGAL.phone}
          <br />
          <strong>Address:</strong> {LEGAL.legalName}, {LEGAL.address}
        </p>
        <p>We aim to acknowledge complaints within 48 hours and resolve them within 30 days.</p>
      </>
    ),
  },
];

const PrivacyPolicy = () => (
  <LegalPage
    title="Privacy Policy"
    intro={
      <p>
        Your business data is yours. This page explains, in plain language, what {LEGAL.brand} collects, how it is
        used, and how you can control it.
      </p>
    }
    sections={sections}
  />
);

export default PrivacyPolicy;