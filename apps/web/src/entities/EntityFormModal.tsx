import { Alert, Button, FileButton, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useMediaQuery } from '@mantine/hooks';
import { IconPhotoUp, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import {
  ENTITY_KEY_MAX_LENGTH,
  ENTITY_KEY_PATTERN,
  ENTITY_NAME_MAX_LENGTH,
  ENTITY_NAME_MIN_LENGTH,
  suggestKey,
  type EntityInput,
} from '@smarthub/shared';
import { errorMessage } from '../api';
import { EntityAvatar, type AvatarEntity } from '../components/EntityAvatar';
import type { EntityLabels } from './labels';
import { prepareLogo } from './logo';

interface Props<T extends AvatarEntity> {
  opened: boolean;
  labels: EntityLabels;
  /** Item em edição; null = criar novo. */
  entity: T | null;
  /** Grava no servidor (criar ou editar, conforme `entity`). */
  save(input: EntityInput): Promise<T>;
  onClose(): void;
  onSaved(entity: T): void;
}

/** Criar/editar organização ou projeto: logo, nome e chave. Tela cheia no celular. */
export function EntityFormModal<T extends AvatarEntity>({ opened, labels, entity, save, onClose, onSaved }: Props<T>) {
  const isMobile = useMediaQuery('(max-width: 36em)');
  const editing = !!entity;

  const [keyTouched, setKeyTouched] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [processingLogo, setProcessingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const form = useForm({
    initialValues: { name: '', key: '' },
    validate: {
      name: (value) => {
        const length = value.trim().length;
        return length >= ENTITY_NAME_MIN_LENGTH && length <= ENTITY_NAME_MAX_LENGTH
          ? null
          : `Use de ${ENTITY_NAME_MIN_LENGTH} a ${ENTITY_NAME_MAX_LENGTH} caracteres`;
      },
      key: (value) =>
        new RegExp(ENTITY_KEY_PATTERN).test(value) ? null : 'Comece com letra; de 2 a 10 letras ou números',
    },
  });

  // Reabre limpo a cada abertura (criar) ou com os dados do projeto (editar).
  useEffect(() => {
    if (!opened) return;
    form.setValues({ name: entity?.name ?? '', key: entity?.key ?? '' });
    form.resetDirty();
    form.clearErrors();
    setKeyTouched(editing);
    setLogo(entity?.logo ?? null);
    setLogoError(null);
    setError(null);
  }, [opened, entity]);

  const handleNameChange = (name: string) => {
    form.setFieldValue('name', name);
    if (!keyTouched) form.setFieldValue('key', suggestKey(name));
  };

  const handleKeyChange = (raw: string) => {
    const key = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ENTITY_KEY_MAX_LENGTH);
    form.setFieldValue('key', key);
    // Apagou tudo: volta a sugerir a partir do nome.
    setKeyTouched(key !== '');
    if (key === '' && !editing) form.setFieldValue('key', suggestKey(form.values.name));
  };

  const handleLogo = async (file: File | null) => {
    if (!file) return;
    setLogoError(null);
    setProcessingLogo(true);
    try {
      setLogo(await prepareLogo(file));
    } catch (err) {
      setLogoError(errorMessage(err));
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleSubmit = form.onSubmit(async ({ name, key }) => {
    setError(null);
    setSaving(true);
    try {
      onSaved(await save({ name: name.trim(), key, logo }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  });

  const preview = { key: form.values.key || '?', name: form.values.name || labels.plural, logo };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={editing ? labels.edit : labels.create}
      fullScreen={isMobile}
      radius="sm"
      size="md"
      centered
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {error && (
            <Alert color="red" variant="light" role="alert">
              {error}
            </Alert>
          )}

          <Group gap="md" wrap="nowrap" align="center">
            <EntityAvatar entity={preview} size={72} />
            <Stack gap={6} style={{ flex: 1 }}>
              <Text size="sm" fw={500}>
                Logo
              </Text>
              <Group gap="xs">
                <FileButton onChange={handleLogo} accept="image/png,image/jpeg,image/webp,image/svg+xml">
                  {(props) => (
                    <Button {...props} variant="default" leftSection={<IconPhotoUp size={16} />} loading={processingLogo}>
                      {logo ? 'Trocar' : 'Escolher imagem'}
                    </Button>
                  )}
                </FileButton>
                {logo && (
                  <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => setLogo(null)}>
                    Remover
                  </Button>
                )}
              </Group>
              <Text size="xs" c={logoError ? 'red' : 'dimmed'}>
                {logoError ?? 'Opcional. Imagem quadrada fica melhor; recortamos o centro.'}
              </Text>
            </Stack>
          </Group>

          <TextInput
            label="Nome"
            placeholder={labels.namePlaceholder}
            autoFocus={!isMobile}
            {...form.getInputProps('name')}
            onChange={(event) => handleNameChange(event.currentTarget.value)}
          />

          <TextInput
            label="Chave"
            description={keyTouched ? 'Identificador curto e único.' : 'Gerada a partir do nome. Você pode mudar.'}
            placeholder={labels.keyPlaceholder}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', letterSpacing: '0.06em' } }}
            {...form.getInputProps('key')}
            onChange={(event) => handleKeyChange(event.currentTarget.value)}
          />

          <Group justify="flex-end" gap="sm" mt="sm">
            <Button variant="default" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving} disabled={processingLogo}>
              {editing ? 'Salvar' : labels.createAction}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
