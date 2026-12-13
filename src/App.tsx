import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { LayoutShell } from './components/LayoutShell';
import { DashboardView } from './components/DashboardView';
import { MasterDataViews } from './components/MasterDataViews';
import { OfficialsUsersViews } from './components/OfficialsUsersViews';
import { TransactionsViews } from './components/TransactionsViews';
import { ReportsViews } from './components/ReportsViews';
import { MonitoringViews } from './components/MonitoringViews';
import { SettingsViews } from './components/SettingsViews';
import { SipandaProvider, useSipanda } from './context/SipandaContext';
import { NavSectionId } from './types';
import { applyAppFontCssVars, readSavedAppFont } from './utils/appFonts';

function renderSection(activeNav: NavSectionId, onSelectNav: (id: NavSectionId) => void) {
  if (activeNav === 'dashboard') {
    return <DashboardView onNavigate={onSelectNav} />;
  }
  if (
    activeNav === 'skpd-identity' ||
    activeNav === 'fiscal-years' ||
    activeNav === 'activities' ||
    activeNav === 'sub-activities' ||
    activeNav === 'budget-accounts' ||
    activeNav === 'budget-import' ||
    activeNav === 'budget-definitive' ||
    activeNav === 'budget-changes'
  ) {
    return <MasterDataViews section={activeNav} />;
  }
  if (
    activeNav === 'officials' ||
    activeNav === 'officials-pakpa' ||
    activeNav === 'officials-pptk' ||
    activeNav === 'officials-bp' ||
    activeNav === 'officials-bpp' ||
    activeNav === 'officials-pbpp' ||
    activeNav === 'users-management' ||
    activeNav === 'assignments'
  ) {
    return <OfficialsUsersViews section={activeNav} />;
  }
  if (activeNav.startsWith('tx-')) {
    return <TransactionsViews section={activeNav} onNavigate={onSelectNav} />;
  }
  if (activeNav.startsWith('report-')) {
    return <ReportsViews section={activeNav} />;
  }
  if (activeNav.startsWith('monitoring-')) {
    return <MonitoringViews section={activeNav} />;
  }
  if (activeNav.startsWith('settings-')) {
    return <SettingsViews section={activeNav} />;
  }
  return <DashboardView onNavigate={onSelectNav} />;
}

const SipandaShell: React.FC = () => {
  const { firebaseUser, allowedMenusForEffectiveRole } = useSipanda();
  const [activeNav, setActiveNav] = useState<NavSectionId>('dashboard');

  useEffect(() => {
    if (firebaseUser?.uid) {
      setActiveNav('dashboard');
    }
  }, [firebaseUser?.uid]);

  const safeNav: NavSectionId = allowedMenusForEffectiveRole.includes(activeNav)
    ? activeNav
    : allowedMenusForEffectiveRole[0] || 'dashboard';

  useEffect(() => {
    if (!allowedMenusForEffectiveRole.includes(activeNav) && allowedMenusForEffectiveRole.length > 0) {
      setActiveNav(allowedMenusForEffectiveRole[0]);
    }
  }, [allowedMenusForEffectiveRole, activeNav]);

  return (
    <LayoutShell activeNav={safeNav} onSelectNav={setActiveNav}>
      {renderSection(safeNav, setActiveNav)}
    </LayoutShell>
  );
};

export default function App() {
  useEffect(() => {
    applyAppFontCssVars(readSavedAppFont());
  }, []);

  return (
    <ErrorBoundary>
      <SipandaProvider>
        <AuthGate>
          <SipandaShell />
        </AuthGate>
      </SipandaProvider>
    </ErrorBoundary>
  );
}
