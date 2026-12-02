import React, { useState } from 'react';
import { useFactory } from '../../context/FactoryContext';
import { JarvisVoiceDock } from '../jarvis/JarvisVoiceDock';
import { CreateWorkOrderModal } from '../modals/CreateWorkOrderModal';
import { MachineDetailModal } from '../modals/MachineDetailModal';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isVoiceDockOpen, setIsVoiceDockOpen] = useState(false);
  const { errorMessage, clearError, refreshTelemetry } = useFactory();

  return (
    <div className="flex min-h-screen bg-[#070B12] text-slate-100">
      <Sidebar
        isMobileOpen={isMobileOpen}
        onCloseMobile={() => setIsMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onOpenMobileMenu={() => setIsMobileOpen(true)}
          isVoiceDockOpen={isVoiceDockOpen}
          onToggleVoiceDock={() => setIsVoiceDockOpen((prev) => !prev)}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-6 px-4 py-6 sm:px-6">
          {errorMessage && (
            <ErrorBanner
              message={errorMessage}
              onRetry={refreshTelemetry}
              onDismiss={clearError}
            />
          )}
          {children}
        </main>
      </div>

      <JarvisVoiceDock
        isOpen={isVoiceDockOpen}
        onClose={() => setIsVoiceDockOpen(false)}
      />
      <CreateWorkOrderModal />
      <MachineDetailModal />
    </div>
  );
}
