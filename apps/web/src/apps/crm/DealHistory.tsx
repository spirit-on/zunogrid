import { ActionIcon, Alert, Button, Group, Stack, Text } from '@mantine/core';
import {
  IconArrowBackUp,
  IconArrowRight,
  IconCircleCheck,
  IconForms,
  IconCheck,
  IconNote,
  IconPaperclip,
  IconSparkles,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { CRM_LIMITS, type Deal, type DealHistoryKind } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useAppRole } from '../../orgs/useAppRole';
import { useCrm } from './CrmLayout';
import { MentionTextarea, mentionedEmails, renderMentions } from './mentions';
import classes from './crm.module.css';

const ICONS: Record<DealHistoryKind, ReactNode> = {
  CREATED: <IconSparkles size={16} />,
  NOTE: <IconNote size={16} />,
  STAGE: <IconArrowRight size={16} />,
  WON: <IconCheck size={16} color="var(--mantine-color-teal-6)" />,
  LOST: <IconX size={16} color="var(--mantine-color-red-6)" />,
  REOPENED: <IconArrowBackUp size={16} />,
  ATTACHMENT: <IconPaperclip size={16} />,
  TASK: <IconCircleCheck size={16} color="var(--mantine-color-teal-6)" />,
  FORM: <IconForms size={16} />,
};

const full = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });
function when(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 60 * 24) return `há ${Math.floor(minutes / 60)} h`;
  return full.format(new Date(iso));
}

/** Notas e eventos da oportunidade, do mais novo para o mais antigo. */
export function DealHistory({ deal, onChange }: { deal: Deal; onChange(deal: Deal): void }) {
  const { token, user } = useSession();
  const crm = useAppRole('crm');
  const canEdit = crm.can('EDITOR');
  const { board } = useCrm();
  const people = board.people;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const entry = await api.addDealNote(token, deal.id, text, mentionedEmails(text, people));
      onChange({ ...deal, history: [entry, ...deal.history] });
      setText('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entryId: string) => {
    setError(null);
    try {
      await api.deleteDealNote(token, deal.id, entryId);
      onChange({ ...deal, history: deal.history.filter((h) => h.id !== entryId) });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Stack gap="md">
      {canEdit && (
      <Stack gap="xs">
        <MentionTextarea
          aria-label="Nova nota"
          placeholder="Escreva uma nota… Use @ para avisar alguém por e-mail."
          autosize
          minRows={2}
          maxRows={10}
          maxLength={CRM_LIMITS.note}
          people={people}
          value={text}
          onChange={setText}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) void add();
          }}
        />
        <Group justify="flex-end">
          <Button onClick={add} loading={busy} disabled={!text.trim()}>
            Adicionar nota
          </Button>
        </Group>
        {error && (
          <Alert color="red" variant="light" p="xs">
            {error}
          </Alert>
        )}
      </Stack>
      )}

      <div className={classes.timeline}>
        {deal.history.map((entry) => {
          const mayDelete = entry.kind === 'NOTE' && (crm.can('ADMIN') || (canEdit && entry.authorEmail === user.email));
          return (
            <div key={entry.id} className={classes.event}>
              <div className={classes.eventIcon}>{ICONS[entry.kind] ?? <IconNote size={16} />}</div>
              <Stack gap={4} style={{ minWidth: 0 }}>
                <Group gap={6} justify="space-between" wrap="nowrap">
                  <Text size="sm" truncate>
                    <b>{entry.authorName}</b>{' '}
                    <Text span size="xs" c="dimmed" title={full.format(new Date(entry.createdAt))}>
                      · {when(entry.createdAt)}
                    </Text>
                  </Text>
                  {mayDelete && (
                    <ActionIcon variant="subtle" color="gray" size={32} className="touch-target" aria-label="Apagar nota" onClick={() => void remove(entry.id)}>
                      <IconTrash size={15} />
                    </ActionIcon>
                  )}
                </Group>
                {entry.kind === 'NOTE' ? (
                  <Text size="sm" className={classes.note}>
                    {renderMentions(entry.text, people)}
                  </Text>
                ) : (
                  <Text size="sm" c="dimmed">
                    {entry.text}
                  </Text>
                )}
              </Stack>
            </div>
          );
        })}
      </div>
    </Stack>
  );
}
