import { combineWorkspaceChanges, type WorkspaceController } from '@levelmaxing/client-core';
import type { WorkspaceSection, WorkspaceValues } from '@levelmaxing/contracts';
import { createContext, useContext, useSyncExternalStore } from 'react';

export const WorkspaceContext = createContext<WorkspaceController | null>(null);

export function useWorkspace<K extends WorkspaceSection>(section: K) {
  const controller = useContext(WorkspaceContext);
  if (!controller) throw new Error('An account is required.');
  const view = useSyncExternalStore(controller.subscribe, () => controller.view(section));
  const { replica, status } = view;
  const value = replica.local as WorkspaceValues[K] | null;
  return {
    value, status, version: replica.base.version, pending: replica.pending !== null,
    save: (next: WorkspaceValues[K], options?: { requireNoConflict: boolean }) => controller.save(section, next, value, options),
    canCombine: status === 'conflict' && Boolean(combineWorkspaceChanges(section, replica.base, value, replica.conflict)),
    resolve: controller.resolve.bind(controller, section),
    retry: controller.syncAll,
  };
}
