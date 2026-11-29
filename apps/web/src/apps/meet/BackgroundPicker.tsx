import { Alert, FileButton, Stack, Text } from '@mantine/core';
import { IconBlur, IconCircleOff, IconPhotoPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { BACKGROUND_IMAGES, CUSTOM_ID, backgroundSupported, readCustomImage, saveCustomImage, type BackgroundChoice } from './background';
import classes from './meet.module.css';

const same = (a: BackgroundChoice, b: BackgroundChoice) => JSON.stringify(a) === JSON.stringify(b);

/** Escolha do fundo: nenhum, desfoque leve/forte, imagens prontas ou uma da pessoa (fica só no navegador). */
export function BackgroundPicker({ value, onChange, busy }: { value: BackgroundChoice; onChange: (choice: BackgroundChoice) => void; busy?: boolean }) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [custom, setCustom] = useState<string | null>(() => readCustomImage());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void backgroundSupported().then(setSupported);
  }, []);

  if (supported === false) {
    return (
      <Alert variant="light" color="gray">
        Este navegador não consegue trocar o fundo da câmera. No computador, use o Chrome, o Edge ou o Firefox atualizados.
      </Alert>
    );
  }

  const option = (choice: BackgroundChoice, label: string, content: React.ReactNode, image?: string) => (
    <button
      key={label}
      type="button"
      className={classes.bgOption}
      aria-pressed={same(value, choice)}
      aria-label={label}
      title={label}
      disabled={busy || supported === null}
      style={image ? { backgroundImage: `url("${image}")` } : undefined}
      onClick={() => onChange(choice)}
    >
      {content}
    </button>
  );

  return (
    <Stack gap="xs">
      <div className={classes.bgGrid}>
        {option(
          { kind: 'none' },
          'Sem fundo',
          <>
            <IconCircleOff size={20} aria-hidden />
            <span>Nenhum</span>
          </>,
        )}
        {option(
          { kind: 'blur', strength: 'light' },
          'Desfoque leve',
          <>
            <IconBlur size={20} aria-hidden />
            <span>Leve</span>
          </>,
        )}
        {option(
          { kind: 'blur', strength: 'strong' },
          'Desfoque forte',
          <>
            <IconBlur size={22} stroke={2.4} aria-hidden />
            <span>Forte</span>
          </>,
        )}
        {BACKGROUND_IMAGES.map((b) => option({ kind: 'image', id: b.id }, b.label, null, b.src))}
        {custom && option({ kind: 'image', id: CUSTOM_ID }, 'Minha imagem', null, custom)}
        <FileButton
          accept="image/png,image/jpeg,image/webp"
          onChange={async (file) => {
            if (!file) return;
            setError(null);
            try {
              const url = await saveCustomImage(file);
              setCustom(url);
              onChange({ kind: 'image', id: CUSTOM_ID });
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Não deu para usar esta imagem.');
            }
          }}
        >
          {(props) => (
            <button type="button" className={classes.bgOption} {...props} aria-label="Usar uma imagem minha" disabled={busy}>
              <IconPhotoPlus size={20} aria-hidden />
              <span>Minha</span>
            </button>
          )}
        </FileButton>
      </div>
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        O fundo é feito no seu aparelho; a imagem que você escolher não sai dele.
      </Text>
    </Stack>
  );
}
