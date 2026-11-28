import { Alert, Button, CheckIcon, ColorSwatch, Drawer, FileButton, Group, SegmentedControl, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconPhoto, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { FORM_COLORS, type FormTheme } from '@smarthub/shared';
import { FormCover } from './FormChrome';
import { COLOR_LABELS, prepareCover } from './theme';
import classes from './forms.module.css';

/** Painel "Tema" do editor: capa, cor de destaque e fundo. As mudanças entram no formulário e vão ao salvar. */
export function ThemeDrawer({
  opened,
  onClose,
  theme,
  cover,
  onTheme,
  onCover,
}: {
  opened: boolean;
  onClose(): void;
  theme: FormTheme;
  cover: string | null;
  onTheme(theme: FormTheme): void;
  onCover(cover: string | null): void;
}) {
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size={360}
      title={<Text fw={600}>Tema</Text>}
      radius="sm"
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="xl">
        <CoverPicker cover={cover} onCover={onCover} />

        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Cor
          </Text>
          <Group gap={6}>
            {FORM_COLORS.map((color) => (
              <UnstyledButton
                key={color}
                className={classes.swatch}
                aria-label={COLOR_LABELS[color]}
                aria-pressed={theme.color === color}
                title={COLOR_LABELS[color]}
                onClick={() => onTheme({ ...theme, color })}
              >
                <ColorSwatch color={`var(--mantine-color-${color}-6)`} size={32} radius="xs">
                  {theme.color === color && <CheckIcon size={12} color="#fff" />}
                </ColorSwatch>
              </UnstyledButton>
            ))}
          </Group>
          <Text size="xs" c="dimmed">
            Botões, opções marcadas e a faixa no topo do formulário.
          </Text>
        </Stack>

        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Fundo
          </Text>
          <SegmentedControl
            fullWidth
            value={theme.background}
            onChange={(v) => onTheme({ ...theme, background: v as FormTheme['background'] })}
            data={[
              { value: 'neutral', label: 'Neutro' },
              { value: 'tint', label: 'Na cor do tema' },
            ]}
          />
        </Stack>
      </Stack>
    </Drawer>
  );
}

/** Capa: a imagem é recortada em 4:1 e reduzida no navegador (fica guardada junto do formulário). */
export function CoverPicker({ cover, onCover }: { cover: string | null; onCover(cover: string | null): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onCover(await prepareCover(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível usar esta imagem.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="xs">
      <Text size="sm" fw={600}>
        Capa
      </Text>
      {cover ? <FormCover src={cover} /> : <div className={classes.coverEmpty}>Sem capa</div>}
      <Group gap="xs">
        <FileButton accept="image/png,image/jpeg,image/webp" onChange={(f) => void pick(f)}>
          {(props) => (
            <Button {...props} variant="default" leftSection={<IconPhoto size={16} />} loading={busy}>
              {cover ? 'Trocar imagem' : 'Escolher imagem'}
            </Button>
          )}
        </FileButton>
        {cover && (
          <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => onCover(null)}>
            Tirar
          </Button>
        )}
      </Group>
      <Text size="xs" c="dimmed">
        Imagem larga (formato 4:1, como 1600 × 400). O que passar disso é cortado no centro.
      </Text>
      {error && (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      )}
    </Stack>
  );
}
