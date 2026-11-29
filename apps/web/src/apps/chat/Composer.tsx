import { ActionIcon, CloseButton, Group, Loader, Paper, Popover, Progress, Text, Textarea, Tooltip, UnstyledButton } from '@mantine/core';
import { IconMicrophone, IconMoodSmile, IconPaperclip, IconSend2, IconTrash } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { CHAT_LIMITS, type ChatMessage, type ChatSendAttachment, type ChatSendInput } from '@smarthub/shared';
import { errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EMOJIS, PersonAvatar } from './bits';
import { formatDuration, mentionedEmails } from './format';
import { uploadOne } from './media';
import type { PersonView } from './useChat';
import { canRecord, startRecording, type Recording } from './voice';
import classes from './chat.module.css';

interface Pending {
  id: string;
  name: string;
  progress: number;
  error: string | null;
  result: ChatSendAttachment | null;
}

interface Props {
  conversationId: string;
  placeholder: string;
  people: PersonView[];
  me: string;
  replyTo: ChatMessage | null;
  onCancelReply(): void;
  onSend(input: ChatSendInput): Promise<void>;
}

/** Gravação de voz: no máximo 2 min (para e envia sozinha). */
const VOICE_MAX_S = CHAT_LIMITS.voiceSeconds;

const draftKey = (id: string) => `smarthub.chat.draft.${id}`;
const readDraft = (id: string) => {
  try {
    return sessionStorage.getItem(draftKey(id)) ?? '';
  } catch {
    return '';
  }
};

/** Campo de mensagem: texto (Enter envia no computador), @menções, emoji, anexos com progresso e mensagem de voz. */
export function Composer({ conversationId, placeholder, people, me, replyTo, onCancelReply, onSend }: Props) {
  const { token } = useSession();
  const [text, setText] = useState(() => readDraft(conversationId));
  const [pending, setPending] = useState<Pending[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [elapsed, setElapsed] = useState(0);
  /** Áudio gravado subindo/enviando (fração do envio). */
  const [voiceSending, setVoiceSending] = useState<number | null>(null);
  const [liveText, setLiveText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      if (text) sessionStorage.setItem(draftKey(conversationId), text);
      else sessionStorage.removeItem(draftKey(conversationId));
    } catch {
      // sem armazenamento: o rascunho só some ao trocar de conversa
    }
  }, [text, conversationId]);

  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setElapsed((Date.now() - recording.startedAt) / 1000), 250);
    return () => clearInterval(timer);
  }, [recording]);

  const others = people.filter((p) => p.email !== me);
  const mentionOptions = mention ? others.filter((p) => p.name.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 6) : [];

  const updateMention = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const match = /(^|\s)@([\p{L}\d ]{0,30})$/u.exec(before);
    if (match && !match[2]!.includes('  ')) setMention({ query: match[2]!, start: caret - match[2]!.length - 1 });
    else setMention(null);
  };

  const pickMention = (p: PersonView) => {
    if (!mention) return;
    const caret = input.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + p.name.length + 2;
      input.current?.focus();
      input.current?.setSelectionRange(pos, pos);
    });
  };

  const insert = (value: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + value + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + value.length, start + value.length);
    });
  };

  const upload = (files: File[], extra: { duration?: number } = {}) => {
    const room = CHAT_LIMITS.attachments - pending.length;
    if (files.length > room) setError(`Até ${CHAT_LIMITS.attachments} arquivos por mensagem.`);
    for (const file of files.slice(0, Math.max(0, room))) {
      const id = crypto.randomUUID();
      setPending((prev) => [...prev, { id, name: file.name, progress: 0, error: null, result: null }]);
      const patch = (p: Partial<Pending>) => setPending((prev) => prev.map((x) => (x.id === id ? { ...x, ...p } : x)));
      uploadOne(token, conversationId, file, (progress) => patch({ progress }), extra).then(
        (result) => patch({ result, progress: 1 }),
        (err) => patch({ error: errorMessage(err) }),
      );
    }
  };

  const uploading = pending.some((p) => !p.result && !p.error);
  const ready = pending.filter((p) => p.result);
  const canSend = !sending && !uploading && (text.trim().length > 0 || ready.length > 0);

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      await onSend({ text, replyTo: replyTo?.seq ?? null, attachments: ready.map((p) => p.result!), mentions: mentionedEmails(text, others) });
      setText('');
      setPending([]);
      onCancelReply();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };

  const startVoice = async () => {
    setError(null);
    try {
      setElapsed(0);
      setLiveText('');
      setRecording(await startRecording(setLiveText));
    } catch {
      setError('Não deu para usar o microfone. Libere o acesso nas configurações do navegador.');
    }
  };

  // Parar = enviar (como nos apps de mensagem). Se o envio falhar depois de subir, o áudio fica anexado para tentar de novo.
  const stopVoice = async (keep: boolean) => {
    const current = recording;
    setRecording(null);
    if (!current) return;
    if (!keep) {
      setLiveText('');
      return current.cancel();
    }
    setVoiceSending(0);
    const result = await current.stop();
    setLiveText('');
    if (!result || result.duration < 0.5) return setVoiceSending(null);
    setVoiceSending(0);
    setError(null);
    let attachment: ChatSendAttachment | null = null;
    try {
      attachment = await uploadOne(token, conversationId, result.file, setVoiceSending, { duration: result.duration, transcript: result.transcript || undefined });
      await onSend({ text: '', replyTo: replyTo?.seq ?? null, attachments: [attachment], mentions: [] });
      onCancelReply();
    } catch (err) {
      setError(`O áudio não foi enviado: ${errorMessage(err)}`);
      if (attachment) {
        const ready = attachment;
        setPending((prev) => [...prev, { id: crypto.randomUUID(), name: result.file.name, progress: 1, error: null, result: ready }]);
      }
    } finally {
      setVoiceSending(null);
    }
  };

  // Gravação longa demais: para e envia sozinha.
  useEffect(() => {
    if (recording && elapsed >= VOICE_MAX_S) void stopVoice(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, elapsed]);

  return (
    <div className={classes.composer}>
      {replyTo && (
        <Group gap="xs" wrap="nowrap" mb={6}>
          <div className={classes.quote} style={{ margin: 0, flex: 1, minWidth: 0 }}>
            <Text size="xs" fw={600}>
              Respondendo a {replyTo.authorName}
            </Text>
            <Text size="xs" c="dimmed" lineClamp={1}>
              {replyTo.text || '📎 Anexo'}
            </Text>
          </div>
          <CloseButton onClick={onCancelReply} aria-label="Cancelar resposta" className="touch-target" />
        </Group>
      )}
      {pending.length > 0 && (
        <div className={classes.chips}>
          {pending.map((p) => (
            <Paper key={p.id} withBorder radius="xs" px="xs" py={4} style={{ width: 180 }}>
              <Group gap={4} wrap="nowrap" justify="space-between">
                <Text size="xs" className={classes.ellipsis}>
                  {p.name}
                </Text>
                <CloseButton size="sm" onClick={() => setPending((prev) => prev.filter((x) => x.id !== p.id))} aria-label={`Tirar ${p.name}`} />
              </Group>
              {p.error ? (
                <Text size="10px" c="red" lineClamp={2}>
                  {p.error}
                </Text>
              ) : (
                <Progress value={p.progress * 100} size="xs" mt={4} color={p.result ? 'green' : 'brand'} />
              )}
            </Paper>
          ))}
        </div>
      )}
      {recording || voiceSending !== null ? (
        <div className={classes.composerBox} style={{ alignItems: 'center', padding: '4px 4px 4px 8px' }}>
          {voiceSending !== null ? (
            <>
              <Loader size={16} />
              <Text size="sm" style={{ flex: 1 }} c="dimmed">
                Enviando áudio… {Math.round(voiceSending * 100)}%
              </Text>
            </>
          ) : (
            <>
              <Tooltip label="Descartar">
                <ActionIcon variant="subtle" color="red" size={40} onClick={() => void stopVoice(false)} aria-label="Descartar gravação">
                  <IconTrash size={20} />
                </ActionIcon>
              </Tooltip>
              <span className={classes.recDot} aria-hidden />
              <Text size="sm" style={{ flex: 'none', fontVariantNumeric: 'tabular-nums' }} c={VOICE_MAX_S - elapsed <= 10 ? 'red' : undefined}>
                {formatDuration(Math.min(elapsed, VOICE_MAX_S))}
                <Text span size="xs" c="dimmed">
                  {' / '}
                  {formatDuration(VOICE_MAX_S)}
                </Text>
              </Text>
              <Text size="xs" c="dimmed" className={classes.liveText} component="div">
                <span>{liveText || (recording?.transcribing ? 'Fale… o texto aparece aqui' : 'gravando')}</span>
              </Text>
              <Tooltip label="Enviar áudio">
                <ActionIcon variant="filled" size={40} onClick={() => void stopVoice(true)} aria-label="Parar e enviar o áudio">
                  <IconSend2 size={18} />
                </ActionIcon>
              </Tooltip>
            </>
          )}
        </div>
      ) : (
        <Popover opened={mentionOptions.length > 0} position="top-start" width={260} shadow="md" trapFocus={false} returnFocus={false}>
          <Popover.Target>
            <div className={classes.composerBox}>
              <Tooltip label="Anexar arquivo">
                <ActionIcon variant="subtle" color="gray" size={40} onClick={() => fileInput.current?.click()} aria-label="Anexar arquivo">
                  <IconPaperclip size={20} />
                </ActionIcon>
              </Tooltip>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  upload([...(e.currentTarget.files ?? [])]);
                  e.currentTarget.value = '';
                }}
              />
              <Textarea
                ref={input}
                className={classes.composerInput}
                placeholder={placeholder}
                value={text}
                autosize
                minRows={1}
                maxRows={8}
                maxLength={CHAT_LIMITS.text}
                aria-label="Mensagem"
                onChange={(e) => {
                  setText(e.currentTarget.value);
                  updateMention(e.currentTarget.value, e.currentTarget.selectionStart);
                }}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files];
                  if (files.length) {
                    e.preventDefault();
                    upload(files);
                  }
                }}
                onKeyDown={(e) => {
                  if (mentionOptions.length && (e.key === 'Enter' || e.key === 'Tab')) {
                    e.preventDefault();
                    pickMention(mentionOptions[0]!);
                    return;
                  }
                  if (e.key === 'Escape') setMention(null);
                  if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <Popover opened={emojiOpen} onChange={setEmojiOpen} position="top-end" width={300} shadow="md">
                <Popover.Target>
                  <ActionIcon variant="subtle" color="gray" size={40} onClick={() => setEmojiOpen((o) => !o)} aria-label="Emoji">
                    <IconMoodSmile size={20} />
                  </ActionIcon>
                </Popover.Target>
                <Popover.Dropdown p={6}>
                  <div className={classes.emojiGrid}>
                    {EMOJIS.map((emoji) => (
                      <UnstyledButton key={emoji} className={classes.emoji} onClick={() => insert(emoji)} aria-label={emoji}>
                        {emoji}
                      </UnstyledButton>
                    ))}
                  </div>
                </Popover.Dropdown>
              </Popover>
              {!text.trim() && !ready.length && canRecord() ? (
                <Tooltip label="Gravar mensagem de voz">
                  <ActionIcon variant="subtle" color="gray" size={40} onClick={() => void startVoice()} aria-label="Gravar mensagem de voz">
                    <IconMicrophone size={20} />
                  </ActionIcon>
                </Tooltip>
              ) : (
                <ActionIcon variant="filled" size={40} onClick={() => void send()} disabled={!canSend} loading={sending} aria-label="Enviar">
                  <IconSend2 size={18} />
                </ActionIcon>
              )}
            </div>
          </Popover.Target>
          <Popover.Dropdown p={4}>
            {mentionOptions.map((p) => (
              <UnstyledButton
                key={p.email}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickMention(p)}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '6px 8px', minHeight: 40 }}
              >
                <PersonAvatar email={p.email} name={p.name} person={p} size={26} />
                <Text size="sm">{p.name}</Text>
              </UnstyledButton>
            ))}
          </Popover.Dropdown>
        </Popover>
      )}
      {error && (
        <Text c="red" size="xs" mt={4}>
          {error}
        </Text>
      )}
    </div>
  );
}
