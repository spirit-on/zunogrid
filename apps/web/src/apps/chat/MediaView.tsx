import { ActionIcon, Collapse, Loader, Modal, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconDownload, IconFile, IconFileTypePdf, IconPhotoOff } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { formatBytes, type ChatAttachment } from '@smarthub/shared';
import { errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { AudioPlayer } from './AudioPlayer';
import { mediaUrl } from './media';
import classes from './chat.module.css';

function useMediaUrl(conversationId: string, seq: number, index: number, enabled = true, load?: () => Promise<string>) {
  const { token } = useSession();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    (load ? load() : mediaUrl(token, conversationId, seq, index)).then(
      (u) => alive && setUrl(u),
      (err) => alive && setError(errorMessage(err)),
    );
    return () => {
      alive = false;
    };
  }, [token, conversationId, seq, index, enabled]);
  return { url, error };
}

/** Uma mídia da mensagem: foto (toque abre grande), vídeo e áudio tocam ali, documento baixa. */
export function MediaView({
  conversationId,
  seq,
  index,
  attachment,
  load,
}: {
  conversationId: string;
  seq: number;
  index: number;
  attachment: ChatAttachment;
  /** Outro jeito de pegar o link (o Feed); sem isso, o da mensagem da conversa. */
  load?: () => Promise<string>;
}) {
  const { url, error } = useMediaUrl(conversationId, seq, index, attachment.kind === 'image' || attachment.kind === 'video', load);
  const [zoom, setZoom] = useState(false);
  const { token } = useSession();
  const [downloading, setDownloading] = useState(false);

  if (attachment.kind === 'file') {
    const pdf = attachment.mimeType === 'application/pdf';
    return (
      <button
        type="button"
        className={classes.fileCard}
        onClick={async () => {
          setDownloading(true);
          try {
            window.open(await mediaUrl(token, conversationId, seq, index), '_blank', 'noopener');
          } finally {
            setDownloading(false);
          }
        }}
      >
        {pdf ? <IconFileTypePdf size={28} color="var(--mantine-color-red-6)" /> : <IconFile size={28} color="var(--mantine-color-brand-6)" />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" fw={500} className={classes.ellipsis}>
            {attachment.name}
          </Text>
          <Text size="xs" c="dimmed">
            {formatBytes(attachment.size)}
          </Text>
        </div>
        {downloading ? <Loader size="xs" /> : <IconDownload size={18} />}
      </button>
    );
  }

  if (error) {
    return (
      <Text size="xs" c="dimmed" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <IconPhotoOff size={14} /> {error}
      </Text>
    );
  }

  const ratio = attachment.width && attachment.height ? `${attachment.width} / ${attachment.height}` : undefined;

  if (attachment.kind === 'image') {
    return (
      <>
        {url ? (
          <img src={url} alt={attachment.name} className={classes.image} style={{ aspectRatio: ratio }} loading="lazy" onClick={() => setZoom(true)} />
        ) : (
          <div className={classes.image} style={{ aspectRatio: ratio ?? '4 / 3', width: 240 }} />
        )}
        <Modal opened={zoom} onClose={() => setZoom(false)} fullScreen withCloseButton title={attachment.name} styles={{ body: { display: 'flex', justifyContent: 'center', alignItems: 'center', height: 'calc(100dvh - 70px)' } }}>
          {url && <img src={url} alt={attachment.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />}
          {url && (
            <ActionIcon component="a" href={url} target="_blank" rel="noopener" variant="filled" size="lg" style={{ position: 'absolute', right: 16, bottom: 16 }} aria-label="Abrir original">
              <IconDownload size={18} />
            </ActionIcon>
          )}
        </Modal>
      </>
    );
  }

  if (attachment.kind === 'video') {
    return url ? <video src={url} controls preload="metadata" playsInline className={classes.video} style={{ aspectRatio: ratio }} /> : <div className={classes.video} style={{ aspectRatio: ratio ?? '16 / 9' }} />;
  }

  return (
    <div style={{ width: 'min(100%, 340px)' }}>
      <AudioPlayer
        load={() => mediaUrl(token, conversationId, seq, index)}
        duration={attachment.duration}
        waveform={attachment.waveform}
        label={attachment.name.startsWith('voz-') ? 'mensagem de voz' : attachment.name}
      />
      {attachment.transcript && <Transcript text={attachment.transcript} />}
    </div>
  );
}

/** Transcrição feita pelo navegador de quem gravou: fechada até a pessoa pedir. */
function Transcript({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={classes.transcript}>
      <UnstyledButton onClick={() => setOpen((o) => !o)} aria-expanded={open} className={classes.transcriptToggle}>
        {open ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
        <Text size="xs" c="dimmed" fw={500}>
          {open ? 'Ocultar transcrição' : 'Ver transcrição'}
        </Text>
      </UnstyledButton>
      <Collapse expanded={open}>
        <Text size="sm" c="dimmed" pt={4}>
          {text}
        </Text>
        <Text size="10px" c="dimmed" pt={2} fs="italic">
          Transcrição automática, pode ter erros.
        </Text>
      </Collapse>
    </div>
  );
}
