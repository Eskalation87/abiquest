import { useEffect, useState } from 'react';
import { onAIStatus } from '../ai/providers';

export function useAIStatus() {
  const [t, setT] = useState('');
  useEffect(() => onAIStatus(setT), []);
  return t;
}
