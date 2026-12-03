import { createContext, useContext, type ReactNode } from 'react';
import type { NavTab } from './Sidebar';

interface GuideContextValue {
  openGuide: (tab: NavTab, topicId?: string) => void;
  closeGuide: () => void;
}

const GuideContext = createContext<GuideContextValue>({
  openGuide: () => {},
  closeGuide: () => {},
});

interface GuideProviderProps {
  openGuide: (tab: NavTab, topicId?: string) => void;
  closeGuide: () => void;
  children: ReactNode;
}

export function GuideProvider({ openGuide, closeGuide, children }: GuideProviderProps) {
  return (
    <GuideContext.Provider value={{ openGuide, closeGuide }}>{children}</GuideContext.Provider>
  );
}

export function useGuide() {
  return useContext(GuideContext);
}
