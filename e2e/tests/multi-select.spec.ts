import { test, expect, open, thisMonth, type Api } from './fixtures';
import type { Page } from '@playwright/test';

// Ticking register rows and acting on them together: Gmail-style shift-click, select all, rows
// hidden by a filter unticked at once, group edit category / delete with skipped rows reported,
// and one undo for the whole action.

/** A day of this month (registers open on This Month), so the order is known: day 5 newest */
const day = (n: number) => `${thisMonth()}-0${n}`;

async function setup(api: Api) {
  const checking = await api.createAccount('Checking', 100_000);
  const savings = await api.createAccount('Savings', 0, 'savings');
  for (const [date, amount, payeeName] of [
    [day(1), -1_000, 'Tx 1'],
    [day(2), -2_000, 'Tx 2'],
    [day(3), -3_000, 'Tx 3'],
  ] as const) {
    await api.createTransaction({ accountId: checking.id, date, amount, payeeName });
  }
  return { checking, savings };
}

const box = (page: Page, payee: string) =>
  page.getByRole('checkbox', { name: new RegExp(`^Select ${payee},`) });
const groupActions = (page: Page) => page.getByRole('button', { name: /^Group actions/ });
const ticked = async (page: Page, payees: string[]) => {
  for (const p of ['Tx 1', 'Tx 2', 'Tx 3']) {
    if (payees.includes(p)) await expect(box(page, p)).toBeChecked();
    else await expect(box(page, p)).not.toBeChecked();
  }
};

test.describe('transactions multi-select and group actions', () => {
  test('ticks rows like Gmail: shift-click ranges, select all and clear', async ({ page, api }) => {
    const { checking } = await setup(api);
    await open(page, `/accounts/${checking.id}`);

    // Nothing ticked: the menu can't open
    await expect(groupActions(page)).toBeDisabled();

    // Newest first: Tx 3, Tx 2, Tx 1. Tick Tx 3, shift-click Tx 1: all three
    await box(page, 'Tx 3').click();
    await expect(groupActions(page)).toContainText('Group actions (1)');
    await box(page, 'Tx 1').click({ modifiers: ['Shift'] });
    await ticked(page, ['Tx 1', 'Tx 2', 'Tx 3']);

    // Shift-clicking a ticked row unticks the range from the anchor (Tx 1) to it
    await box(page, 'Tx 2').click({ modifiers: ['Shift'] });
    await ticked(page, ['Tx 3']);

    // Ticking a row doesn't open its details
    await expect(page.getByRole('button', { name: 'Delete Transaction' })).toHaveCount(0);

    // The box above the list ticks every row shown, then clears them
    const all = page.getByRole('checkbox', { name: 'Select all 3 transactions shown' });
    await all.click();
    await ticked(page, ['Tx 1', 'Tx 2', 'Tx 3']);
    await page.getByRole('checkbox', { name: 'Clear selection' }).click();
    await ticked(page, []);
    await expect(groupActions(page)).toBeDisabled();
  });

  test('a row hidden by the search is unticked at once and stays unticked', async ({
    page,
    api,
  }) => {
    const { checking } = await setup(api);
    await open(page, `/accounts/${checking.id}`);
    await box(page, 'Tx 1').click();
    await box(page, 'Tx 2').click();
    await expect(groupActions(page)).toContainText('Group actions (2)');

    const search = page.getByPlaceholder('Search payee or notes…');
    await search.fill('Tx 2');
    await expect(groupActions(page)).toContainText('Group actions (1)');
    await search.fill('');
    await expect(box(page, 'Tx 1')).toBeVisible();
    await ticked(page, ['Tx 2']);
  });

  test('edits the category of many at once, skipping splits and transfers, with one undo', async ({
    page,
    api,
  }) => {
    const { checking, savings } = await setup(api);
    const groceries = await api.category('Groceries');
    await api.createTransaction({
      accountId: checking.id,
      date: day(4),
      amount: -4_000,
      payeeName: 'Market',
      splits: [
        { categoryId: groceries.id, amount: -3_000 },
        { categoryId: null, amount: -1_000 },
      ],
    });
    await api.call('POST', '/transactions/transfer', {
      fromAccountId: checking.id,
      toAccountId: savings.id,
      date: day(5),
      amount: 5_000,
    });
    await open(page, `/accounts/${checking.id}`);

    await page.getByRole('checkbox', { name: 'Select all 5 transactions shown' }).click();
    await groupActions(page).click();
    await page.getByRole('menuitem', { name: 'Edit category' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Apply a new category to 5 transactions');
    await dialog.getByPlaceholder('Search categories...').fill('Coffee');
    await dialog.getByRole('button', { name: 'Coffee Shops' }).click();
    await dialog.getByRole('button', { name: 'Apply Category' }).click();

    const status = page.getByRole('status').filter({ hasText: 'moved to' });
    await expect(status).toContainText('3 transactions moved to Coffee Shops. 2 skipped:');
    await expect(status).toContainText('a split transaction');
    await expect(status).toContainText('a transfer');
    const rows = page.getByTestId('transaction-row');
    await expect(rows.filter({ hasText: 'Tx 1' })).toContainText('Coffee Shops');
    await expect(rows.filter({ hasText: 'Tx 3' })).toContainText('Coffee Shops');
    await expect(groupActions(page)).toBeDisabled();

    // One undo puts every category back
    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(rows.filter({ hasText: 'Tx 1' })).not.toContainText('Coffee Shops');
    await expect(rows.filter({ hasText: 'Tx 3' })).not.toContainText('Coffee Shops');
  });

  test('deletes many at once and one undo brings them all back', async ({ page, api }) => {
    const { checking } = await setup(api);
    await open(page, `/accounts/${checking.id}`);
    const rows = page.getByTestId('transaction-row');
    await expect(rows).toHaveCount(3);

    await box(page, 'Tx 1').click();
    await box(page, 'Tx 2').click();
    await groupActions(page).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Are you sure you want to delete 2 transactions?');
    await dialog.getByRole('button', { name: 'Delete 2 transactions' }).click();

    const status = page.getByRole('status').filter({ hasText: 'Deleted' });
    await expect(status).toContainText('Deleted 2 transactions');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Tx 3');
    expect(await api.balance(checking.id)).toBe(97_000);

    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(3);
    expect(await api.balance(checking.id)).toBe(94_000);
  });

  test('phones have no checkboxes or group actions', async ({ page, api }) => {
    const { checking } = await setup(api);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, `/accounts/${checking.id}`);
    await expect(page.getByText('Tx 1')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(groupActions(page)).toHaveCount(0);
  });
});
