import { createReactBlockSpec, useEditorChange } from '@blocknote/react';
import { Text } from '@mantine/core';
import { useState } from 'react';
import classes from './docs.module.css';

interface Heading {
  id: string;
  level: number;
  text: string;
}

type AnyBlock = { id: string; type: string; props?: Record<string, unknown>; content?: unknown; children?: AnyBlock[] };

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content.map((part: { type?: string; text?: string; content?: unknown }) => (part.type === 'link' ? textOf(part.content) : (part.text ?? ''))).join('');
}

/** Títulos do documento, na ordem (inclusive dentro de outros blocos). */
function headings(blocks: AnyBlock[]): Heading[] {
  const out: Heading[] = [];
  const walk = (list: AnyBlock[]) => {
    for (const block of list) {
      if (block.type === 'heading') {
        const text = textOf(block.content).trim();
        if (text) out.push({ id: block.id, level: Number(block.props?.level) || 1, text });
      }
      if (block.children?.length) walk(block.children);
    }
  };
  walk(blocks);
  return out;
}

/** Bloco "Sumário": lista os títulos da página e rola até o escolhido. Não guarda nada além do próprio bloco. */
export const TocBlock = createReactBlockSpec(
  { type: 'toc', propSchema: {}, content: 'none' },
  {
    render: function Toc({ editor }) {
      const [list, setList] = useState(() => headings(editor.document as unknown as AnyBlock[]));
      useEditorChange(() => setList(headings(editor.document as unknown as AnyBlock[])), editor);
      const min = Math.min(...list.map((h) => h.level), 3);
      return (
        <nav className={classes.toc} contentEditable={false} aria-label="Sumário">
          {list.length === 0 ? (
            <Text size="sm" c="dimmed">
              O sumário mostra os títulos da página. Use /Título para criar um.
            </Text>
          ) : (
            list.map((h) => (
              <a
                key={h.id}
                className={classes.tocLink}
                style={{ paddingLeft: (h.level - min) * 20 }}
                href={`#bloco-${h.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  document.querySelector(`[data-id="${CSS.escape(h.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {h.text}
              </a>
            ))
          )}
        </nav>
      );
    },
  },
);
