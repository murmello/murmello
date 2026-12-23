import { useEffect } from 'react';
import { toast } from '../lib/toast.tsx';
import { useSource } from '../world.tsx';
import type { ComputerAccess, Permission } from './computer.ts';
import { type Kept, useKept } from './kept.ts';

const LOOKS_AGAIN = 2500;

export const lacks = (access: ComputerAccess | undefined): Permission[] =>
  access?.on && access.permissions
    ? (['accessibility', 'screen'] as const).filter((each) => !access.permissions?.[each])
    : [];

export const complain = (error: unknown) =>
  toast(error instanceof Error ? error.message : 'Something went wrong. Try again in a moment.');

export function useComputerAccess(machine: string, showing: boolean): Kept<ComputerAccess> {
  const source = useSource().computer;
  const kept = useKept(`computer:${machine}`, () => source.read(machine));
  const { again } = kept;
  const missing = lacks(kept.value).length > 0;
  useEffect(() => {
    if (!showing) return;
    const look = () => void again();
    window.addEventListener('focus', look);
    const often = missing ? window.setInterval(look, LOOKS_AGAIN) : undefined;
    return () => {
      window.removeEventListener('focus', look);
      window.clearInterval(often);
    };
  }, [again, missing, showing]);
  return kept;
}
