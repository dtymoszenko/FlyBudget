import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { CategoryPicker } from './CategoryPicker';
import type { CategoryGroup } from '../../types';
import { countTransactions } from '../../utils/selection';
import { useCanSave } from '../../hooks/useConnection';
import { useFormReset } from '../../hooks/useFormReset';
import { SavingPausedHint } from '../connection/SavingPausedHint';

interface EditCategoryModalProps {
  isOpen: boolean;
  count: number;
  groups: CategoryGroup[];
  onClose: () => void;
  /** Applies it; the dialog stays open (and can't be dismissed) until it's done */
  onConfirm: (categoryId: string | null) => Promise<void>;
}

export function EditCategoryModal({
  isOpen,
  count,
  groups,
  onClose,
  onConfirm,
}: EditCategoryModalProps) {
  // Null until something is picked; "Uncategorized" is a choice too (id null)
  const [choice, setChoice] = useState<{ id: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const canSave = useCanSave();

  // A fresh choice every time it opens, however it was closed last time
  useFormReset(isOpen ? 'open' : null, () => setChoice(null));

  const close = () => {
    if (!busy) onClose();
  };

  async function handleConfirm() {
    // Checked again on click: the connection may have dropped since the dialog opened. The
    // dialog stays open so it can be applied once FlyBudget reconnects.
    if (!choice || !canSave || count === 0) return;
    setBusy(true);
    try {
      await onConfirm(choice.id);
    } finally {
      setBusy(false);
      onClose();
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={close} title="Edit Category" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-text-secondary">
          Apply a new category to <strong>{countTransactions(count)}</strong>. Split transactions
          and transfers are skipped.
        </p>
        <div className="py-2">
          <span className="block text-xs font-medium text-text-tertiary mb-1">Category</span>
          {/* Drawn in place rather than as a popover, so it never closes */}
          <CategoryPicker
            inline
            value={choice?.id ?? null}
            onChange={(id) => setChoice({ id })}
            groups={groups}
            onClose={noop}
          />
        </div>
        <SavingPausedHint />
      </div>
      <div className="flex justify-end gap-3 mt-6">
        <Button variant="secondary" onClick={close} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={!choice || busy || count === 0 || !canSave}
          onClick={handleConfirm}
        >
          {busy ? 'Applying…' : 'Apply Category'}
        </Button>
      </div>
    </Modal>
  );
}

// Stable, so the picker doesn't re-subscribe its listeners on every render
const noop = () => {};
