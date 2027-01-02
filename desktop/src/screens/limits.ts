import { useEffect } from 'react';
import type { Limits } from '../model/cloud.ts';
import { useKept } from '../model/kept.ts';
import { limitWhose } from '../model/sandbox.ts';
import { useSource, useWorld } from '../world.tsx';

const LOOKS_AGAIN = 10_000;

export function useLimits(machine: string): { limits: Limits | null; whose: string; known: boolean } {
  const source = useSource();
  const team = useWorld((world) => world.machines.find((each) => each.id === machine)?.team ?? null);
  const { value, problem, again } = useKept<Limits | null>(`limits:${machine}`, () => source.sandbox.limits(machine));
  useEffect(() => {
    const often = window.setInterval(() => document.visibilityState === 'visible' && void again(), LOOKS_AGAIN);
    return () => window.clearInterval(often);
  }, [again]);
  const limits = value ?? null;
  return { limits, whose: limits ? limitWhose(limits, team) : '', known: value !== undefined || problem !== null };
}
