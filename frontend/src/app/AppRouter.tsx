import { Suspense, lazy } from 'react';
import { Spin } from 'antd';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import RequireRole from '../shared/auth/RequireRole';
import { useAuth } from '../shared/auth/useAuth';
import { homePath } from './workspaces';

const LandingPage = lazy(() => import('../pages/LandingPage'));
const LoginPage = lazy(() => import('../pages/LoginPage'));
const AppShell = lazy(() => import('../shared/layout/AppShell'));

const RequesterHomePage = lazy(
  () => import('../features/requester/RequesterHomePage'),
);
const MyTicketsPage = lazy(() => import('../features/requester/MyTicketsPage'));
const RequesterTicketDetailPage = lazy(
  () => import('../features/requester/RequesterTicketDetailPage'),
);
const CreateTicketPage = lazy(
  () => import('../features/requester/CreateTicketPage'),
);

const TechnicianHomePage = lazy(
  () => import('../features/technician/TechnicianHomePage'),
);
const AssignedTicketsPage = lazy(
  () => import('../features/technician/AssignedTicketsPage'),
);
const TicketDetailPage = lazy(
  () => import('../features/technician/TicketDetailPage'),
);

const SupervisorHomePage = lazy(
  () => import('../features/supervisor/SupervisorHomePage'),
);
const TicketQueuePage = lazy(
  () => import('../features/supervisor/TicketQueuePage'),
);
const AssignmentManagementPage = lazy(
  () => import('../features/supervisor/AssignmentManagementPage'),
);
const SupervisorDashboardPage = lazy(
  () => import('../features/supervisor/SupervisorDashboardPage'),
);

const AdminHomePage = lazy(() => import('../features/admin/AdminHomePage'));

const AssetAssignmentsPage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.AssetAssignmentsPage,
  })),
);
const AssetCategoriesPage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.AssetCategoriesPage,
  })),
);
const AssetDashboardPage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.AssetDashboardPage,
  })),
);
const AssetHistoryPage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.AssetHistoryPage,
  })),
);
const AssetInventoryPage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.AssetInventoryPage,
  })),
);
const AssetMaintenancePage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.AssetMaintenancePage,
  })),
);
const MyAssignedAssetsPage = lazy(() =>
  import('../features/assets/AssetPages').then((m) => ({
    default: m.MyAssignedAssetsPage,
  })),
);

function EntryRoute() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? homePath(user.roles) : '/login'} replace />;
}

export default function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Spin fullscreen />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/requester"
            element={
              <RequireRole roles={['REQUESTER']}>
                <AppShell workspace="requester" />
              </RequireRole>
            }
          >
            <Route index element={<RequesterHomePage />} />
            <Route path="tickets" element={<MyTicketsPage />} />
            <Route path="tickets/new" element={<CreateTicketPage />} />
            <Route path="tickets/:id" element={<RequesterTicketDetailPage />} />
            <Route path="ai" element={<Navigate to="/requester" replace />} />
            <Route path="assets" element={<MyAssignedAssetsPage />} />
          </Route>
          <Route
            path="/technician"
            element={
              <RequireRole roles={['TECHNICIAN']}>
                <AppShell workspace="technician" />
              </RequireRole>
            }
          >
            <Route index element={<TechnicianHomePage />} />
            <Route path="tickets" element={<AssignedTicketsPage />} />
            <Route path="tickets/:id" element={<TicketDetailPage />} />
            <Route
              path="assets/*"
              element={<Navigate to="/technician/tickets" replace />}
            />
            <Route
              path="asset-maintenance"
              element={<Navigate to="/technician/tickets" replace />}
            />
            <Route
              path="asset-history"
              element={<Navigate to="/technician/tickets" replace />}
            />
          </Route>
          <Route
            path="/supervisor"
            element={
              <RequireRole roles={['SUPERVISOR']}>
                <AppShell workspace="supervisor" />
              </RequireRole>
            }
          >
            <Route index element={<SupervisorHomePage />} />
            <Route path="queue" element={<TicketQueuePage />} />
            <Route path="assignments" element={<AssignmentManagementPage />} />
            <Route path="dashboard" element={<SupervisorDashboardPage />} />
            <Route path="assets/dashboard" element={<AssetDashboardPage />} />
            <Route path="assets" element={<AssetInventoryPage />} />
            <Route
              path="assets/assignments"
              element={<AssetAssignmentsPage />}
            />
            <Route
              path="asset-maintenance"
              element={<AssetMaintenancePage />}
            />
            <Route path="asset-history" element={<AssetHistoryPage />} />
          </Route>
          <Route
            path="/admin"
            element={
              <RequireRole roles={['ADMIN']}>
                <AppShell workspace="admin" />
              </RequireRole>
            }
          >
            <Route index element={<AdminHomePage />} />
            <Route path="users" element={<AdminHomePage />} />
            <Route path="categories" element={<AdminHomePage />} />
            <Route path="sla" element={<AdminHomePage />} />
            <Route path="devices" element={<AdminHomePage />} />
            <Route
              path="rustdesk"
              element={<Navigate to="/admin/devices" replace />}
            />
            <Route path="audit" element={<AdminHomePage />} />
            <Route path="assets/dashboard" element={<AssetDashboardPage />} />
            <Route path="assets" element={<AssetInventoryPage />} />
            <Route
              path="assets/assignments"
              element={<AssetAssignmentsPage />}
            />
            <Route
              path="asset-maintenance"
              element={<AssetMaintenancePage />}
            />
            <Route path="asset-history" element={<AssetHistoryPage />} />
            <Route path="asset-categories" element={<AssetCategoriesPage />} />
          </Route>
          <Route path="*" element={<EntryRoute />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
