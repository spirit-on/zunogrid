import { ActionIcon, Alert, Anchor, Badge, Button, Card, Center, CloseButton, Group, Loader, Menu, Popover, Progress, SegmentedControl, Stack, Text, Tooltip } from '@mantine/core';
import { IconArrowLeft, IconBrandYoutube, IconDots, IconMessageCircle, IconMoodPlus, IconPencil, IconPhoto, IconPin, IconPinnedOff, IconThumbUp, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { FEED_ALL, FEED_LIMITS, FEED_REACTIONS, youtubeIds, type ChatPerson, type FeedKudos, type ChatSendAttachment, type FeedComment, type FeedPage as FeedPageData, type FeedPost } from '@smarthub/shared';
import { api, errorMessage, watchChat } from '../../api';
import { useSession } from '../../auth/useAuth';
import { ProfileCard } from '../../components/profile/ProfileCard';
import { UserAvatar } from '../../components/UserAvatar';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { MentionTextarea, mentionedEmails } from '../crm/mentions';
import { presenceLabel, PersonAvatar } from './bits';
import { dayLabel, formatMessage, timeOf } from './format';
import { uploadOne } from './media';
import { KudosCard, KudosPicker } from './Kudos';
import { MediaView } from './MediaView';
import { useChat, type PersonView } from './useChat';
import classes from './chat.module.css';

const when = (iso: string) => `${dayLabel(iso)}, ${timeOf(iso)}`;
/** Pseudo-pessoa da lista de menções: `@todos` avisa a org inteira. */
const ALL: ChatPerson = { email: FEED_ALL, name: 'todos' };

/** Menções do texto, separando o `@todos`. */
function splitMentions(text: string, people: ChatPerson[]) {
  const emails = mentionedEmails(text, people);
  return { text, mentions: emails.filter((e) => e !== FEED_ALL), mentionAll: emails.includes(FEED_ALL) };
}

/** Abrir o perfil de alguém (avatar e nome são botões). */
type OpenProfile = (email: string) => void;

/**
 * Feed das Conversas (#/o/:org/conversas/feed): a rede social da org, em tela cheia. No celular, só as publicações;
 * a partir de 75em, o meu perfil à esquerda e quem está online à direita.
 */
export function FeedPage() {
  const { org } = useOrg();
  const { token, user } = useSession();
  const chat = useChat();
  const { can } = useAppRole('conversas');
  const me = chat.inbox?.me ?? '';
  const people: ChatPerson[] = useMemo(() => [...chat.people.values()].map((p) => ({ email: p.email, name: p.name })), [chat.people]);
  // Quem escreve: @todos só a partir de Editor (o servidor confere).
  const writePeople = useMemo(() => (can('EDITOR') ? [ALL, ...people] : people), [people, can]);
  const readPeople = useMemo(() => [ALL, ...people], [people]);
  const [page, setPage] = useState<FeedPageData | null>(null);
  const [older, setOlder] = useState<FeedPost[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [onlyKudos, setOnlyKudos] = useState(false);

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
  const posts = [...(page?.posts ?? []), ...older].filter((p) => !seen.has(p.id) && seen.add(p.id) && (!onlyKudos || !!p.kudos));
  const online = [...chat.people.values()].filter((p) => p.state !== 'offline' && p.email !== me).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const card = (post: FeedPost) => (
    <PostCard key={post.id} post={post} me={me} people={readPeople} writePeople={writePeople} canModerate={page!.canModerate} onChange={replace} onDelete={drop} onProfile={setProfile} />
  );

  return (
    <div className={classes.room}>
      <header className={classes.roomHeader}>
        <Tooltip label="Voltar às conversas">
          <ActionIcon component={Link} to={`/o/${org.key}/conversas`} variant="subtle" color="gray" className="touch-target" aria-label="Voltar às conversas">
            <IconArrowLeft size={20} />
          </ActionIcon>
        </Tooltip>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text fw={700}>Feed</Text>
          <Text size="xs" c="dimmed">
            Novidades de toda a {org.name}
          </Text>
        </div>
      </header>
      <div className={`${classes.feed} soft-scroll`}>
        <div className={classes.feedLayout}>
          <aside className={classes.feedAside}>
            <Card withBorder radius="sm" padding="md">
              <Stack align="center" gap={6} ta="center">
                <UserAvatar email={user.email} name={user.name} size={72} />
                <button type="button" className={classes.nameButton} onClick={() => setProfile(user.email)}>
                  <Text fw={700}>{user.name}</Text>
                </button>
                <Anchor component={Link} to="/perfil" size="sm">
                  Editar meu perfil
                </Anchor>
              </Stack>
            </Card>
          </aside>
          <Stack gap="md" style={{ minWidth: 0 }}>
            <Composer people={writePeople} me={{ email: user.email, name: user.name }} onPosted={(post) => setPage((p) => (p ? { ...p, posts: [post, ...p.posts.filter((x) => x.id !== post.id)] } : p))} />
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
                <SegmentedControl
                  w="fit-content"
                  size="xs"
                  value={onlyKudos ? 'kudos' : 'all'}
                  onChange={(v) => setOnlyKudos(v === 'kudos')}
                  data={[
                    { value: 'all', label: 'Tudo' },
                    { value: 'kudos', label: '🏆 Só kudos' },
                  ]}
                />
                {!onlyKudos && page.pinned.map(card)}
                {posts.map(card)}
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
          <aside className={classes.feedAside}>
            <Card withBorder radius="sm" padding="sm">
              <Text fw={700} size="sm" mb={4}>
                Online agora
              </Text>
              {online.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Ninguém além de você.
                </Text>
              ) : (
                online.slice(0, 30).map((p: PersonView) => (
                  <button key={p.email} type="button" className={classes.personRow} onClick={() => setProfile(p.email)}>
                    <PersonAvatar email={p.email} name={p.name} person={p} size={32} />
                    <span style={{ minWidth: 0 }}>
                      <Text size="sm" truncate>
                        {p.name}
                      </Text>
                      <Text size="xs" c="dimmed" truncate>
                        {p.text || presenceLabel(p)}
                      </Text>
                    </span>
                  </button>
                ))
              )}
            </Card>
          </aside>
        </div>
      </div>
      <ProfileCard orgId={org.id} email={profile} onClose={() => setProfile(null)} />
    </div>
  );
}

/** Vídeo do YouTube: miniatura até tocar (só então carrega o player, pelo domínio sem cookies). */
function YouTube({ id }: { id: string }) {
  const [playing, setPlaying] = useState(false);
  if (playing)
    return (
      <div className={classes.youtube}>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`}
          title="Vídeo do YouTube"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    );
  return (
    <button type="button" className={classes.youtube} onClick={() => setPlaying(true)} aria-label="Tocar o vídeo do YouTube">
      <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
      <span className={classes.youtubePlay}>
        <IconBrandYoutube size={64} />
      </span>
    </button>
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

function Composer({ people, me, onPosted }: { people: ChatPerson[]; me: { email: string; name: string }; onPosted(post: FeedPost): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [text, setText] = useState('');
  const [kudos, setKudos] = useState<FeedKudos | null>(null);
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
      const post = await api.createFeedPost(token, org.id, { ...splitMentions(text, people), media: ready.map((f) => f.result!), kudos });
      onPosted(post);
      setText('');
      setKudos(null);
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
        <Group gap="sm" wrap="nowrap" align="flex-start">
        <UserAvatar email={me.email} name={me.name} size={40} />
        <MentionTextarea
          style={{ flex: 1 }}
          aria-label="Nova publicação"
          placeholder={kudos ? 'Conte por quê (opcional)' : 'No que você está pensando? (@ para mencionar, link do YouTube vira vídeo)'}
          autosize
          minRows={2}
          maxRows={12}
          maxLength={FEED_LIMITS.text}
          people={people}
          value={text}
          onChange={setText}
        />
        </Group>
        {kudos && <KudosPicker value={kudos} onChange={setKudos} people={people.filter((p) => p.email !== FEED_ALL && p.email !== me.email)} />}
        {kudos?.to.length ? <KudosCard kudos={kudos} nameOf={(e) => people.find((p) => p.email === e)?.name ?? e} /> : null}
        {youtubeIds(text).slice(0, 1).map((id) => (
          <YouTube key={id} id={id} />
        ))}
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
          <Group gap={4}>
            <Tooltip label="Fotos, vídeos ou GIF">
              <ActionIcon variant="subtle" color="gray" size={40} onClick={() => input.current?.click()} disabled={files.length >= FEED_LIMITS.media} aria-label="Adicionar fotos, vídeos ou GIF">
                <IconPhoto size={20} />
              </ActionIcon>
            </Tooltip>
            <Button
              variant={kudos ? 'filled' : 'light'}
              color="grape"
              leftSection={<span aria-hidden>🏆</span>}
              onClick={() => setKudos((k) => (k ? null : { type: 'mandou-bem', to: [] }))}
            >
              {kudos ? 'Cancelar kudos' : 'Dar kudos'}
            </Button>
          </Group>
          <input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => (add(e.currentTarget.files), (e.currentTarget.value = ''))} />
          <Button onClick={() => void publish()} loading={busy} disabled={uploading || (kudos ? kudos.to.length === 0 : !text.trim() && ready.length === 0)}>
            {kudos ? 'Enviar kudos' : 'Publicar'}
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
  writePeople,
  canModerate,
  onChange,
  onDelete,
  onProfile,
}: {
  post: FeedPost;
  me: string;
  people: ChatPerson[];
  writePeople: ChatPerson[];
  canModerate: boolean;
  onChange(post: FeedPost): void;
  onDelete(id: string): void;
  onProfile: OpenProfile;
}) {
  const { token } = useSession();
  const chat = useChat();
  const [editing, setEditing] = useState<string | null>(null);
  const [allComments, setAllComments] = useState<FeedComment[] | null>(null);
  const [comment, setComment] = useState('');
  const [replyTo, setReplyTo] = useState<FeedComment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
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
  const roots = comments.filter((c) => !c.parentId);
  const repliesOf = (id: string) => comments.filter((c) => c.parentId === id);
  const react = (emoji: string) => void run(async () => onChange(await api.reactFeedPost(token, post.id, emoji)));
  const liked = (post.reactions['👍'] ?? []).includes(me);
  const total = Object.values(post.reactions).reduce((n, list) => n + list.length, 0);
  const mentions = post.mentionAll ? [...post.mentions, FEED_ALL] : post.mentions;
  const videos = youtubeIds(post.text).slice(0, 2);

  const reply = (c: FeedComment) => {
    setReplyTo(c);
    // Responder a uma resposta cita quem escreveu.
    const name = chat.people.get(c.author)?.name;
    if (c.parentId && name && !comment.includes(`@${name}`)) setComment(`@${name} ${comment}`);
    box.current?.focus();
  };
  const sendComment = () =>
    void run(async () => {
      const next = await api.addFeedComment(token, post.id, comment, mentionedEmails(comment, people).filter((e) => e !== FEED_ALL), replyTo?.id ?? null);
      onChange(next);
      if (allComments) setAllComments(await api.getFeedComments(token, post.id));
      setComment('');
      setReplyTo(null);
    });
  const like = (c: FeedComment) =>
    void run(async () => {
      onChange(await api.likeFeedComment(token, c.id));
      setAllComments((list) => list?.map((x) => (x.id === c.id ? { ...x, likes: x.likes.includes(me) ? x.likes.filter((e) => e !== me) : [...x.likes, me] } : x)) ?? null);
    });
  const remove = (c: FeedComment) =>
    void run(async () => {
      onChange(await api.deleteFeedComment(token, c.id));
      setAllComments((list) => list?.filter((x) => x.id !== c.id && x.parentId !== c.id) ?? null);
    });

  const commentView = (c: FeedComment, small: boolean) => (
    <Group key={c.id} gap="xs" wrap="nowrap" align="flex-start">
      <button type="button" className={classes.nameButton} onClick={() => onProfile(c.author)} aria-label={`Perfil de ${c.authorName}`}>
        <PersonAvatar email={c.author} name={c.authorName} person={chat.people.get(c.author)} size={small ? 24 : 32} dot={false} />
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className={classes.feedComment}>
          <Group gap={6} wrap="nowrap" justify="space-between">
            <button type="button" className={classes.nameButton} onClick={() => onProfile(c.author)}>
              <Text size="xs" fw={700}>
                {c.authorName}
              </Text>
            </button>
            {(c.author === me || canModerate) && <CloseButton size="sm" aria-label="Apagar comentário" onClick={() => remove(c)} />}
          </Group>
          <Text size="sm" component="div">
            {formatMessage(c.text, people, c.mentions, me)}
          </Text>
        </div>
        <div className={classes.commentActions}>
          <button type="button" className={`${classes.textButton} ${c.likes.includes(me) ? classes.textButtonActive : ''}`} onClick={() => like(c)}>
            Curtir{c.likes.length ? ` · ${c.likes.length}` : ''}
          </button>
          <button type="button" className={classes.textButton} onClick={() => reply(c)}>
            Responder
          </button>
          <Text span size="xs" c="dimmed">
            {when(c.createdAt)}
          </Text>
        </div>
      </div>
    </Group>
  );

  return (
    <Card withBorder radius="sm" padding="sm">
      <Stack gap="sm">
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <button type="button" className={classes.nameButton} onClick={() => onProfile(post.author)} aria-label={`Perfil de ${post.authorName}`}>
            <PersonAvatar email={post.author} name={post.authorName} person={chat.people.get(post.author)} size={44} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Group gap={6}>
              <button type="button" className={classes.nameButton} onClick={() => onProfile(post.author)}>
                <Text fw={700} size="sm">
                  {post.authorName}
                </Text>
              </button>
              {post.pinned && (
                <Badge size="xs" variant="light" leftSection={<IconPin size={10} />}>
                  Fixado
                </Badge>
              )}
              {post.mentionAll && (
                <Badge size="xs" variant="light" color="orange">
                  Para todos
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

        {post.kudos && <KudosCard kudos={post.kudos} nameOf={(e) => people.find((p) => p.email === e)?.name ?? chat.nameOf(e)} />}

        {editing !== null ? (
          <Stack gap="xs">
            <MentionTextarea aria-label="Editar publicação" autosize minRows={2} maxLength={FEED_LIMITS.text} people={writePeople} value={editing} onChange={setEditing} />
            <Group gap="xs">
              <Button
                loading={busy}
                onClick={() =>
                  void run(async () => {
                    const m = splitMentions(editing, writePeople);
                    onChange(await api.updateFeedPost(token, post.id, editing, m.mentions, m.mentionAll));
                    setEditing(null);
                  })
                }
              >
                Salvar
              </Button>
              <Button variant="default" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
            </Group>
          </Stack>
        ) : (
          post.text && <div className={classes.messageText}>{formatMessage(post.text, people, mentions, me)}</div>
        )}

        {videos.map((id) => (
          <YouTube key={id} id={id} />
        ))}

        {post.media.length > 0 && (
          <div className={classes.mediaGrid}>
            {post.media.map((m, i) => (
              <MediaView key={i} conversationId={`feed:${post.id}`} seq={0} index={i} attachment={m} load={() => api.getFeedMediaUrl(token, post.id, i)} />
            ))}
          </div>
        )}

        {(total > 0 || post.commentCount > 0) && (
          <div className={classes.feedStats}>
            <Group gap={4}>
              {Object.entries(post.reactions).map(([emoji, who]) => (
                <Tooltip key={emoji} label={who.map(chat.nameOf).join(', ')}>
                  <button type="button" className={`${classes.reaction} ${who.includes(me) ? classes.reactionMine : ''}`} onClick={() => react(emoji)}>
                    {emoji} <span style={{ fontSize: 12 }}>{who.length}</span>
                  </button>
                </Tooltip>
              ))}
            </Group>
            {post.commentCount > 0 && <span>{post.commentCount === 1 ? '1 comentário' : `${post.commentCount} comentários`}</span>}
          </div>
        )}

        <div className={classes.feedActions}>
          <Button variant="subtle" color={liked ? 'brand' : 'gray'} leftSection={<IconThumbUp size={18} />} onClick={() => react('👍')}>
            Curtir
          </Button>
          <Popover position="top" withinPortal>
            <Popover.Target>
              <Button variant="subtle" color="gray" leftSection={<IconMoodPlus size={18} />}>
                Reagir
              </Button>
            </Popover.Target>
            <Popover.Dropdown p={4}>
              <Group gap={2} wrap="nowrap">
                {FEED_REACTIONS.map((emoji) => (
                  <ActionIcon key={emoji} variant="subtle" size={44} onClick={() => react(emoji)} aria-label={`Reagir com ${emoji}`}>
                    <span style={{ fontSize: 22 }}>{emoji}</span>
                  </ActionIcon>
                ))}
              </Group>
            </Popover.Dropdown>
          </Popover>
          <Button variant="subtle" color="gray" leftSection={<IconMessageCircle size={18} />} onClick={() => box.current?.focus()}>
            Comentar
          </Button>
        </div>

        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}

        <Stack gap={8} className={classes.feedComments}>
          {post.commentCount > comments.length && (
            <Button variant="subtle" size="compact-sm" w="fit-content" onClick={() => void run(async () => setAllComments(await api.getFeedComments(token, post.id)))}>
              Ver os {post.commentCount} comentários
            </Button>
          )}
          {roots.map((c) => (
            <Stack key={c.id} gap={6}>
              {commentView(c, false)}
              {repliesOf(c.id).length > 0 && (
                <Stack gap={6} className={classes.feedReplies}>
                  {repliesOf(c.id).map((r) => commentView(r, true))}
                </Stack>
              )}
            </Stack>
          ))}
          {replyTo && (
            <Group gap={6} justify="space-between" wrap="nowrap">
              <Text size="xs" c="dimmed" truncate>
                Respondendo a {replyTo.authorName}
              </Text>
              <CloseButton size="sm" aria-label="Não responder" onClick={() => setReplyTo(null)} />
            </Group>
          )}
          <Group gap="xs" wrap="nowrap" align="flex-end">
            <MentionTextarea
              ref={box}
              style={{ flex: 1 }}
              aria-label={replyTo ? `Responder a ${replyTo.authorName}` : 'Comentar'}
              placeholder={replyTo ? 'Escreva a resposta…' : 'Escreva um comentário…'}
              autosize
              minRows={1}
              maxRows={6}
              maxLength={FEED_LIMITS.comment}
              people={people.filter((p) => p.email !== FEED_ALL)}
              value={comment}
              onChange={setComment}
            />
            <Button disabled={!comment.trim()} loading={busy} onClick={sendComment}>
              Enviar
            </Button>
          </Group>
        </Stack>
      </Stack>
    </Card>
  );
}
