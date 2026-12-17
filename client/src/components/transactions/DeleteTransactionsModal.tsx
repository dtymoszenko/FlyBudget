import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { countTransactions } from '../../utils/selection';
import { useCanSave } from '../../hooks/useConnection';
import { SavingPausedHint } from '../connection/SavingPausedHint';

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
  const canSave = useCanSave();
  const close = () => {
    if (!busy) onClose();
  };

  async function handleConfirm() {
    // Checked again on click: the connection may have dropped since the dialog opened. The
    // dialog stays open so it can be confirmed once FlyBudget reconnects.
    if (!canSave || count === 0) return;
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
      <SavingPausedHint className="mt-3" />
      <div className="flex justify-end gap-3 mt-6">
        <Button variant="secondary" onClick={close} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onClick={handleConfirm} disabled={busy || count === 0 || !canSave}>
          {busy ? 'Deleting…' : `Delete ${countTransactions(count)}`}
        </Button>
      </div>
    </Modal>
  );
}
