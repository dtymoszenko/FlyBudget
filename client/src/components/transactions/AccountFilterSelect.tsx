import { useAccounts, useClosedAccounts } from '../../hooks/useAccounts';

interface Props {
  /** The account shown, null for all of them */
  value: string | null;
  onChange: (accountId: string | null, closed: boolean) => void;
}

/** Picks one account's transactions on All Transactions, closed accounts included */
export function AccountFilterSelect({ value, onChange }: Props) {
  const open = useAccounts();
  const closed = useClosedAccounts();
  const openAccounts = open.data ?? [];
  const closedAccounts = closed.data ?? [];

  const known = [...openAccounts, ...closedAccounts].some((a) => a.id === value);
  // Nothing to choose between (but a filter that's on can always be taken off)
  if (!value && openAccounts.length + closedAccounts.length < 2) return null;

  return (
    <select
      aria-label="Filter by account"
      value={value ?? ''}
      onChange={(e) => {
        const id = e.target.value || null;
        onChange(
          id,
          closedAccounts.some((a) => a.id === id),
        );
      }}
      className={`max-w-56 max-md:max-w-full max-md:min-h-11 truncate text-sm border rounded-lg px-3 py-1.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-brand-600 ${
        value
          ? 'border-brand-200 bg-brand-50 text-brand-700 font-medium'
          : 'border-border bg-surface text-text'
      }`}
    >
      <option value="">All accounts</option>
      {/* From an old link: without its own option the list would claim to show all accounts */}
      {value && !known && (
        <option value={value}>
          {open.isLoading || closed.isLoading ? 'Loading…' : 'Unknown account'}
        </option>
      )}
      {openAccounts.length > 0 && (
        <optgroup label="Open accounts">
          {openAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </optgroup>
      )}
      {closedAccounts.length > 0 && (
        <optgroup label="Closed accounts">
          {closedAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} (closed)
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}
