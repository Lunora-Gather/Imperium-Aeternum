import { useSyncExternalStore } from 'react';
import { hasSave, watchAutoSlot } from '../store/persistence';

export function useAutoSaveAvailable() {
  return useSyncExternalStore(watchAutoSlot, hasSave, () => false);
}
