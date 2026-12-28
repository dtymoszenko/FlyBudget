import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { TransactionTable } from '../components/transactions/TransactionTable';
import { AddTransactionModal } from '../components/transactions/AddTransactionModal';
import { Button } from '../components/ui/Button';
import { useOpenFromLink } from '../hooks/useOpenFromLink';

export default function TransactionsPage() {
  const [showAdd, setShowAdd] = useState(false);
  useOpenFromLink('add', () => setShowAdd(true));
  // In the address (`?account=<id>`), so the Accounts page can link to a closed account's
  // transactions, and going back or reloading keeps the filter
  const [params, setParams] = useSearchParams();
  const setAccount = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('account', id);
        else next.delete('account');
        return next;
      },
      { replace: true },
    );

  return (
    <div className="flex flex-col h-full bg-surface">
      <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
        <h1 className="text-lg font-semibold text-text">All Transactions</h1>
        <Button size="sm" onClick={() => setShowAdd(true)}>
          <Plus size={13} /> Add
        </Button>
      </div>
      <TransactionTable
        onAddTransaction={() => setShowAdd(true)}
        accountFilter={params.get('account')}
        onAccountFilterChange={setAccount}
      />
      <AddTransactionModal isOpen={showAdd} onClose={() => setShowAdd(false)} />
    </div>
  );
}
