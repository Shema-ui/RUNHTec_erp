import React from 'react';
import { Route, Routes, BrowserRouter as Router, Navigate } from 'react-router-dom';
import ScrollToTop from './components/ScrollToTop';
import { AuthProvider } from '@/context/AuthContext';
import { RequireAuth, RequireRole, RequireModule, RedirectIfAuthed } from '@/components/RouteGuards';
import { Toaster } from '@/components/ui/toaster';

import LoginPage from '@/pages/LoginPage';
import InstallAppPage from '@/pages/InstallAppPage';
import JoinPage from '@/pages/JoinPage';
import StaffLoginPage from '@/pages/StaffLoginPage';
import TermsPage from '@/pages/TermsPage';
import { PortalRequestsPage, PortalNewRequestPage, PortalNewsPage, PortalEquipmentPage } from '@/pages/portal/ClientAppPages';
import AnnouncementsPage from '@/pages/crm/AnnouncementsPage';
import OffersPage from '@/pages/ops/OffersPage';
import ReferralsPage from '@/pages/ops/ReferralsPage';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import DashboardPage from '@/pages/DashboardPage';
import UsersPage from '@/pages/UsersPage';
import MyProfilePage from '@/pages/MyProfilePage';
import CatalogPage from '@/pages/catalog/CatalogPage';
import SearchPage from '@/pages/SearchPage';
import PortalEnterPage from '@/pages/portal/PortalEnterPage';
import PortalHomePage from '@/pages/portal/PortalHomePage';
import PortalProjectPage from '@/pages/portal/PortalProjectPage';
import PortalMessagesPage from '@/pages/portal/PortalMessagesPage';
import ClientMessagesPage from '@/pages/ClientMessagesPage';
import VendorEnterPage from '@/pages/vendor/VendorEnterPage';
import VendorPortalPage from '@/pages/vendor/VendorPortalPage';
import VendorsPage from '@/pages/vendors/VendorsPage';
import FleetLayout from '@/pages/fleet/FleetLayout';
import { FleetDashboard, FleetMotorcycles, FleetRiders, FleetPayments, FleetExpenses, FleetMaintenance, FleetReports } from '@/pages/fleet/FleetPages';
import { FleetContracts, FleetContractDetail } from '@/pages/fleet/FleetContracts';
import RiderPortalPage from '@/pages/fleet/RiderPortalPage';
import CafeLayout from '@/pages/cafe/CafeLayout';
import { CafeQuotations, CafeCustomers, CafeItems, CafeDetails } from '@/pages/cafe/CafePages';
import CafeQuotationForm from '@/pages/cafe/CafeQuotationForm';
import CafeQuotationView from '@/pages/cafe/CafeQuotationView';
import SolarKitPage from '@/pages/ops/SolarKitPage';
import VendorDetailPage from '@/pages/vendors/VendorDetailPage';
import StaffProfilePage from '@/pages/StaffProfilePage';
import ActivityLogPage from '@/pages/ActivityLogPage';
import CrmDashboardPage from '@/pages/crm/CrmDashboardPage';
import ClientsPage from '@/pages/crm/ClientsPage';
import ClientFormPage from '@/pages/crm/ClientFormPage';
import ClientProfilePage from '@/pages/crm/ClientProfilePage';
import PipelinePage from '@/pages/crm/PipelinePage';
import InvoicesPage from '@/pages/invoices/InvoicesPage';
import InvoiceFormPage from '@/pages/invoices/InvoiceFormPage';
import InvoiceViewPage from '@/pages/invoices/InvoiceViewPage';
import SettingsPage from '@/pages/SettingsPage';
import OrvioProfilePage from '@/pages/OrvioProfilePage';
import RfqsPage from '@/pages/ops/RfqsPage';
import QuotationsPage from '@/pages/ops/QuotationsPage';
import QuotationFormPage from '@/pages/ops/QuotationFormPage';
import QuotationViewPage from '@/pages/ops/QuotationViewPage';
import ProjectsPage from '@/pages/ops/ProjectsPage';
import MaintenancePage from '@/pages/ops/MaintenancePage';
import ReportsPage from '@/pages/ops/ReportsPage';
import ExpensesPage from '@/pages/ops/ExpensesPage';
import ProjectFormPage from '@/pages/ops/ProjectFormPage';
import ProjectDetailPage from '@/pages/ops/ProjectDetailPage';
import HrOverviewPage from '@/pages/hr/HrOverviewPage';
import ApplicationsPage from '@/pages/hr/ApplicationsPage';
import ContractorsPage from '@/pages/hr/ContractorsPage';
import ContractorFormPage from '@/pages/hr/ContractorFormPage';
import ContractorProfilePage from '@/pages/hr/ContractorProfilePage';
import EngagementsPage from '@/pages/hr/EngagementsPage';
import EngagementLetterPage from '@/pages/hr/EngagementLetterPage';
import OnboardingReviewPage from '@/pages/hr/OnboardingReviewPage';
import OnboardingPage from '@/pages/OnboardingPage';
import DocumentsPage from '@/pages/ops/DocumentsPage';
import NotificationsPage from '@/pages/ops/NotificationsPage';
import PaymentsPage from '@/pages/ops/PaymentsPage';

// Wraps a page with both the login check and the module-level RBAC check in
// one place, since every protected route needs both in the same order.
function Protected({ moduleKey, children }) {
  return (
    <RequireAuth>
      <RequireModule moduleKey={moduleKey}>{children}</RequireModule>
    </RequireAuth>
  );
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <ScrollToTop />
        <Routes>
          <Route path="/login" element={<RedirectIfAuthed><LoginPage /></RedirectIfAuthed>} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/app" element={<InstallAppPage />} />
          <Route path="/join" element={<RedirectIfAuthed><JoinPage /></RedirectIfAuthed>} />
          <Route path="/staff/:key" element={<RedirectIfAuthed staffPage><StaffLoginPage /></RedirectIfAuthed>} />
          {/* Rider's private page: reached from a personal link, no sign-in needed. */}
          <Route path="/rider/:token" element={<RiderPortalPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/* Dashboard — every role lands here after login */}
          <Route path="/dashboard" element={<RequireAuth><DashboardPage /></RequireAuth>} />
          <Route path="/p/:token" element={<PortalEnterPage />} />
          <Route path="/v/:token" element={<VendorEnterPage />} />
          <Route path="/vendor" element={<RequireAuth><VendorPortalPage /></RequireAuth>} />
          <Route path="/vendors" element={<RequireAuth><RequireModule moduleKey="vendors"><VendorsPage /></RequireModule></RequireAuth>} />
          <Route path="/vendors/:id" element={<RequireAuth><RequireModule moduleKey="vendors"><VendorDetailPage /></RequireModule></RequireAuth>} />
          {/* Fleet module: its own dashboard and pages, all under /fleet. Access is per person (Users page). */}
          <Route path="/fleet" element={<RequireAuth><RequireModule moduleKey="fleet"><FleetLayout /></RequireModule></RequireAuth>}>
            <Route index element={<FleetDashboard />} />
            <Route path="motorcycles" element={<FleetMotorcycles />} />
            <Route path="riders" element={<FleetRiders />} />
            <Route path="payments" element={<FleetPayments />} />
            <Route path="expenses" element={<FleetExpenses />} />
            <Route path="maintenance" element={<FleetMaintenance />} />
            <Route path="reports" element={<FleetReports />} />
            <Route path="contracts" element={<FleetContracts />} />
            <Route path="contracts/:id" element={<FleetContractDetail />} />
          </Route>
          {/* Avelou Cafe: a separate business with its own customers, menu items and quotations. */}
          <Route path="/cafe" element={<Protected moduleKey="cafe"><CafeLayout /></Protected>}>
            <Route index element={<CafeQuotations />} />
            <Route path="quotations/new" element={<CafeQuotationForm />} />
            <Route path="quotations/:id" element={<CafeQuotationView />} />
            <Route path="quotations/:id/edit" element={<CafeQuotationForm />} />
            <Route path="customers" element={<CafeCustomers />} />
            <Route path="items" element={<CafeItems />} />
            <Route path="details" element={<CafeDetails />} />
          </Route>
          <Route path="/portal" element={<RequireAuth><PortalHomePage /></RequireAuth>} />
          <Route path="/portal/projects/:id" element={<RequireAuth><PortalProjectPage /></RequireAuth>} />
          <Route path="/portal/messages" element={<RequireAuth><PortalMessagesPage /></RequireAuth>} />
          <Route path="/portal/requests" element={<RequireAuth><PortalRequestsPage /></RequireAuth>} />
          <Route path="/portal/requests/new" element={<RequireAuth><PortalNewRequestPage /></RequireAuth>} />
          <Route path="/portal/news" element={<RequireAuth><PortalNewsPage /></RequireAuth>} />
          <Route path="/portal/equipment" element={<RequireAuth><PortalEquipmentPage /></RequireAuth>} />
          <Route path="/announcements" element={<RequireAuth><RequireModule moduleKey="announcements"><AnnouncementsPage /></RequireModule></RequireAuth>} />
          <Route path="/offers" element={<RequireAuth><RequireModule moduleKey="offers"><OffersPage /></RequireModule></RequireAuth>} />
          <Route path="/referrals" element={<RequireAuth><RequireModule moduleKey="referrals"><ReferralsPage /></RequireModule></RequireAuth>} />
          <Route path="/client-messages" element={<RequireAuth><RequireModule moduleKey="client_messages"><ClientMessagesPage /></RequireModule></RequireAuth>} />
          <Route path="/search" element={<RequireAuth><SearchPage /></RequireAuth>} />
          <Route path="/items" element={<RequireAuth><RequireModule moduleKey="catalog"><CatalogPage /></RequireModule></RequireAuth>} />
          <Route path="/my-profile" element={<RequireAuth><MyProfilePage /></RequireAuth>} />
          <Route path="/users/:id/profile" element={<RequireAuth><RequireRole roles={['super_admin', 'admin', 'hr']}><StaffProfilePage /></RequireRole></RequireAuth>} />

          {/* Super Administrator only */}
          <Route
            path="/users"
            element={
              <RequireAuth>
                <RequireRole roles={['super_admin']}><UsersPage /></RequireRole>
              </RequireAuth>
            }
          />
          <Route
            path="/activity"
            element={
              <RequireAuth>
                <RequireRole roles={['super_admin']}><ActivityLogPage /></RequireRole>
              </RequireAuth>
            }
          />

          {/* Sales: Leads, Clients, RFQs, Quotations */}
          <Route path="/crm" element={<Protected moduleKey="crm"><CrmDashboardPage /></Protected>} />
          <Route path="/crm/clients" element={<Protected moduleKey="clients"><ClientsPage /></Protected>} />
          <Route path="/crm/clients/new" element={<Protected moduleKey="clients"><ClientFormPage /></Protected>} />
          <Route path="/crm/clients/:id" element={<Protected moduleKey="clients"><ClientProfilePage /></Protected>} />
          <Route path="/crm/clients/:id/edit" element={<Protected moduleKey="clients"><ClientFormPage /></Protected>} />
          <Route path="/crm/pipeline" element={<Protected moduleKey="crm"><PipelinePage /></Protected>} />
          <Route path="/rfqs" element={<Protected moduleKey="rfq"><RfqsPage /></Protected>} />
          <Route path="/quotations" element={<Protected moduleKey="quotations"><QuotationsPage /></Protected>} />
          <Route path="/solar-kit" element={<Protected moduleKey="solar_kit"><SolarKitPage /></Protected>} />
          <Route path="/quotations/new" element={<Protected moduleKey="quotations"><QuotationFormPage /></Protected>} />
          <Route path="/quotations/:id/edit" element={<Protected moduleKey="quotations"><QuotationFormPage /></Protected>} />
          <Route path="/quotations/:id/view" element={<Protected moduleKey="quotations"><QuotationViewPage /></Protected>} />

          {/* Project Manager: Projects, Tasks, Maintenance, Project documents
              (Technicians also reach these — record-level scoping happens in
              the PocketBase collection rules, not here.) */}
          <Route path="/projects" element={<Protected moduleKey="projects"><ProjectsPage /></Protected>} />
          <Route path="/projects/new" element={<Protected moduleKey="projects"><ProjectFormPage /></Protected>} />
          <Route path="/projects/:id" element={<Protected moduleKey="projects"><ProjectDetailPage /></Protected>} />
          <Route path="/projects/:id/edit" element={<Protected moduleKey="projects"><ProjectFormPage /></Protected>} />
          <Route path="/maintenance" element={<Protected moduleKey="maintenance"><MaintenancePage /></Protected>} />
          {/* HR: contractors engaged per project */}
          <Route path="/hr" element={<Protected moduleKey="hr"><HrOverviewPage /></Protected>} />
          <Route path="/hr/applications" element={<Protected moduleKey="hr"><ApplicationsPage /></Protected>} />
          <Route path="/hr/contractors" element={<Protected moduleKey="hr"><ContractorsPage /></Protected>} />
          <Route path="/hr/contractors/new" element={<Protected moduleKey="hr"><ContractorFormPage /></Protected>} />
          <Route path="/hr/contractors/:id" element={<Protected moduleKey="hr"><ContractorProfilePage /></Protected>} />
          <Route path="/hr/contractors/:id/edit" element={<Protected moduleKey="hr"><ContractorFormPage /></Protected>} />
          <Route path="/hr/engagements" element={<Protected moduleKey="hr"><EngagementsPage /></Protected>} />
          <Route path="/hr/onboarding" element={<RequireAuth><RequireRole roles={['super_admin', 'admin', 'hr', 'project_manager']}><OnboardingReviewPage /></RequireRole></RequireAuth>} />
          <Route path="/onboarding" element={<RequireAuth><OnboardingPage /></RequireAuth>} />
          <Route path="/hr/engagements/:id/letter" element={<Protected moduleKey="hr"><EngagementLetterPage /></Protected>} />
          <Route path="/employees" element={<Navigate to="/hr" replace />} />
          <Route path="/documents" element={<Protected moduleKey="documents"><DocumentsPage /></Protected>} />

          {/* Accountant: Invoices, Payments, Financial reports */}
          <Route path="/invoices" element={<Protected moduleKey="invoices"><InvoicesPage /></Protected>} />
          <Route path="/invoices/new" element={<Protected moduleKey="invoices"><InvoiceFormPage /></Protected>} />
          <Route path="/invoices/:id/edit" element={<Protected moduleKey="invoices"><InvoiceFormPage /></Protected>} />
          <Route path="/invoices/:id/view" element={<Protected moduleKey="invoices"><InvoiceViewPage /></Protected>} />
          <Route path="/payments" element={<Protected moduleKey="payments"><PaymentsPage /></Protected>} />
          <Route path="/reports" element={<Protected moduleKey="reports"><ReportsPage /></Protected>} />
          <Route path="/expenses" element={<Protected moduleKey="expenses"><ExpensesPage /></Protected>} />

          {/* Available to every role */}
          <Route path="/notifications" element={<Protected moduleKey="notifications"><NotificationsPage /></Protected>} />

          {/* Super Administrator only */}
          <Route
            path="/settings/orvio"
            element={
              <RequireAuth>
                <RequireRole roles={['super_admin']}><OrvioProfilePage /></RequireRole>
              </RequireAuth>
            }
          />
          <Route
            path="/settings"
            element={
              <RequireAuth>
                <RequireRole roles={['super_admin', 'admin']}><SettingsPage /></RequireRole>
              </RequireAuth>
            }
          />

          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        <Toaster />
      </Router>
    </AuthProvider>
  );
}

export default App;
