import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { countTransactions } from '../../utils/selection';

interface DeleteTransactionsModalProps {
  isOpen: boolean;
  count: number;
  onClose: () => void;
  /** Deletes them; the dialog stays open (and can't be dismissed) until it's done */
  onConfirm: () => Promise<void>;
}

export function DeleteTransactionsModal({
  isOpen,
  count,
  onClose,
  onConfirm,
}: DeleteTransactionsModalProps) {
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };

  async function handleConfirm() {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      onClose();
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={close} title="Delete Transactions" size="sm">
      <p className="text-sm text-text-secondary">
        Are you sure you want to delete <strong>{countTransactions(count)}</strong>? You can undo it
        right after.
      </p>
      <div className="flex justify-end gap-3 mt-6">
        <Button variant="secondary" onClick={close} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onClick={handleConfirm} disabled={busy || count === 0}>
          {busy ? 'Deleting…' : `Delete ${countTransactions(count)}`}
        </Button>
      </div>
    </Modal>
  );
}
