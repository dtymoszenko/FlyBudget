import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useClosedAccounts } from '../../hooks/useAccounts';
import { accountTypeLabel } from '../../utils/accountTypes';
import { formatDay } from '../../utils/dates';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { AccountIcon } from './AccountIcon';

/**
 * The closed accounts, folded away until asked for (nothing at all when there are none).
 * They have no register of their own: each opens its transactions on All Transactions.
 */
export function ClosedAccounts() {
  const { data, isError, isFetching, refetch } = useClosedAccounts();
  const [expanded, setExpanded] = useState(false);
  // Most recently closed first
  const accounts = useMemo(
    () => [...(data ?? [])].sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '')),
    [data],
  );
  // Not the same as having none
  if (isError && !data) {
    return (
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <p className="text-sm text-text-secondary">Couldn't load your closed accounts.</p>
          <Button
            variant="secondary"
            size="sm"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      </Card>
    );
  }
  if (accounts.length === 0) return null;

  return (
    <Card padding="none">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className={`w-full flex items-center gap-2.5 px-5 py-3.5 text-left hover:bg-hover transition-colors ${
          expanded ? 'rounded-t-lg border-b border-border' : 'rounded-lg'
        }`}
      >
        <span className="text-text-tertiary">
          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
        <span className="text-base font-semibold text-text">
          Closed accounts ({accounts.length})
        </span>
        <span className="text-xs text-text-tertiary max-md:hidden">not in your net worth</span>
      </button>
      {expanded && (
        <ul className="divide-y divide-border-light">
          {accounts.map((account) => (
            <li key={account.id}>
              <Link
                to={`/transactions?account=${encodeURIComponent(account.id)}`}
                className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-hover transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <AccountIcon
                    name={account.name}
                    type={account.type}
                    logo={account.logo}
                    size="md"
                  />
                  <span className="min-w-0">
                    <span className="text-sm font-medium text-text-secondary truncate block">
                      {account.name}
                    </span>
                    <span className="text-xs text-text-tertiary mt-0.5 block">
                      {accountTypeLabel(account.type)}
                    </span>
                  </span>
                </span>
                {account.closedAt && (
                  <span className="text-xs text-text-tertiary shrink-0">
                    Closed {formatDay(account.closedAt)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
