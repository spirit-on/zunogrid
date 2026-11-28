import { Anchor, Box, Stack, Text } from '@mantine/core';
import type { FormTheme } from '@smarthub/shared';
import type { ReactNode } from 'react';
import { Logo } from '../../components/Isotype';
import { AppFooter } from '../../components/legal/AppFooter';
import { themeVars } from './theme';
import classes from './FormChrome.module.css';

const REPORT_EMAIL = 'atendimento@spiriton.com.br';

/** Fundo da página com o tema do formulário (cor principal e fundo valem para tudo que estiver dentro). */
export function FormPage({ theme, children }: { theme: FormTheme; children: ReactNode }) {
  return (
    <Box className={classes.page} style={themeVars(theme)} data-tint={theme.background === 'tint' || undefined}>
      {children}
    </Box>
  );
}

/** Imagem de capa no topo do formulário. */
export function FormCover({ src }: { src: string | null }) {
  if (!src) return null;
  return <img src={src} alt="" className={classes.cover} />;
}

export const headCardClass = classes.headCard;

/**
 * Rodapé do formulário público, no espírito do Google Forms: aviso de senha, quem criou, denunciar e a marca.
 * `reportRef`: algo que identifique o formulário na denúncia (o título; o link não sai da página).
 */
export function FormFooter({ organizationName, reportRef }: { organizationName: string; reportRef: string }) {
  const subject = encodeURIComponent('Denúncia de formulário');
  const body = encodeURIComponent(
    `Formulário: ${reportRef}\nOrganização: ${organizationName}\nEndereço da página: ${window.location.href}\n\nO que há de errado:\n`,
  );
  return (
    <Stack gap={6} className={classes.footer}>
      <Text size="xs" c="dimmed">
        Nunca envie senhas por formulários do Zunogrid.
      </Text>
      <Text size="sm" c="dimmed">
        Este formulário foi criado por {organizationName}.
      </Text>
      <Text size="sm" c="dimmed">
        Este formulário parece suspeito?{' '}
        <Anchor href={`mailto:${REPORT_EMAIL}?subject=${subject}&body=${body}`} inherit c="dimmed" underline="always" className="touch-target">
          Denunciar
        </Anchor>
      </Text>
      <Box mt="xs">
        <a href="https://www.spiriton.com.br" target="_blank" rel="noopener noreferrer" className={`${classes.brand} touch-target`} aria-label="Zunogrid Formulários">
          <Logo height={20} color="currentColor" />
          <Text span size="lg" fw={400} c="inherit" lh={1}>
            Formulários
          </Text>
        </a>
      </Box>
      <AppFooter />
    </Stack>
  );
}
