import { ActionIcon, Alert, Badge, Button, Card, Center, CloseButton, Group, Loader, Menu, Popover, Progress, Stack, Text, Textarea, Tooltip } from '@mantine/core';
import { IconArrowLeft, IconDots, IconMoodPlus, IconPencil, IconPhoto, IconPin, IconPinnedOff, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { FEED_LIMITS, FEED_REACTIONS, type ChatPerson, type ChatSendAttachment, type FeedComment, type FeedPage as FeedPageData, type FeedPost } from '@smarthub/shared';
import { api, errorMessage, watchChat } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { MentionTextarea, mentionedEmails } from '../crm/mentions';
import { PersonAvatar } from './bits';
import { dayLabel, formatMessage, timeOf } from './format';
import { uploadOne } from './media';
import { MediaView } from './MediaView';
import { useChat } from './useChat';
import classes from './chat.module.css';

const when = (iso: string) => `${dayLabel(iso)}, ${timeOf(iso)}`;

/** Feed das Conversas (#/o/:org/conversas/feed): publicações da org toda. */
export function FeedPage() {
  const { org } = useOrg();
  const { token } = useSession();
  const chat = useChat();
  const me = chat.inbox?.me ?? '';
  const people: ChatPerson[] = useMemo(() => [...chat.people.values()].map((p) => ({ email: p.email, name: p.name })), [chat.people]);
  const [page, setPage] = useState<FeedPageData | null>(null);
  const [older, setOlder] = useState<FeedPost[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFirst = useCallback(async () => {
    try {
      const first = await api.getFeed(token, org.id, null);
      setPage(first);
      setBefore((b) => b ?? first.before);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, org.id]);

  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  // Ao vivo: qualquer mudança no feed troca a versão; recarrega a primeira página (as mais antigas ficam).
  useEffect(() => {
    let first = true;
    return watchChat(
      `chatf.${org.id}`,
      () => {
        if (first) {
          first = false;
          return;
        }
        void loadFirst();
      },
      () => undefined,
    );
  }, [org.id, loadFirst]);

  const loadMore = async () => {
    if (!before) return;
    setLoadingMore(true);
    try {
      const next = await api.getFeed(token, org.id, before);
      setOlder((list) => [...list, ...next.posts.filter((p) => !list.some((x) => x.id === p.id))]);
      setBefore(next.before);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const replace = (post: FeedPost) => {
    setPage((p) => (p ? { ...p, posts: p.posts.map((x) => (x.id === post.id ? post : x)), pinned: p.pinned.map((x) => (x.id === post.id ? post : x)) } : p));
    setOlder((list) => list.map((x) => (x.id === post.id ? post : x)));
  };
  const drop = (id: string) => {
    setPage((p) => (p ? { ...p, posts: p.posts.filter((x) => x.id !== id), pinned: p.pinned.filter((x) => x.id !== id) } : p));
    setOlder((list) => list.filter((x) => x.id !== id));
  };

  const seen = new Set<string>();
  const posts = [...(page?.posts ?? []), ...older].filter((p) => !seen.has(p.id) && seen.add(p.id));

  return (
    <div className={classes.room}>
      <header className={classes.roomHeader}>
        <ActionIcon component={Link} to={`/o/${org.key}/conversas`} variant="subtle" color="gray" hiddenFrom="md" className="touch-target" aria-label="Voltar às conversas">
          <IconArrowLeft size={20} />
        </ActionIcon>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text fw={700}>Feed</Text>
          <Text size="xs" c="dimmed">
            Novidades de toda a {org.name}
          </Text>
        </div>
      </header>
      <div className={`${classes.feed} soft-scroll`}>
        <Stack gap="md" className={classes.feedColumn}>
          <Composer people={people} onPosted={(post) => setPage((p) => (p ? { ...p, posts: [post, ...p.posts.filter((x) => x.id !== post.id)] } : p))} />
          {error && (
            <Alert color="red" variant="light">
              {error}
            </Alert>
          )}
          {!page ? (
            <Center py="xl">
              <Loader size="sm" />
            </Center>
          ) : (
            <>
              {page.pinned.map((post) => (
                <PostCard key={post.id} post={post} me={me} people={people} canModerate={page.canModerate} onChange={replace} onDelete={drop} />
              ))}
              {posts.map((post) => (
                <PostCard key={post.id} post={post} me={me} people={people} canModerate={page.canModerate} onChange={replace} onDelete={drop} />
              ))}
              {posts.length === 0 && page.pinned.length === 0 && (
                <Text c="dimmed" ta="center" py="lg">
                  Nada publicado ainda. Que tal a primeira novidade?
                </Text>
              )}
              {before && posts.length > 0 && (
                <Button variant="subtle" loading={loadingMore} onClick={() => void loadMore()}>
                  Ver publicações anteriores
                </Button>
              )}
            </>
          )}
        </Stack>
      </div>
    </div>
  );
}

interface Pending {
  id: string;
  file: File;
  preview: string;
  progress: number;
  result: ChatSendAttachment | null;
  error: string | null;
}

function Composer({ people, onPosted }: { people: ChatPerson[]; onPosted(post: FeedPost): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploading = files.some((f) => !f.result && !f.error);
  const ready = files.filter((f) => f.result);

  const add = (list: FileList | null) => {
    if (!list) return;
    const room = FEED_LIMITS.media - files.length;
    for (const file of [...list].slice(0, room)) {
      if (!/^(image|video)\//.test(file.type)) {
        setError(`${file.name}: só fotos e vídeos.`);
        continue;
      }
      const id = crypto.randomUUID();
      const item: Pending = { id, file, preview: URL.createObjectURL(file), progress: 0, result: null, error: null };
      setFiles((f) => [...f, item]);
      void uploadOne(token, '', file, (progress) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, progress } : x))), {}, (request) => api.startFeedUpload(token, org.id, request)).then(
        (result) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, result, progress: 1 } : x))),
        (err) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, error: errorMessage(err) } : x))),
      );
    }
  };

  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      const post = await api.createFeedPost(token, org.id, { text, mentions: mentionedEmails(text, people), media: ready.map((f) => f.result!) });
      onPosted(post);
      setText('');
      files.forEach((f) => URL.revokeObjectURL(f.preview));
      setFiles([]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card withBorder radius="sm" padding="sm">
      <Stack gap="xs">
        <MentionTextarea
          aria-label="Nova publicação"
          placeholder="Compartilhe uma novidade com a organização… (@ para mencionar)"
          autosize
          minRows={2}
          maxRows={12}
          maxLength={FEED_LIMITS.text}
          people={people}
          value={text}
          onChange={setText}
        />
        {files.length > 0 && (
          <div className={classes.feedThumbs}>
            {files.map((f) => (
              <div key={f.id} className={classes.feedThumb}>
                {f.file.type.startsWith('video/') ? <video src={f.preview} muted /> : <img src={f.preview} alt={f.file.name} />}
                <CloseButton
                  size="sm"
                  className={classes.feedThumbRemove}
                  aria-label={`Tirar ${f.file.name}`}
                  onClick={() => {
                    URL.revokeObjectURL(f.preview);
                    setFiles((list) => list.filter((x) => x.id !== f.id));
                  }}
                />
                {!f.result && !f.error && <Progress value={f.progress * 100} size="xs" radius={0} className={classes.feedThumbProgress} />}
                {f.error && (
                  <Text size="xs" c="red" className={classes.feedThumbProgress}>
                    Falhou
                  </Text>
                )}
              </div>
            ))}
          </div>
        )}
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="space-between">
          <Tooltip label="Fotos ou vídeos">
            <ActionIcon variant="subtle" color="gray" size={40} onClick={() => input.current?.click()} disabled={files.length >= FEED_LIMITS.media} aria-label="Adicionar fotos ou vídeos">
              <IconPhoto size={20} />
            </ActionIcon>
          </Tooltip>
          <input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => (add(e.currentTarget.files), (e.currentTarget.value = ''))} />
          <Button onClick={() => void publish()} loading={busy} disabled={uploading || (!text.trim() && ready.length === 0)}>
            Publicar
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

function PostCard({
  post,
  me,
  people,
  canModerate,
  onChange,
  onDelete,
}: {
  post: FeedPost;
  me: string;
  people: ChatPerson[];
  canModerate: boolean;
  onChange(post: FeedPost): void;
  onDelete(id: string): void;
}) {
  const { token } = useSession();
  const chat = useChat();
  const [editing, setEditing] = useState<string | null>(null);
  const [allComments, setAllComments] = useState<FeedComment[] | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const comments = allComments ?? post.comments;
  const react = (emoji: string) => void run(async () => onChange(await api.reactFeedPost(token, post.id, emoji)));

  return (
    <Card withBorder radius="sm" padding="sm">
      <Stack gap="sm">
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <PersonAvatar email={post.author} name={post.authorName} person={chat.people.get(post.author)} size={40} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <Group gap={6}>
              <Text fw={700} size="sm">
                {post.authorName}
              </Text>
              {post.pinned && (
                <Badge size="xs" variant="light" leftSection={<IconPin size={10} />}>
                  Fixado
                </Badge>
              )}
            </Group>
            <Text size="xs" c="dimmed">
              {when(post.createdAt)}
              {post.editedAt ? ' · editado' : ''}
            </Text>
          </div>
          {(post.canEdit || post.canDelete || canModerate) && (
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Ações da publicação">
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {post.canEdit && (
                  <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => setEditing(post.text)}>
                    Editar
                  </Menu.Item>
                )}
                {canModerate && (
                  <Menu.Item leftSection={post.pinned ? <IconPinnedOff size={16} /> : <IconPin size={16} />} onClick={() => void run(async () => onChange(await api.pinFeedPost(token, post.id, !post.pinned)))}>
                    {post.pinned ? 'Desafixar' : 'Fixar no topo'}
                  </Menu.Item>
                )}
                {post.canDelete && (
                  <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => void run(async () => (await api.deleteFeedPost(token, post.id), onDelete(post.id)))}>
                    Apagar
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>

        {editing !== null ? (
          <Stack gap="xs">
            <MentionTextarea aria-label="Editar publicação" autosize minRows={2} maxLength={FEED_LIMITS.text} people={people} value={editing} onChange={setEditing} />
            <Group gap="xs">
              <Button size="sm" loading={busy} onClick={() => void run(async () => (onChange(await api.updateFeedPost(token, post.id, editing, mentionedEmails(editing, people))), setEditing(null)))}>
                Salvar
              </Button>
              <Button size="sm" variant="default" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
            </Group>
          </Stack>
        ) : (
          post.text && <div className={classes.messageText}>{formatMessage(post.text, people, post.mentions, me)}</div>
        )}

        {post.media.length > 0 && (
          <div className={classes.mediaGrid}>
            {post.media.map((m, i) => (
              <MediaView key={i} conversationId={`feed:${post.id}`} seq={0} index={i} attachment={m} load={() => api.getFeedMediaUrl(token, post.id, i)} />
            ))}
          </div>
        )}

        <Group gap={6}>
          {Object.entries(post.reactions).map(([emoji, who]) => (
            <Tooltip key={emoji} label={who.map(chat.nameOf).join(', ')}>
              <button type="button" className={`${classes.reaction} ${who.includes(me) ? classes.reactionMine : ''}`} onClick={() => react(emoji)}>
                {emoji} <span style={{ fontSize: 12 }}>{who.length}</span>
              </button>
            </Tooltip>
          ))}
          <Popover position="top-start" withinPortal>
            <Popover.Target>
              <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Reagir">
                <IconMoodPlus size={18} />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown p={4}>
              <Group gap={2} wrap="nowrap">
                {FEED_REACTIONS.map((emoji) => (
                  <ActionIcon key={emoji} variant="subtle" size="lg" onClick={() => react(emoji)} aria-label={`Reagir com ${emoji}`}>
                    <span style={{ fontSize: 20 }}>{emoji}</span>
                  </ActionIcon>
                ))}
              </Group>
            </Popover.Dropdown>
          </Popover>
        </Group>

        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}

        <Stack gap={6} className={classes.feedComments}>
          {post.commentCount > comments.length && (
            <Button variant="subtle" size="compact-sm" w="fit-content" onClick={() => void run(async () => setAllComments(await api.getFeedComments(token, post.id)))}>
              Ver os {post.commentCount} comentários
            </Button>
          )}
          {comments.map((c) => (
            <Group key={c.id} gap="xs" wrap="nowrap" align="flex-start">
              <PersonAvatar email={c.author} name={c.authorName} person={chat.people.get(c.author)} size={28} dot={false} />
              <div className={classes.feedComment}>
                <Group gap={6} wrap="nowrap" justify="space-between">
                  <Text size="xs" fw={700}>
                    {c.authorName}{' '}
                    <Text span size="xs" c="dimmed" fw={400}>
                      {when(c.createdAt)}
                    </Text>
                  </Text>
                  {(c.author === me || canModerate) && (
                    <CloseButton
                      size="sm"
                      aria-label="Apagar comentário"
                      onClick={() =>
                        void run(async () => {
                          const next = await api.deleteFeedComment(token, c.id);
                          onChange(next);
                          setAllComments((list) => list?.filter((x) => x.id !== c.id) ?? null);
                        })
                      }
                    />
                  )}
                </Group>
                <Text size="sm" component="div">
                  {formatMessage(c.text, people, c.mentions, me)}
                </Text>
              </div>
            </Group>
          ))}
          <Group gap="xs" wrap="nowrap" align="flex-end">
            <Textarea
              style={{ flex: 1 }}
              aria-label="Comentar"
              placeholder="Comentar…"
              autosize
              minRows={1}
              maxRows={6}
              maxLength={FEED_LIMITS.comment}
              value={comment}
              onChange={(e) => setComment(e.currentTarget.value)}
            />
            <Button
              disabled={!comment.trim()}
              loading={busy}
              onClick={() =>
                void run(async () => {
                  const next = await api.addFeedComment(token, post.id, comment, mentionedEmails(comment, people));
                  onChange(next);
                  setAllComments(null);
                  setComment('');
                })
              }
            >
              Enviar
            </Button>
          </Group>
        </Stack>
      </Stack>
    </Card>
  );
}
