// 📁 safesight/src/App.tsx
// One company (Safesight). Everyone signs in to the same company; what they see depends only on
// the permissions the owner / an admin gave them (Team access).
import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import { MeProvider } from "@/hooks/useMe";
import ProtectedRoute from "@/components/ProtectedRoute";
import Layout from "@/Layout";

const Index = lazy(() => import("./pages/Index"));
const Auth = lazy(() => import("./pages/Auth"));
const Invoices = lazy(() => import("./pages/Invoices"));
const DraftInvoices = lazy(() => import("./pages/DraftInvoices"));
const SavedInvoices = lazy(() => import("./pages/SavedInvoices"));
const BulkUpload = lazy(() => import("./pages/BulkUpload"));
const Customers = lazy(() => import("./pages/Customers"));
const CustomerDetail = lazy(() => import("./pages/CustomerDetail"));
const Doctors = lazy(() => import("./pages/Doctors"));
const Appointments = lazy(() => import("./pages/Appointments"));
const DoctorDashboard = lazy(() => import("./pages/DoctorDashboard"));
const Inventory = lazy(() => import("./pages/Inventory"));
const Cashbook = lazy(() => import("./pages/Cashbook"));
const Cashflow = lazy(() => import("./pages/Cashflow"));
const PurchaseInvoices = lazy(() => import("./pages/PurchaseInvoices"));
const Loans = lazy(() => import("./pages/LoansPage"));
const BusinessSettings = lazy(() => import("./pages/BusinessSettings"));
const InvoiceTemplateSettings = lazy(() => import("./pages/InvoiceTemplateSettings"));
const TeamSettings = lazy(() => import("./pages/TeamSettings"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const Employees = lazy(() => import("./pages/Employees"));
const Attendance = lazy(() => import("./pages/Attendance"));
const HrJobs = lazy(() => import("./pages/HrJobs"));
const HrJobEditor = lazy(() => import("./pages/HrJobEditor"));
const HrApplicants = lazy(() => import("./pages/HrApplicants"));
const Letters = lazy(() => import("./pages/Letters"));
const LetterEditor = lazy(() => import("./pages/LetterEditor"));
const MyAccount = lazy(() => import("./pages/MyAccount"));
// Public pages
const BookAppointment = lazy(() => import("./pages/BookAppointment"));
const AppointmentStatus = lazy(() => import("./pages/AppointmentStatus"));
const PublicStore = lazy(() => import("./pages/PublicStore"));
const EmployeeOnboarding = lazy(() => import("./pages/EmployeeOnboarding"));
const JobApply = lazy(() => import("./pages/JobApply"));
const TrackApplication = lazy(() => import("./pages/TrackApplication"));
const JobBoard = lazy(() => import("./pages/JobBoard"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const TermsOfUse = lazy(() => import("./pages/TermsOfUse"));
const RefundPolicy = lazy(() => import("./pages/RefundPolicy"));
const DeleteAccount = lazy(() => import("./pages/DeleteAccount"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

const PageLoader = () => (
  <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Loading...</div>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <MeProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                {/* ── Public, no layout ── */}
                <Route path="/auth" element={<Auth />} />
                <Route path="/store" element={<PublicStore />} />
                <Route path="/onboard" element={<EmployeeOnboarding />} />
                <Route path="/apply/:token" element={<JobApply />} />
                <Route path="/application" element={<TrackApplication />} />
                <Route path="/application/:token" element={<TrackApplication />} />
                {/* Old links that had a company id in them */}
                <Route path="/store/:any" element={<Navigate to="/store" replace />} />
                <Route path="/onboard/:any" element={<Navigate to="/onboard" replace />} />
                <Route path="/careers/:any" element={<Navigate to="/careers" replace />} />

                <Route element={<Layout />}>
                  {/* ── Public, with layout ── */}
                  <Route path="/book" element={<BookAppointment />} />
                  <Route path="/appointment/:token" element={<AppointmentStatus />} />
                  <Route path="/careers" element={<JobBoard />} />
                  <Route path="/jobs" element={<Navigate to="/careers" replace />} />
                  <Route path="/privacy" element={<PrivacyPolicy />} />
                  <Route path="/terms" element={<TermsOfUse />} />
                  <Route path="/refund-policy" element={<RefundPolicy />} />
                  <Route path="/delete-account" element={<DeleteAccount />} />

                  {/* ── Signed in & approved ── */}
                  <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                  <Route path="/account" element={<ProtectedRoute><MyAccount /></ProtectedRoute>} />
                  <Route path="/attendance" element={<ProtectedRoute><Attendance /></ProtectedRoute>} />

                  {/* Sales */}
                  <Route path="/invoices" element={<ProtectedRoute perm="invoices"><Invoices /></ProtectedRoute>} />
                  <Route path="/draft-invoices" element={<ProtectedRoute perm="invoices"><DraftInvoices /></ProtectedRoute>} />
                  <Route path="/saved-invoices" element={<ProtectedRoute perm="invoices"><SavedInvoices /></ProtectedRoute>} />
                  <Route path="/bulk-upload" element={<ProtectedRoute perm="invoices"><BulkUpload /></ProtectedRoute>} />
                  <Route path="/customers" element={<ProtectedRoute perm="customers"><Customers /></ProtectedRoute>} />
                  <Route path="/customers/:id" element={<ProtectedRoute perm="customers"><CustomerDetail /></ProtectedRoute>} />

                  <Route path="/appointments" element={<ProtectedRoute perm="appointments"><Appointments /></ProtectedRoute>} />
                  <Route path="/doctors" element={<ProtectedRoute perm="invoices"><Doctors /></ProtectedRoute>} />
                  <Route path="/doctors/:id" element={<ProtectedRoute perm="invoices"><DoctorDashboard /></ProtectedRoute>} />
                  {/* A doctor's own login: the database returns only their numbers */}
                  <Route path="/my-dashboard" element={<ProtectedRoute><DoctorDashboard own /></ProtectedRoute>} />

                  {/* Stock & money */}
                  <Route path="/inventory" element={<ProtectedRoute perm="inventory"><Inventory /></ProtectedRoute>} />
                  <Route path="/cashbook" element={<ProtectedRoute perm="cashbook"><Cashbook /></ProtectedRoute>} />
                  <Route path="/purchase-invoices" element={<ProtectedRoute perm="cashbook"><PurchaseInvoices /></ProtectedRoute>} />
                  <Route path="/cashflow" element={<ProtectedRoute perm={["cashflow_expenses", "cashflow_full"]}><Cashflow /></ProtectedRoute>} />
                  <Route path="/loans" element={<ProtectedRoute perm="loans"><Loans /></ProtectedRoute>} />

                  {/* People */}
                  <Route path="/employees" element={<ProtectedRoute perm="employees"><Employees /></ProtectedRoute>} />
                  <Route path="/hr" element={<ProtectedRoute perm="hr"><HrJobs /></ProtectedRoute>} />
                  <Route path="/hr/:id" element={<ProtectedRoute perm="hr"><HrJobEditor /></ProtectedRoute>} />
                  <Route path="/hr/:id/applicants" element={<ProtectedRoute perm="hr"><HrApplicants /></ProtectedRoute>} />
                  <Route path="/letters" element={<ProtectedRoute perm="letters"><Letters /></ProtectedRoute>} />
                  <Route path="/letters/:id" element={<ProtectedRoute perm="letters"><LetterEditor /></ProtectedRoute>} />

                  {/* Settings */}
                  <Route path="/business-settings" element={<ProtectedRoute adminOnly><BusinessSettings /></ProtectedRoute>} />
                  <Route path="/invoice-template" element={<ProtectedRoute perm="invoice_settings"><InvoiceTemplateSettings /></ProtectedRoute>} />
                  <Route path="/team-settings" element={<ProtectedRoute perm="team_settings"><TeamSettings /></ProtectedRoute>} />
                  <Route path="/activity-log" element={<ProtectedRoute perm="activity_log"><AuditLogs /></ProtectedRoute>} />

                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </TooltipProvider>
      </MeProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;