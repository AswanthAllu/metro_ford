import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-xl',
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#232527]/50 p-4 backdrop-blur-[2px] mfs-backdrop-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${widthClass} max-h-[90vh] flex flex-col bg-white rounded-xl border border-[#b7b2b3]/60 shadow-xl mfs-modal-enter`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#b7b2b3]/45">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-tight text-[#232527] truncate">{title}</h2>
            {subtitle && <p className="text-[13px] text-[#8c8c8c] mt-1 leading-relaxed">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 -mr-1.5 text-[#8c8c8c] hover:text-[#232527] hover:bg-[#b7b2b3]/20 rounded-md transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
