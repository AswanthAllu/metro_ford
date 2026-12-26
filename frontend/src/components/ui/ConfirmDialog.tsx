import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} widthClass="max-w-md">
      <p className="text-[14.5px] text-[#232527]/80 leading-relaxed">{description}</p>
      <div className="mt-6 flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm font-medium text-[#232527] bg-white border border-[#b7b2b3] rounded-md hover:bg-[#b7b2b3]/15 transition-colors whitespace-nowrap shrink-0"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={`px-4 py-2 text-sm font-medium text-white rounded-md transition-colors whitespace-nowrap shrink-0 ${
            destructive
              ? 'bg-[#ef4048] hover:bg-[#d6333b]'
              : 'bg-[#232527] hover:bg-[#232527]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
