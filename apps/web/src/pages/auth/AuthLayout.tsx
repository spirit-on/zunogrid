import { Box, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { IconAddressBook, IconForms, IconTargetArrow } from '@tabler/icons-react';
import { Outlet } from 'react-router';
import { ColorSchemeToggle } from '../../components/ColorSchemeToggle';
import { Logo } from '../../components/Isotype';
import { AppFooter } from '../../components/legal/AppFooter';
import classes from './AuthLayout.module.css';
import { Typewriter } from './Typewriter';

const PHRASES = [
  'Seu CRM, seus contatos e seus formulários no mesmo lugar.',
  'Do primeiro contato ao contrato assinado.',
  'Menos planilha solta. Mais negócio fechado.',
  'Formulários que viram oportunidades.',
  'Cada organização com seus apps, cada dado no seu lugar.',
];

const HIGHLIGHTS = [
  { icon: IconTargetArrow, text: 'Funil de vendas com tarefas e histórico' },
  { icon: IconAddressBook, text: 'Pessoas e empresas organizadas' },
  { icon: IconForms, text: 'Formulários com link para o cliente' },
];

/**
 * Moldura das telas de autenticação. Mobile first: no celular, só o logo e o formulário; a partir de `md`
 * (62em) a tela se divide: à esquerda o painel da marca (frases que se escrevem), à direita o formulário.
 */
export function AuthLayout() {
  return (
    <Box className={classes.page}>
      <aside className={classes.showcase} aria-label="Sobre o Zunogrid">
        <Logo height={34} color="#fff" />
        <Stack gap="xl" className={classes.pitch}>
          <Text className={classes.eyebrow}>Plataforma de gestão</Text>
          <h2 className={classes.headline}>
            <Typewriter phrases={PHRASES} />
          </h2>
          <Stack gap="sm" component="ul" className={classes.highlights}>
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <Group key={text} gap="sm" wrap="nowrap" component="li">
                <ThemeIcon size={32} radius="sm" variant="light" color="gray" className={classes.highlightIcon}>
                  <Icon size={18} stroke={1.75} />
                </ThemeIcon>
                <Text size="sm">{text}</Text>
              </Group>
            ))}
          </Stack>
        </Stack>
        <Text size="xs" className={classes.showcaseFoot}>
          CRM, contatos, formulários e projetos num só sistema, no celular ou no computador.
        </Text>
      </aside>

      <main className={classes.side}>
        <Group justify="space-between" p={{ base: 'sm', sm: 'md' }}>
          <Box hiddenFrom="md" pl={4}>
            <Logo height={24} />
          </Box>
          <Box ml="auto">
            <ColorSchemeToggle />
          </Box>
        </Group>

        <div className={classes.content}>
          <Box w="100%" maw={400}>
            <Outlet />
          </Box>
        </div>

        <AppFooter />
      </main>
    </Box>
  );
}
