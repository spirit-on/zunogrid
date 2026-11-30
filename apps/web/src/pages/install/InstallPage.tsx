import { Alert, Anchor, Badge, Button, Card, Group, List, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconBrandApple, IconBrandUbuntu, IconBrandWindows, IconDeviceDesktop, IconDeviceMobile, IconDownload } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Logo } from '../../components/Isotype';
import { desktop } from '../../lib/desktop';
import { installPlatform, isStandalone, useInstallPrompt } from '../../lib/install';

/**
 * Downloads do app de desktop: site à parte do Firebase Hosting (alvo `downloads`, publicado só pelo workflow Desktop;
 * o deploy do site principal não apaga os instaladores). `manifest.json` diz o que foi publicado
 * (`apps/desktop/scripts/publish.mjs`).
 */
const DOWNLOADS = (import.meta.env.VITE_DESKTOP_DOWNLOADS as string | undefined) ?? 'https://zunogrid-downloads.web.app';
interface DownloadManifest {
  version: string;
  files: Partial<Record<'windows' | 'mac' | 'linuxAppImage' | 'linuxDeb', string>>;
}

/** `#/app`: instalar o Zunogrid (PWA no celular e no navegador, app de desktop para Windows, macOS e Linux). */
export function InstallPage() {
  const { available, install } = useInstallPrompt();
  const [installed, setInstalled] = useState(isStandalone());
  const [manifest, setManifest] = useState<DownloadManifest | null | 'none'>(null);
  const platform = installPlatform();
  const app = desktop();

  useEffect(() => {
    fetch(`${DOWNLOADS}/manifest.json`, { cache: 'no-cache' })
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : 'none'))
      .then(setManifest, () => setManifest('none'));
  }, []);

  const file = (key: keyof DownloadManifest['files']) => (manifest && manifest !== 'none' ? manifest.files[key] : undefined);
  const download = (key: keyof DownloadManifest['files'], label: string, icon: React.ReactNode, recommended: boolean) => {
    const name = file(key);
    return (
      <Button
        key={key}
        component="a"
        href={name ? `${DOWNLOADS}/${encodeURIComponent(name)}` : undefined}
        download
        disabled={!name}
        variant={recommended ? 'filled' : 'default'}
        leftSection={icon}
        rightSection={recommended ? <Badge size="xs" variant="white">seu sistema</Badge> : null}
        fullWidth
      >
        {label}
      </Button>
    );
  };

  return (
    <GridPage left={<HeaderTitle back={{ to: '/organizacoes', label: 'Organizações' }} icon={<Logo height={24} />} title="Instalar o app" />}>
      <Stack gap="lg">
        <div>
          <Title order={2} size="h3">
            Instalar o Zunogrid
          </Title>
          <Text c="dimmed" size="sm">
            Abra direto do ícone, receba as notificações no aparelho e veja o contador de não lidas no ícone.
          </Text>
        </div>
        {app && (
          <Alert color="teal" variant="light">
            Você está no app de desktop (versão {app.version}). Ele se atualiza sozinho.
          </Alert>
        )}

        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
          <Card withBorder radius="sm" padding="lg">
            <Group gap="sm" mb="sm">
              <IconDeviceDesktop size={22} />
              <Title order={3} size="h4">
                App de desktop
              </Title>
            </Group>
            <Text size="sm" c="dimmed" mb="md">
              Windows, macOS e Linux. Fica na bandeja quando você fecha a janela e abre sozinho (escondido) quando o
              computador liga, como o Discord: assim os avisos chegam como notificação do sistema mesmo sem a janela aberta.
              Se atualiza sozinho.
            </Text>
            {(manifest === 'none' || manifest === null) && (
              <Alert color="yellow" variant="light" mb="sm" title={manifest === null ? 'Procurando os instaladores…' : 'Em breve'}>
                Os instaladores ainda não foram publicados. Assim que a primeira versão sair, os botões abaixo passam a baixar o
                app. Enquanto isso, use o Zunogrid instalado pelo navegador (ao lado).
              </Alert>
            )}
            <Stack gap="xs">
              {download('windows', 'Windows (.exe)', <IconBrandWindows size={18} />, platform === 'windows')}
              {download('mac', 'macOS (.dmg)', <IconBrandApple size={18} />, platform === 'mac')}
              {download('linuxAppImage', 'Linux (AppImage)', <IconBrandUbuntu size={18} />, platform === 'linux')}
              {download('linuxDeb', 'Linux (.deb, Ubuntu/Debian)', <IconBrandUbuntu size={18} />, false)}
            </Stack>
            <Text size="xs" c="dimmed" mt="sm">
              {manifest && manifest !== 'none' ? `Versão ${manifest.version}. ` : ''}No macOS, na primeira vez: clique com o botão direito no app → Abrir (até o app ser assinado pela Apple).
            </Text>
          </Card>

          <Card withBorder radius="sm" padding="lg">
            <Group gap="sm" mb="sm">
              <IconDeviceMobile size={22} />
              <Title order={3} size="h4">
                Celular e navegador (PWA)
              </Title>
            </Group>
            {installed ? (
              <Text size="sm">Instalado: você já está usando o Zunogrid como app.</Text>
            ) : available ? (
              <Stack gap="xs">
                <Text size="sm" c="dimmed">
                  Instala direto deste navegador, sem loja de aplicativos.
                </Text>
                <Button leftSection={<IconDownload size={18} />} w="fit-content" onClick={() => void install().then((ok) => ok && setInstalled(true))}>
                  Instalar agora
                </Button>
              </Stack>
            ) : platform === 'ios' ? (
              <List size="sm" spacing={4}>
                <List.Item>Abra o Zunogrid no Safari.</List.Item>
                <List.Item>Toque em Compartilhar (o quadrado com a seta).</List.Item>
                <List.Item>Escolha “Adicionar à Tela de Início”.</List.Item>
                <List.Item>Abra pelo ícone novo e ligue as notificações em Notificações.</List.Item>
              </List>
            ) : platform === 'mac' ? (
              <Text size="sm">No Safari: Arquivo → Adicionar ao Dock. No Chrome ou Edge: o ícone de instalar na barra de endereço.</Text>
            ) : (
              <Text size="sm">
                No Chrome ou Edge: o ícone de instalar na barra de endereço (ou menu ⋮ → Instalar Zunogrid). No Android: menu ⋮ →
                Instalar app.
              </Text>
            )}
            <Text size="xs" c="dimmed" mt="md">
              Depois de instalar, ligue o push em <Anchor href="#/notificacoes">Notificações</Anchor>.
            </Text>
          </Card>
        </SimpleGrid>
      </Stack>
    </GridPage>
  );
}
