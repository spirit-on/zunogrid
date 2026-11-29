import { Button, Popover, Stack, UnstyledButton } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import classes from './docs.module.css';

const EMOJIS = [
  '📄', '📝', '📘', '📕', '📗', '📙', '📚', '📒', '🗂️', '📁', '📌', '📎', '🗒️', '📋', '📊', '📈',
  '💼', '🧭', '🎯', '🚀', '💡', '🧠', '🛠️', '⚙️', '🔧', '🧪', '🔒', '🔑', '🏷️', '🧾', '💰', '💳',
  '🏢', '🏠', '👥', '🤝', '🙋', '🎓', '📣', '💬', '📞', '✉️', '📅', '⏰', '✅', '⭐', '❤️', '🔥',
  '🌱', '🌎', '☕', '🍕', '🎉', '🏆', '⚠️', '❓', '🐞', '🧩', '🎨', '🖥️', '📱', '🔍', '🧹', '📦',
];

/** Escolher o ícone (emoji) da página: grade fixa, sem desenhar ícones. */
export function IconPicker({ value, onChange, children }: { value: string; onChange(icon: string): void; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  const pick = (icon: string) => {
    onChange(icon);
    setOpened(false);
  };
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" radius="sm" withinPortal shadow="md">
      <Popover.Target>
        <span onClick={() => setOpened((o) => !o)}>{children}</span>
      </Popover.Target>
      <Popover.Dropdown p="xs">
        <Stack gap="xs">
          <div className={classes.emojiGrid} role="listbox" aria-label="Ícones">
            {EMOJIS.map((emoji) => (
              <UnstyledButton key={emoji} className={`${classes.emoji} touch-target`} onClick={() => pick(emoji)} aria-label={`Usar ${emoji}`} aria-selected={emoji === value} role="option">
                {emoji}
              </UnstyledButton>
            ))}
          </div>
          {value && (
            <Button variant="subtle" color="gray" size="xs" onClick={() => pick('')}>
              Remover ícone
            </Button>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
