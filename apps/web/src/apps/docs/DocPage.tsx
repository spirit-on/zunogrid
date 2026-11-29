import { Alert, Avatar, Badge, Button, Center, Group, Loader, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconCloudCheck, IconCloudOff, IconLoader2, IconLock, IconMoodPlus } from '@tabler/icons-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useParams } from 'react-router';
import type { DocItem } from '@smarthub/shared';
import { DOCS_LIMITS, DOC_UNTITLED } from '@smarthub/shared';
import { errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { IconPicker } from './IconPicker';
import { DocSyncProvider, colorFor, type SyncStatus } from './docSync';
import { useDocTree } from './useDocTree';
import { ZunoEditor } from './ZunoEditor';
import classes from './docs.module.css';

const TITLE_SAVE_MS = 1_000;

/** #/o/:orgKey/documentos/:itemId — ícone, título e o editor com edição simultânea. */
export function DocPage() {
  const { itemId = '' } = useParams();
  return <DocPageFor key={itemId} itemId={itemId} />;
}

function DocPageFor({ itemId }: { itemId: string }) {
  const session = useSession();
  const tree = useDocTree();
  const [provider, setProvider] = useState<DocSyncProvider | null>(null);
  const [item, setItem] = useState<DocItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const next = new DocSyncProvider(itemId, session.token, { email: session.user.email, name: session.user.name || session.user.email.split('@')[0]! });
    let alive = true;
    next.start().then(
      (opened) => {
        if (!alive) return;
        setItem(opened);
        setProvider(next);
      },
      (err) => alive && setError(errorMessage(err)),
    );
    return () => {
      alive = false;
      next.destroy();
    };
  }, [itemId, session.token, session.user.email, session.user.name]);

  // A árvore é a fonte do título/ícone (a pessoa pode renomear pela própria página).
  const fromTree = tree.state.status === 'ready' ? tree.state.items.find((i) => i.id === itemId) : undefined;
  const current = fromTree ?? item;

  if (error) {
    return (
      <Alert color="red" variant="light" mt="md" title="Não deu para abrir a página">
        {error}
      </Alert>
    );
  }
  if (!provider || !current) {
    return (
      <Center py="xl">
        <Loader size="sm" />
      </Center>
    );
  }
  return <Loaded provider={provider} item={current} token={session.token} me={{ email: session.user.email, name: session.user.name || session.user.email.split('@')[0]! }} />;
}

function useProvider<T>(provider: DocSyncProvider, pick: (p: DocSyncProvider) => T): T {
  return useSyncExternalStore(
    (fn) => provider.subscribe(fn),
    () => pick(provider),
  );
}

function Loaded({ provider, item, token, me }: { provider: DocSyncProvider; item: DocItem; token: string; me: { email: string; name: string } }) {
  const tree = useDocTree();
  const status = useProvider(provider, (p) => p.status);
  const people = useProvider(provider, (p) => p.people);
  const [title, setTitle] = useState(item.title);
  const [titleError, setTitleError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editing = useRef(false);

  // Título vindo de fora (árvore recarregada) só entra se a pessoa não estiver digitando.
  useEffect(() => {
    if (!editing.current) setTitle(item.title);
  }, [item.title]);

  const saveTitle = (value: string) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      editing.current = false;
      tree.update(item.id, { title: value }).then(
        () => setTitleError(null),
        (err) => setTitleError(errorMessage(err)),
      );
    }, TITLE_SAVE_MS);
  };

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const setIcon = (icon: string) => {
    tree.patchLocal(item.id, { icon });
    tree.update(item.id, { icon }).catch((err) => setTitleError(errorMessage(err)));
  };

  return (
    <div className={classes.page}>
      <Group justify="space-between" gap="xs" mb="md" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          {item.private && (
            <Badge variant="light" color="gray" leftSection={<IconLock size={12} />}>
              Privada
            </Badge>
          )}
          {!item.canEdit && (
            <Badge variant="light" color="gray">
              Só leitura
            </Badge>
          )}
          <StatusBadge status={status} />
        </Group>
        <Avatar.Group spacing="sm">
          {people.slice(0, 5).map((p) => (
            <Tooltip key={p.key} label={`${p.name} está nesta página`} withArrow>
              <Avatar size={30} radius="xl" color={p.color} style={{ background: p.color, color: '#fff' }} aria-label={p.name}>
                {p.name.slice(0, 1).toUpperCase()}
              </Avatar>
            </Tooltip>
          ))}
          {people.length > 5 && (
            <Avatar size={30} radius="xl">
              +{people.length - 5}
            </Avatar>
          )}
        </Avatar.Group>
      </Group>

      <div className={classes.head}>
      {item.canEdit ? (
        <IconPicker value={item.icon} onChange={setIcon}>
          {item.icon ? (
            <UnstyledButton className={`${classes.pageIcon} touch-target`} aria-label="Trocar ícone">
              {item.icon}
            </UnstyledButton>
          ) : (
            <Button variant="subtle" color="gray" size="xs" leftSection={<IconMoodPlus size={16} />}>
              Adicionar ícone
            </Button>
          )}
        </IconPicker>
      ) : (
        item.icon && <div className={classes.pageIcon}>{item.icon}</div>
      )}

      <input
        className={classes.title}
        value={title}
        placeholder={DOC_UNTITLED}
        aria-label="Título da página"
        maxLength={DOCS_LIMITS.title}
        readOnly={!item.canEdit}
        onChange={(e) => {
          editing.current = true;
          const value = e.currentTarget.value.replace(/\n/g, ' ');
          setTitle(value);
          tree.patchLocal(item.id, { title: value });
          saveTitle(value);
        }}
        style={{ margin: 'var(--mantine-spacing-sm) 0 var(--mantine-spacing-md)' }}
      />
      </div>
      {titleError && (
        <Text c="red" size="sm" mb="sm">
          {titleError}
        </Text>
      )}
      {status.kind === 'error' && (
        <Alert color="red" variant="light" mb="sm">
          {status.message} As últimas edições ainda não foram salvas.
        </Alert>
      )}

      <ZunoEditor provider={provider} token={token} itemId={item.id} editable={item.canEdit} me={{ name: me.name, color: colorFor(me.email) }} />
    </div>
  );
}

function StatusBadge({ status }: { status: SyncStatus }) {
  if (status.kind === 'saving') {
    return (
      <Text size="xs" c="dimmed" component="span" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <IconLoader2 size={14} /> Salvando…
      </Text>
    );
  }
  if (status.kind === 'offline') {
    return (
      <Text size="xs" c="orange" component="span" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <IconCloudOff size={14} /> Sem conexão — suas edições serão enviadas quando a rede voltar
      </Text>
    );
  }
  if (status.kind === 'error') return null;
  return (
    <Text size="xs" c="dimmed" component="span" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <IconCloudCheck size={14} /> Salvo
    </Text>
  );
}
