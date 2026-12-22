'use client';

import { createContext, useContext } from 'react';

export const OutpassEnabledContext = createContext(false);

export function useOutpassEnabled() {
  return useContext(OutpassEnabledContext);
}
