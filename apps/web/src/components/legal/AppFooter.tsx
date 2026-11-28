import { Anchor, Group, Modal, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { LEGAL_UPDATED_AT, PrivacyPolicy, TermsOfUse } from './texts';

type Doc = 'privacy' | 'terms';

const DOCS: Record<Doc, { title: string; body: () => React.JSX.Element }> = {
  privacy: { title: 'Política de Privacidade', body: PrivacyPolicy },
  terms: { title: 'Termos de Uso', body: TermsOfUse },
};

/**
 * Rodapé discreto de todas as telas: "Empowered by Spiriton", Privacidade e Termos de uso.
 * Os textos abrem num modal (não trocam de página): quem está no meio de um formulário não perde nada.
 */
export function AppFooter({ className }: { className?: string }) {
  const [open, setOpen] = useState<Doc | null>(null);
  const isMobile = useMediaQuery('(max-width: 36em)');
  const doc = open ? DOCS[open] : null;
  const Body = doc?.body;

  return (
    <>
      <Group component="footer" justify="center" gap={4} wrap="wrap" py="sm" px="md" className={className}>
        <Text size="xs" c="dimmed">
          Empowered by{' '}
          <Anchor href="https://www.spiriton.com.br" target="_blank" rel="noopener noreferrer" inherit fw={600} className="touch-target">
            Spiriton
          </Anchor>
        </Text>
        <Text size="xs" c="dimmed" aria-hidden="true">
          ·
        </Text>
        <Anchor component="button" type="button" size="xs" c="dimmed" className="touch-target" onClick={() => setOpen('privacy')}>
          Privacidade
        </Anchor>
        <Text size="xs" c="dimmed" aria-hidden="true">
          ·
        </Text>
        <Anchor component="button" type="button" size="xs" c="dimmed" className="touch-target" onClick={() => setOpen('terms')}>
          Termos de uso
        </Anchor>
      </Group>

      <Modal
        opened={!!doc}
        onClose={() => setOpen(null)}
        title={
          doc && (
            <div>
              <Text fw={600}>{doc.title}</Text>
              <Text size="xs" c="dimmed">
                Última atualização: {LEGAL_UPDATED_AT}
              </Text>
            </div>
          )
        }
        size="lg"
        radius="sm"
        fullScreen={isMobile}
      >
        {Body && <Body />}
      </Modal>
    </>
  );
}
