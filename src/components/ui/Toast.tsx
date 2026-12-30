import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { formatFirestoreErrorMessage } from '@/src/lib/firebase';

export type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    const cleanMessage = kind === 'error' ? formatFirestoreErrorMessage(message, message) : message;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message: cleanMessage }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed left-4 right-4 top-16 z-[110] mx-auto flex max-w-sm flex-col gap-2 sm:bottom-6 sm:left-auto sm:right-5 sm:top-auto sm:mx-0"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`lg-glass flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm transition-all ${
              t.kind === 'error'
                ? 'border-[#C86D51]/45 bg-[#FDF3EF] text-[#7B321C]'
                : t.kind === 'success'
                ? 'border-[#4E5D42]/35 bg-[#F2F5EE] text-[#324028]'
                : 'border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15]'
            }`}
          >
            {t.kind === 'error' && <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            {t.kind === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
            {t.kind === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0" />}
            <span className="min-w-0 flex-1 break-words leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded-full p-1 opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[#0066D6]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
