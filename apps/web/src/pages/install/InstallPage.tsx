import { Anchor, Button, Card, Group, List, Stack, Text, Title } from '@mantine/core';
import { IconDeviceMobile, IconDownload } from '@tabler/icons-react';
import { useState } from 'react';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { Logo } from '../../components/Isotype';
import { installPlatform, isStandalone, useInstallPrompt } from '../../lib/install';

/**
 * `#/app`: instalar o Zunogrid como app (PWA) no celular e no computador. O app de desktop (`apps/desktop`) saiu da
 * tela: sem assinatura digital, o Controle Inteligente de Aplicativos do Windows 11 bloqueia o instalador.
 */
export function InstallPage() {
  const { available, install } = useInstallPrompt();
  const [installed, setInstalled] = useState(isStandalone());
  const platform = installPlatform();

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

        <Card withBorder radius="sm" padding="lg" maw={720}>
          <Group gap="sm" mb="sm">
            <IconDeviceMobile size={22} />
            <Title order={3} size="h4">
              No celular e no computador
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
            Depois de instalar, ligue o push em <Anchor href="#/notificacoes">Notificações</Anchor>. No computador, os avisos
            chegam mesmo com o app fechado enquanto o navegador estiver rodando em segundo plano.
          </Text>
        </Card>
      </Stack>
    </GridPage>
  );
}
