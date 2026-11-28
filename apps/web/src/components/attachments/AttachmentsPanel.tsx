import { ActionIcon, Alert, Button, FileButton, Group, Loader, Stack, Text, UnstyledButton } from '@mantine/core';
import {
  IconFile,
  IconFileSpreadsheet,
  IconFileText,
  IconFileTypePdf,
  IconFileZip,
  IconMusic,
  IconPaperclip,
  IconPhoto,
  IconTrash,
} from '@tabler/icons-react';
import { useState, type DragEvent } from 'react';
import {
  ATTACHMENT_EXTENSIONS,
  ATTACHMENT_MAX_BYTES,
  attachmentExtension,
  formatBytes,
  isAllowedAttachment,
  type AttachmentInfo,
  type AttachmentOwner,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { readBase64, saveToDevice } from './files';
import classes from './AttachmentsPanel.module.css';

const ACCEPT = ATTACHMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',');
const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function FileIcon({ name }: { name: string }) {
  const ext = attachmentExtension(name);
  const props = { size: 22, stroke: 1.6 };
  if (ext === 'pdf') return <IconFileTypePdf {...props} color="var(--mantine-color-red-6)" />;
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'].includes(ext)) return <IconPhoto {...props} color="var(--mantine-color-teal-6)" />;
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return <IconFileSpreadsheet {...props} color="var(--mantine-color-green-7)" />;
  if (['doc', 'docx', 'odt', 'txt', 'md', 'rtf'].includes(ext)) return <IconFileText {...props} color="var(--mantine-color-blue-6)" />;
  if (ext === 'zip') return <IconFileZip {...props} color="var(--mantine-color-yellow-7)" />;
  if (['mp3', 'm4a', 'ogg', 'opus'].includes(ext)) return <IconMusic {...props} color="var(--mantine-color-grape-6)" />;
  return <IconFile {...props} />;
}

export interface AttachmentsPanelProps {
  owner: AttachmentOwner;
  recordId: string;
  items: AttachmentInfo[];
  onChange(items: AttachmentInfo[]): void;
  /** Quem gerencia a org exclui qualquer anexo; os demais, só os que enviaram. */
  /** Exclui o anexo de qualquer pessoa (administrador do app). */
  canManage: boolean;
  /** Envia e exclui os próprios (Editor ou mais); sem isso, só baixa. */
  canEdit?: boolean;
}

/** Lista de anexos com envio (arrastar ou escolher), download e exclusão. Arquivos de até 10 MB, guardados no Cloud Storage. */
export function AttachmentsPanel({ owner, recordId, items, onChange, canManage, canEdit = true }: AttachmentsPanelProps) {
  const { token, user } = useSession();
  const [uploading, setUploading] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);

  const upload = async (files: File[]) => {
    const problems: string[] = [];
    const ok = files.filter((file) => {
      if (!isAllowedAttachment(file.name)) problems.push(`${file.name}: tipo de arquivo não aceito.`);
      else if (file.size > ATTACHMENT_MAX_BYTES) problems.push(`${file.name}: passa de ${formatBytes(ATTACHMENT_MAX_BYTES)}.`);
      else if (file.size === 0) problems.push(`${file.name}: arquivo vazio.`);
      else return true;
      return false;
    });
    setErrors(problems);
    let current = items;
    // Um de cada vez: vários arquivos grandes ao mesmo tempo pesam na Function e na conexão do celular.
    for (const file of ok) {
      setUploading((list) => [...list, file.name]);
      try {
        const data = await readBase64(file);
        const info = await api.uploadAttachment(token, { owner, recordId, name: file.name, mimeType: file.type, data });
        current = [info, ...current];
        onChange(current);
      } catch (err) {
        setErrors((list) => [...list, `${file.name}: ${errorMessage(err)}`]);
      } finally {
        setUploading((list) => list.filter((n) => n !== file.name));
      }
    }
  };

  const download = async (item: AttachmentInfo) => {
    setBusyId(item.id);
    try {
      const file = await api.downloadAttachment(token, item.id);
      await saveToDevice(file.name, file.mimeType, file.data);
    } catch (err) {
      setErrors([errorMessage(err)]);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (item: AttachmentInfo) => {
    setBusyId(item.id);
    try {
      await api.deleteAttachment(token, item.id);
      onChange(items.filter((i) => i.id !== item.id));
      setConfirmId(null);
    } catch (err) {
      setErrors([errorMessage(err)]);
    } finally {
      setBusyId(null);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length) void upload([...event.dataTransfer.files]);
  };

  return (
    <Stack gap="sm">
      {canEdit && (
        <div
          className={classes.drop}
          data-dragging={dragging || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <IconPaperclip size={22} aria-hidden="true" />
          <Text size="sm" c="dimmed" ta="center" visibleFrom="sm">
            Arraste arquivos para cá ou
          </Text>
          <FileButton onChange={(files) => void upload(files)} accept={ACCEPT} multiple>
            {(props) => (
              <Button {...props} variant="light">
                Escolher arquivos
              </Button>
            )}
          </FileButton>
          <Text size="xs" c="dimmed" ta="center">
            PDF, imagens, documentos, planilhas e zip, até {formatBytes(ATTACHMENT_MAX_BYTES)} cada.
          </Text>
        </div>
      )}

      {errors.map((message) => (
        <Alert key={message} color="red" variant="light" p="xs" withCloseButton onClose={() => setErrors((l) => l.filter((m) => m !== message))}>
          {message}
        </Alert>
      ))}

      {uploading.map((name) => (
        <Group key={name} gap="sm" className={classes.item} wrap="nowrap">
          <Loader size={20} />
          <Text size="sm" truncate style={{ flex: 1 }}>
            Enviando {name}…
          </Text>
        </Group>
      ))}

      {items.length === 0 && uploading.length === 0 && (
        <Text size="sm" c="dimmed" ta="center" py="sm">
          Nenhum anexo ainda.
        </Text>
      )}

      {items.map((item) => {
        const mayDelete = canManage || (canEdit && item.uploadedBy === user.email);
        return (
          <Stack key={item.id} gap={4} className={classes.item}>
            <Group gap="sm" wrap="nowrap">
              <UnstyledButton
                className={classes.file}
                onClick={() => void download(item)}
                aria-label={`Baixar ${item.name}`}
                disabled={busyId === item.id}
              >
                {busyId === item.id ? <Loader size={22} /> : <FileIcon name={item.name} />}
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={500} truncate>
                    {item.name}
                  </Text>
                  <Text size="xs" c="dimmed" truncate>
                    {formatBytes(item.size)} · {item.uploadedByName} · {dateFormat.format(new Date(item.uploadedAt))}
                  </Text>
                </div>
              </UnstyledButton>
              {mayDelete && confirmId !== item.id && (
                <ActionIcon variant="subtle" color="red" size={42} aria-label={`Excluir ${item.name}`} onClick={() => setConfirmId(item.id)}>
                  <IconTrash size={18} />
                </ActionIcon>
              )}
            </Group>
            {confirmId === item.id && (
              <Group gap="xs" justify="flex-end">
                <Text size="xs" c="dimmed" style={{ flex: 1 }}>
                  O arquivo é apagado de vez.
                </Text>
                <Button variant="default" onClick={() => setConfirmId(null)}>
                  Cancelar
                </Button>
                <Button color="red" onClick={() => void remove(item)} loading={busyId === item.id}>
                  Excluir
                </Button>
              </Group>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}
