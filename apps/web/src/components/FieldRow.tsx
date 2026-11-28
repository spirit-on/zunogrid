import { Text } from '@mantine/core';
import type { ReactNode } from 'react';
import classes from './FieldRow.module.css';

/**
 * Campo com o rótulo ao lado (desktop) ou em cima (celular), no estilo de formulário de página inteira.
 * O input dentro precisa de `id={htmlFor}` para o rótulo apontar para ele.
 */
export function FieldRow({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className={classes.row}>
      <label htmlFor={htmlFor} className={classes.label}>
        {label}
        {hint && (
          <Text span size="xs" c="dimmed" display="block" fw={400}>
            {hint}
          </Text>
        )}
      </label>
      <div className={classes.control}>{children}</div>
    </div>
  );
}
