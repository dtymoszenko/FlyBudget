import { beforeEach, describe, expect, it } from 'vitest';
import { useUndoStore } from './undoStore';

beforeEach(() =>
  useUndoStore.setState({ undoStack: [], redoStack: [], toastMessage: null, toastAction: null }),
);

describe('undo store', () => {
  it("adds the command's note to the toast", async () => {
    useUndoStore.getState().push({
      description: 'Delete 3 transactions',
      undo: async () => '1 skipped: already there.',
      redo: async () => {},
    });
    await useUndoStore.getState().undo();
    expect(useUndoStore.getState().toastMessage).toBe(
      'Delete 3 transactions. 1 skipped: already there.',
    );
    await useUndoStore.getState().redo();
    expect(useUndoStore.getState().toastMessage).toBe('Delete 3 transactions');
  });
});
