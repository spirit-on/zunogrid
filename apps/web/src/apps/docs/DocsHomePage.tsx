import { Button, Center, Loader, Stack, Text, Title } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../../api';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { childrenMap, useDocTree } from './useDocTree';

/** #/o/:orgKey/documentos: abre a primeira página da org; sem nenhuma, convida a criar. */
export function DocsHomePage() {
  const tree = useDocTree();
  const { org } = useOrg();
  const canEdit = useAppRole('documentos').can('EDITOR');
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = tree.state.status === 'ready' ? tree.state.items : null;
  const first = items ? (childrenMap(items).get('root:org') ?? childrenMap(items).get('root:private') ?? [])[0] : undefined;

  useEffect(() => {
    if (first) navigate(`/o/${org.key}/documentos/${first.id}`, { replace: true });
  }, [first, navigate, org.key]);

  if (!items || first) {
    return (
      <Center py="xl">
        <Loader size="sm" />
      </Center>
    );
  }

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const item = await tree.create({ parentId: null, private: false });
      navigate(`/o/${org.key}/documentos/${item.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Center py={64}>
      <Stack align="center" gap="sm" maw={420} ta="center">
        <Title order={3}>Nenhuma página ainda</Title>
        <Text c="dimmed">
          {canEdit
            ? 'Crie a primeira página: um guia, um FAQ, as notas de uma reunião. Várias pessoas podem escrever nela ao mesmo tempo.'
            : 'Quando alguém da organização criar uma página, ela aparece aqui.'}
        </Text>
        {canEdit && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => void create()} loading={busy}>
            Criar a primeira página
          </Button>
        )}
        {error && (
          <Text c="red" size="sm">
            {error}
          </Text>
        )}
      </Stack>
    </Center>
  );
}
