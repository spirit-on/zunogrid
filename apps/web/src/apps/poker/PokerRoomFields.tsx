import { Select, Stack, TextInput } from '@mantine/core';
import { POKER_DECKS, POKER_LIMITS, type PokerDeckId, type PokerRoomInput } from '@smarthub/shared';

/** Cartas digitadas para o baralho "Do meu jeito" (separadas por espaço ou vírgula). */
export const parseCards = (text: string) => [...new Set(text.split(/[\s,;]+/).map((c) => c.trim()).filter(Boolean))];

export function cardsError(input: PokerRoomInput): string | null {
  if (input.deck !== 'livre') return null;
  if (input.cards.length < POKER_LIMITS.cardsMin || input.cards.length > POKER_LIMITS.cards) return `De ${POKER_LIMITS.cardsMin} a ${POKER_LIMITS.cards} cartas diferentes.`;
  if (input.cards.some((c) => c.length > POKER_LIMITS.cardLength)) return `Cada carta pode ter até ${POKER_LIMITS.cardLength} caracteres.`;
  return null;
}

/** Nome e baralho (comuns a "Nova sala" e "Opções"). `cardsText` é o texto cru das cartas próprias. */
export function PokerRoomFields({
  value,
  cardsText,
  onChange,
}: {
  value: PokerRoomInput;
  cardsText: string;
  onChange(value: PokerRoomInput, cardsText: string): void;
}) {
  const preview = POKER_DECKS.find((d) => d.id === value.deck)?.cards ?? [];
  return (
    <Stack gap="md">
      <TextInput label="Nome da sala" value={value.title} maxLength={POKER_LIMITS.title} onChange={(e) => onChange({ ...value, title: e.currentTarget.value }, cardsText)} data-autofocus />
      <Select
        label="Baralho"
        data={POKER_DECKS.map((d) => ({ value: d.id, label: d.name }))}
        value={value.deck}
        allowDeselect={false}
        onChange={(v) => onChange({ ...value, deck: (v as PokerDeckId) ?? 'fibonacci' }, cardsText)}
        description={value.deck === 'livre' ? undefined : preview.join('  ')}
      />
      {value.deck === 'livre' && (
        <TextInput
          label="Cartas"
          description="Separadas por espaço. Ex.: 1 2 3 5 8 ?"
          value={cardsText}
          onChange={(e) => onChange({ ...value, cards: parseCards(e.currentTarget.value) }, e.currentTarget.value)}
          error={cardsText.trim() ? cardsError(value) : null}
        />
      )}
    </Stack>
  );
}
