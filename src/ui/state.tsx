import { createContext, useContext } from 'react';
import type { Profile } from '../db/types';

export type Page = 'dashboard' | 'learn' | 'cards' | 'tutor' | 'exam' | 'plan' | 'materials' | 'stats' | 'settings';

export interface AppCtx {
  profile: Profile;
  go: (p: Page, arg?: string) => void;
  arg?: string;
  logout: () => void;
  toast: (m: string) => void;
  startTour: () => void;
}
export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);
