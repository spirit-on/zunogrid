import { Center, SegmentedControl, VisuallyHidden } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { IconLayoutGrid, IconLayoutList } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import classes from './EntityGrid.module.css';

export type GridView = 'cards' | 'icons';
const VIEW_KEY = 'smarthub.grid-view';

/** Visão escolhida (cards ou ícones), salva no navegador e compartilhada por todas as grades. */
export function useGridView() {
  return useLocalStorage<GridView>({ key: VIEW_KEY, defaultValue: 'cards', getInitialValueInEffect: false });
}

export function ViewToggle({ value, onChange }: { value: GridView; onChange(view: GridView): void }) {
  return (
    <SegmentedControl
      value={value}
      onChange={(v) => onChange(v as GridView)}
      aria-label="Visualização"
      classNames={{ label: classes.viewLabel }}
      data={[
        { value: 'cards', label: <ViewOption icon={<IconLayoutList size={18} />} label="Cards" /> },
        { value: 'icons', label: <ViewOption icon={<IconLayoutGrid size={18} />} label="Ícones" /> },
      ]}
    />
  );
}

function ViewOption({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <Center>
      {icon}
      <VisuallyHidden>{label}</VisuallyHidden>
    </Center>
  );
}
