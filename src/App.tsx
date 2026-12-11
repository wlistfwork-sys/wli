import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  CreditCard,
  FileCheck2,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ScrollText,
  Users,
  X,
} from 'lucide-react';
import { AuditLogsView } from './components/AuditLogsView.tsx';
import { ClientDetailView } from './components/ClientDetailView.tsx';
import { ClientFormModal } from './components/ClientFormModal.tsx';
import { CollectionListView } from './components/CollectionListView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DocumentsReviewView } from './components/DocumentsReviewView.tsx';
import { EmployeesView } from './components/EmployeesView.tsx';
import { LoginView } from './components/LoginView.tsx';
import { PaymentsLedgerView } from './components/PaymentsLedgerView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { ToastStack, type ToastItem } from './components/UiPrimitives.tsx';
import { portalApi, setInMemoryToken } from './lib/api.ts';
import type { ClientDetail, EmployeeRecord, SystemStatus } from './types/portal.ts';

type NavTab =
  | 'dashboard'
  | 'employees'
  | 'collection'
  | 'payments'
  | 'documents'
  | 'reports'
  | 'audit';

export default function App() {
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [user, setUser] = useState<EmployeeRecord | null>(null);
  const [bootLoading, setBootLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [collectionEmployeeFilter, setCollectionEmployeeFilter] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientDetail | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = useCallback(
    (tone: 'success' | 'error' | 'info', message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, tone, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const loadBootstrap = useCallback(async () => {
    setBootLoading(true);
    try {
      const health = await portalApi.getHealth();
      setSystemStatus(health);
      try {
        const me = await portalApi.me();
        setUser(me.user);
      } catch {
        setUser(null);
      }
    } catch {
      setSystemStatus({
        storageBackend: 'sqlite',
        hasAdmin: false,
        maxUploadMb: 10,
        runningOnVercel: false,
      });
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleAuthenticated = async (authenticatedUser: EmployeeRecord) => {
    setUser(authenticatedUser);
    setActiveTab('dashboard');
    setSelectedClientId(null);
    const health = await portalApi.getHealth().catch(() => null);
    if (health) setSystemStatus(health);
  };

  const handleLogout = async () => {
    await portalApi.logout().catch(() => {});
    setInMemoryToken(null);
    setUser(null);
    setSelectedClientId(null);
    setActiveTab('dashboard');
  };

  const navigateTo = (tab: NavTab) => {
    setActiveTab(tab);
    setSelectedClientId(null);
    setMobileMenuOpen(false);
    if (tab !== 'collection') {
      setCollectionEmployeeFilter('');
    }
  };

  if (bootLoading || !systemStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-700">
            Loading WORK LINK INTERNATIONAL Portal...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginView
          systemStatus={systemStatus}
          onAuthenticated={handleAuthenticated}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'employees', label: 'Employees', icon: Users, adminOnly: true },
    { id: 'collection', label: 'Collection List', icon: FolderKanban },
    { id: 'payments', label: 'Payment Records', icon: CreditCard },
    { id: 'documents', label: 'Documents & Review', icon: FileCheck2 },
    { id: 'reports', label: 'Reports', icon: BarChart3, adminOnly: true },
    { id: 'audit', label: 'Audit Log', icon: ScrollText, adminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || user.role === 'admin');

  const currentTitle = selectedClientId
    ? 'Client File Details'
    : visibleNav.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 no-print">
        <div className="px-5 py-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-tight text-white truncate">
              WORK LINK INT&apos;L
            </p>
            <p className="text-[11px] text-slate-400 truncate">Employee Collection Portal</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !selectedClientId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-mono text-blue-400 font-semibold">{user.employeeId}</p>
            <p className="text-white font-medium truncate mt-0.5">{user.employeeName}</p>
            <p className="text-slate-400 capitalize mt-0.5">{user.role} Account</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-full bg-slate-900 text-slate-200 flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-white">WORK LINK INT&apos;L</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id && !selectedClientId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800 space-y-2 text-xs">
              <div className="text-slate-300">
                <span className="font-mono text-blue-400">{user.employeeId}</span> ·{' '}
                {user.employeeName}
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="truncate">WORK LINK INTERNATIONAL PVT. LTD.</span>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 truncate">{currentTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline-block text-xs text-slate-600 whitespace-nowrap">
              <span className="font-mono font-semibold text-slate-900">{user.employeeId}</span> ·{' '}
              {user.employeeName}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingClient(null);
                setClientModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Client File
            </button>
          </div>
        </header>

        {/* Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {selectedClientId ? (
            <ClientDetailView
              clientId={selectedClientId}
              user={user}
              onBack={() => setSelectedClientId(null)}
              onEditClient={(c) => {
                setEditingClient(c);
                setClientModalOpen(true);
              }}
              onToast={addToast}
            />
          ) : activeTab === 'dashboard' ? (
            <DashboardView
              user={user}
              onOpenClient={(id) => setSelectedClientId(id)}
              onNavigate={(tab) => navigateTo(tab)}
              onNewClient={() => {
                setEditingClient(null);
                setClientModalOpen(true);
              }}
            />
          ) : activeTab === 'employees' && user.role === 'admin' ? (
            <EmployeesView
              currentAdminUid={user.authUid}
              onOpenEmployeeCollection={(empUid) => {
                setCollectionEmployeeFilter(empUid);
                setActiveTab('collection');
                setSelectedClientId(null);
              }}
              onToast={addToast}
            />
          ) : activeTab === 'collection' ? (
            <CollectionListView
              user={user}
              initialEmployeeUid={collectionEmployeeFilter}
              refreshTrigger={refreshTrigger}
              onOpenClient={(id) => setSelectedClientId(id)}
              onNewClient={() => {
                setEditingClient(null);
                setClientModalOpen(true);
              }}
              onToast={addToast}
            />
          ) : activeTab === 'payments' ? (
            <PaymentsLedgerView
              user={user}
              onOpenClient={(id) => setSelectedClientId(id)}
              onToast={addToast}
            />
          ) : activeTab === 'documents' ? (
            <DocumentsReviewView
              user={user}
              onOpenClient={(id) => setSelectedClientId(id)}
            />
          ) : activeTab === 'reports' && user.role === 'admin' ? (
            <ReportsView
              onOpenClient={(id) => setSelectedClientId(id)}
              onToast={addToast}
            />
          ) : activeTab === 'audit' && user.role === 'admin' ? (
            <AuditLogsView />
          ) : null}
        </main>
      </div>

      <ClientFormModal
        open={clientModalOpen}
        user={user}
        editingClient={editingClient}
        onClose={() => {
          setClientModalOpen(false);
          setEditingClient(null);
        }}
        onSaved={(saved) => {
          setClientModalOpen(false);
          setEditingClient(null);
          setRefreshTrigger((n) => n + 1);
          setSelectedClientId(saved.id);
        }}
        onToast={addToast}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
