import { Group, Text } from '@mantine/core';
import { createContext, useContext, type ReactNode } from 'react';
import type { HrCatalogItem, HrOverview, HrPerson } from '@smarthub/shared';
import { UserAvatar } from '../../components/UserAvatar';

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** AAAA-MM-DD → DD/MM/AAAA; AAAA-MM → MM/AAAA. */
export const br = (iso: string) => iso.split('-').reverse().join('/');

export interface HrValue {
  data: HrOverview;
  reload(): Promise<void>;
  year: number;
  setYear(year: number): void;
  today: string;
  base: string;
  byId: Map<string, HrPerson>;
  catalogById: Map<string, HrCatalogItem>;
  /** Departamento (catálogo ou o texto antigo). */
  departmentOf(p: HrPerson): string;
  branchOf(p: HrPerson): string;
}
export const HrContext = createContext<HrValue | null>(null);

export function useHr(): HrValue {
  const ctx = useContext(HrContext);
  if (!ctx) throw new Error('useHr precisa estar dentro do HrLayout.');
  return ctx;
}

/** Avatar + nome + cargo (cartões, listas e organograma). */
export function PersonLine({ person, size = 40, extra }: { person: HrPerson; size?: number; extra?: ReactNode }) {
  const { departmentOf } = useHr();
  return (
    <Group gap="sm" wrap="nowrap" align="center" style={{ minWidth: 0 }}>
      <UserAvatar email={person.email} name={person.name} size={size} />
      <div style={{ minWidth: 0, textAlign: 'left' }}>
        <Text fw={600} size="sm" truncate>
          {person.name}
        </Text>
        <Text size="xs" c="dimmed" truncate>
          {[person.jobTitle, departmentOf(person)].filter(Boolean).join(' · ') || '—'}
        </Text>
        {extra}
      </div>
    </Group>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm" style={{ overflowWrap: 'anywhere' }} component="div">
        {children || '—'}
      </Text>
    </div>
  );
}
