import { Badge, Button, Card, Group, Modal, MultiSelect, SegmentedControl, Select, Stack, Text, TextInput, Textarea, Tooltip, UnstyledButton } from '@mantine/core';
import { createContext, useContext, useState } from 'react';
import {
  PERF_FEEDBACK_KINDS,
  PERF_LIMITS,
  PERF_RATINGS,
  perfRating,
  type PerfFeedback,
  type PerfFeedbackKind,
  type PerfHome,
  type PerfPerson,
  type PerfRating,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { UserAvatar } from '../../components/UserAvatar';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import classes from './performance.module.css';

export interface PerfValue {
  home: PerfHome;
  reload(): Promise<void>;
  base: string;
}
export const PerfContext = createContext<PerfValue | null>(null);
export function usePerf(): PerfValue {
  const ctx = useContext(PerfContext);
  if (!ctx) throw new Error('usePerf fora do PerfLayout.');
  return ctx;
}

export const when = (iso: string) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso));
export const br = (iso: string) => iso.split('-').reverse().join('/');

export function RatingBadge({ value, size = 'md' }: { value: PerfRating | null | undefined; size?: 'sm' | 'md' | 'lg' }) {
  const r = perfRating(value);
  if (!r)
    return (
      <Badge size={size} variant="outline" color="gray">
        Sem conceito
      </Badge>
    );
  return (
    <Badge size={size} color={r.color} variant="filled">
      {r.label}
    </Badge>
  );
}

/** Os 4 conceitos como botões grandes (toque), com a descrição de cada um. */
export function RatingPicker({ value, onChange, disabled, label }: { value: PerfRating | null | undefined; onChange(v: PerfRating): void; disabled?: boolean; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={classes.ratings}>
      {PERF_RATINGS.map((r) => (
        <Tooltip key={r.value} label={r.description} multiline w={220}>
          <UnstyledButton
            role="radio"
            aria-checked={value === r.value}
            disabled={disabled}
            className={classes.rating}
            data-active={value === r.value || undefined}
            style={{ '--rating-color': `var(--mantine-color-${r.color}-6)` } as React.CSSProperties}
            onClick={() => onChange(r.value)}
          >
            {r.label}
          </UnstyledButton>
        </Tooltip>
      ))}
    </div>
  );
}

export function FeedbackCard({ f, onDelete, showPerson }: { f: PerfFeedback; onDelete?(): void; showPerson?: boolean }) {
  const kind = PERF_FEEDBACK_KINDS.find((k) => k.value === f.kind)!;
  return (
    <Card withBorder radius="sm" padding="sm" className={classes.feedback} style={{ '--kind-color': `var(--mantine-color-${kind.color}-6)` } as React.CSSProperties}>
      <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
        <Group gap="sm" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
          <UserAvatar email={f.kind === 'CLIENT' ? null : f.author} name={f.kind === 'CLIENT' ? f.clientName : f.authorName} size={36} />
          <div style={{ minWidth: 0 }}>
            <Group gap={6}>
              <Badge size="sm" color={kind.color} variant="light">
                {kind.emoji} {kind.label}
              </Badge>
              {f.visibility === 'PRIVATE' && (
                <Badge size="sm" variant="outline" color="gray">
                  Privado
                </Badge>
              )}
              {f.requestId && (
                <Badge size="sm" variant="outline">
                  Pedido
                </Badge>
              )}
            </Group>
            <Text size="sm" mt={6} style={{ whiteSpace: 'pre-wrap' }}>
              {f.text}
            </Text>
            <Text size="xs" c="dimmed" mt={4}>
              {f.kind === 'CLIENT' ? `${f.clientName}${f.clientCompany ? `, ${f.clientCompany}` : ''} (lançado por ${f.authorName})` : f.authorName}
              {showPerson ? ` → ${f.personName}` : ''} · {when(f.createdAt)}
            </Text>
          </div>
        </Group>
        {f.canDelete && onDelete && (
          <Button size="compact-sm" variant="subtle" color="red" onClick={onDelete}>
            Apagar
          </Button>
        )}
      </Group>
    </Card>
  );
}

/** Dar feedback (ou responder a um pedido, ou lançar um Client input). */
export function GiveFeedbackModal({
  people,
  meId,
  personId,
  requestId,
  question,
  onClose,
  onDone,
}: {
  people: PerfPerson[];
  meId: string | null;
  personId?: string;
  requestId?: string;
  question?: string;
  onClose(): void;
  onDone(f: PerfFeedback): void;
}) {
  const { org } = useOrg();
  const { token } = useSession();
  const { can } = useAppRole('desempenho');
  const [target, setTarget] = useState<string | null>(personId ?? null);
  const [kind, setKind] = useState<PerfFeedbackKind>('PRAISE');
  const [text, setText] = useState('');
  const [isPublic, setPublic] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientCompany, setClientCompany] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kinds = PERF_FEEDBACK_KINDS.filter((k) => (k.value !== 'CLIENT' || can('EDITOR')) && (!requestId || k.value !== 'CLIENT'));
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.givePerfFeedback(token, org.id, { personId: target!, kind, text, visibility: isPublic ? 'PUBLIC' : 'PRIVATE', clientName, clientCompany, requestId: requestId ?? null }));
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title={requestId ? 'Responder pedido de feedback' : 'Dar feedback'} radius="sm" centered size="lg">
      <Stack gap="sm">
        {question && (
          <Text size="sm" c="dimmed">
            Pergunta: {question}
          </Text>
        )}
        <Select label="Para quem" searchable disabled={!!personId} data={people.filter((p) => p.id !== meId).map((p) => ({ value: p.id, label: p.name }))} value={target} onChange={setTarget} />
        <SegmentedControl fullWidth data={kinds.map((k) => ({ value: k.value, label: `${k.emoji} ${k.label}` }))} value={kind} onChange={(v) => setKind(v as PerfFeedbackKind)} />
        {kind === 'CLIENT' && (
          <Group grow>
            <TextInput label="Cliente (quem disse)" value={clientName} onChange={(e) => setClientName(e.currentTarget.value)} maxLength={80} required />
            <TextInput label="Empresa" value={clientCompany} onChange={(e) => setClientCompany(e.currentTarget.value)} maxLength={80} />
          </Group>
        )}
        <Textarea
          label={kind === 'CLIENT' ? 'O que o cliente disse' : 'Feedback'}
          placeholder={kind === 'IMPROVE' ? 'Situação, o que aconteceu e o que pode mudar' : 'Seja específico: o que a pessoa fez e qual foi o impacto'}
          autosize
          minRows={4}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          maxLength={PERF_LIMITS.feedback}
        />
        {kind === 'IMPROVE' ? (
          <Text size="xs" c="dimmed">
            Ponto de melhoria é sempre privado: só a pessoa, os gestores dela e o Administrador veem.
          </Text>
        ) : (
          <SegmentedControl
            data={[
              { value: 'private', label: 'Privado (pessoa e gestores)' },
              { value: 'public', label: 'Público na ficha' },
            ]}
            value={isPublic ? 'public' : 'private'}
            onChange={(v) => setPublic(v === 'public')}
          />
        )}
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void send()} loading={busy} disabled={!target || !text.trim() || (kind === 'CLIENT' && !clientName.trim())}>
            Enviar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function RequestFeedbackModal({ people, meId, onClose, onDone }: { people: PerfPerson[]; meId: string | null; onClose(): void; onDone(): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [asked, setAsked] = useState<string[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.requestPerfFeedback(token, org.id, asked, question);
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title="Pedir feedback" radius="sm" centered size="lg">
      <Stack gap="sm">
        <MultiSelect
          label="Para quem"
          searchable
          maxValues={PERF_LIMITS.asked}
          data={people.filter((p) => p.id !== meId && p.email).map((p) => ({ value: p.id, label: p.name }))}
          value={asked}
          onChange={setAsked}
          description={`Até ${PERF_LIMITS.asked} pessoas. Elas recebem um aviso e respondem pelo Desempenho.`}
        />
        <Textarea label="Sobre o quê?" placeholder="ex.: Como fui na apresentação do projeto X? O que posso melhorar?" autosize minRows={3} value={question} onChange={(e) => setQuestion(e.currentTarget.value)} maxLength={PERF_LIMITS.question} />
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void send()} loading={busy} disabled={!asked.length}>
            Pedir
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
