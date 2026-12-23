import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tt-modal-title"
    >
      <div
        className="fixed inset-0 bg-[#261816]/45 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative w-full ${maxWidthClass} bg-white border border-beige rounded-t-2xl sm:rounded-[14px] max-h-[92vh] overflow-y-auto shadow-[0_14px_40px_rgba(84,26,26,0.2)]`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 bg-white border-b border-beige/70 px-5 py-4 sm:px-6">
          <div>
            <h2 id="tt-modal-title" className="font-display text-2xl font-medium text-brown leading-tight">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-brown-muted">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 rounded-lg text-brown-muted hover:text-brown hover:bg-cream-light min-w-[40px] min-h-[40px] inline-flex items-center justify-center"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 sm:p-6">{children}</div>
      </div>
    </div>
  );
};
