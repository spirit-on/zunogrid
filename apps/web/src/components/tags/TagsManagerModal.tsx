import { ActionIcon, Alert, Button, ColorSwatch, Group, Menu, Modal, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCheck, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { TAG_COLORS, type TagColor } from '@smarthub/shared';
import { errorMessage } from '../../api';
import type { TagLike } from './TagBadges';

export interface TagsManagerProps<T extends TagLike> {
  opened: boolean;
  onClose(): void;
  tags: T[];
  /** Onde os marcadores são criados (ex.: 'de um contato'). */
  createHint: string;
  /** Ex.: 'contatos'. */
  usedBy: string;
  update(id: string, input: { name: string; color: TagColor }): Promise<T>;
  remove(id: string): Promise<void>;
  onSaved(tag: T): void;
  onDeleted(id: string): void;
}

/** Renomear, trocar a cor e excluir marcadores (quem gerencia a org). Criar é direto no formulário do registro. */
export function TagsManagerModal<T extends TagLike>({ opened, onClose, tags: list, createHint, usedBy, update, remove, onSaved, onDeleted }: TagsManagerProps<T>) {
  const isMobile = useMediaQuery('(max-width: 36em)');

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Marcadores"
      fullScreen={isMobile}
      radius="sm"
      centered
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Para criar um marcador, digite-o no campo "Marcadores" {createHint}.
        </Text>
        {list.length === 0 && (
          <Text size="sm" ta="center" py="md">
            Nenhum marcador ainda.
          </Text>
        )}
        {list.map((tag) => (
          <TagRow
            key={tag.id}
            tag={tag}
            usedBy={usedBy}
            save={(input) => update(tag.id, input).then(onSaved)}
            remove={() => remove(tag.id).then(() => onDeleted(tag.id))}
          />
        ))}
      </Stack>
    </Modal>
  );
}

interface TagRowProps {
  tag: TagLike;
  usedBy: string;
  save(input: { name: string; color: TagColor }): Promise<void>;
  remove(): Promise<void>;
}

function TagRow({ tag, usedBy, save: saveTag, remove: removeTag }: TagRowProps) {
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState<TagColor>(tag.color);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setName(tag.name);
    setColor(tag.color);
  }, [tag]);
  const dirty = name.trim() !== tag.name || color !== tag.color;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(() => saveTag({ name: name.trim(), color }));
  const remove = () => run(removeTag);

  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <Menu position="bottom-start">
          <Menu.Target>
            <ActionIcon variant="default" size={42} aria-label={`Cor de ${tag.name}`}>
              <ColorSwatch color={`var(--mantine-color-${color}-6)`} size={20} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown p="xs">
            <SimpleGrid cols={5} spacing={6}>
              {TAG_COLORS.map((c) => (
                <ActionIcon key={c} variant="subtle" size={36} aria-label={`Cor ${c}`} onClick={() => setColor(c)}>
                  <ColorSwatch color={`var(--mantine-color-${c}-6)`} size={22}>
                    {c === color && <IconCheck size={14} color="#fff" />}
                  </ColorSwatch>
                </ActionIcon>
              ))}
            </SimpleGrid>
          </Menu.Dropdown>
        </Menu>
        <TextInput
          aria-label={`Nome do marcador ${tag.name}`}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          maxLength={40}
          style={{ flex: 1 }}
        />
        {confirming ? (
          <Button color="red" onClick={remove} loading={busy}>
            Excluir
          </Button>
        ) : dirty ? (
          <Button onClick={save} loading={busy} disabled={!name.trim()}>
            Salvar
          </Button>
        ) : (
          <ActionIcon
            variant="subtle"
            color="red"
            size={42}
            aria-label={`Excluir ${tag.name}`}
            onClick={() => setConfirming(true)}
          >
            <IconTrash size={18} />
          </ActionIcon>
        )}
      </Group>
      {confirming && (
        <Group gap="xs" justify="space-between">
          <Text size="xs" c="dimmed">
            O marcador sai de todos os {usedBy}.
          </Text>
          <Button variant="subtle" color="gray" onClick={() => setConfirming(false)}>
            Cancelar
          </Button>
        </Group>
      )}
      {error && (
        <Alert color="red" variant="light" p="xs">
          {error}
        </Alert>
      )}
    </Stack>
  );
}
