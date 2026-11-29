import '@blocknote/mantine/blocknoteStyles.css';
import { BlockNoteSchema, defaultBlockSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import { pt } from '@blocknote/core/locales';
import { CollaborationExtension } from '@blocknote/core/yjs';
import { BlockNoteView } from '@blocknote/mantine';
import { getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote } from '@blocknote/react';
import { useComputedColorScheme } from '@mantine/core';
import { IconListTree } from '@tabler/icons-react';
import { useMemo } from 'react';
import { api } from '../../api';
import { DocSyncProvider, toBase64 } from './docSync';
import { TocBlock } from './tocBlock';
import classes from './docs.module.css';

/** Blocos da fase 1: os padrões menos arquivo, áudio, vídeo e quebra de página; mais o Sumário. */
const { file: _file, audio: _audio, video: _video, pageBreak: _pageBreak, ...blocks } = defaultBlockSpecs as typeof defaultBlockSpecs & Record<string, unknown>;
const schema = BlockNoteSchema.create({ blockSpecs: { ...(blocks as typeof defaultBlockSpecs), toc: TocBlock() } });

const FILE_SCHEME = 'zuno-file:';
const IMAGE = /^image\/(png|jpe?g|webp|gif)$/;
/** Endereços `blob:` das imagens já baixadas nesta tela. */
const blobs = new Map<string, Promise<string>>();

function readBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => toBase64(new Uint8Array(buffer)));
}

/** Editor por blocos (BlockNote) ligado ao provedor Yjs da página. */
export function ZunoEditor({ provider, token, itemId, editable, me }: { provider: DocSyncProvider; token: string; itemId: string; editable: boolean; me: { name: string; color: string } }) {
  const scheme = useComputedColorScheme('light');
  const editor = useCreateBlockNote(
    {
      schema,
      dictionary: pt,
      extensions: [CollaborationExtension({ fragment: provider.doc.getXmlFragment('blocks'), user: me, provider, showCursorLabels: 'activity' })],
      uploadFile: async (file: File) => {
        if (!IMAGE.test(file.type)) throw new Error('Só imagens (PNG, JPG, WebP ou GIF).');
        const info = await api.uploadAttachment(token, { owner: 'documentos', recordId: itemId, name: file.name, mimeType: file.type, data: await readBase64(file) });
        return `${FILE_SCHEME}${info.id}`;
      },
      resolveFileUrl: async (url: string) => {
        if (!url.startsWith(FILE_SCHEME)) return url;
        const id = url.slice(FILE_SCHEME.length);
        let found = blobs.get(id);
        if (!found) {
          found = api.downloadAttachment(token, id).then((file) => {
            // Só tipo de imagem: um `blob:` com HTML rodaria script na nossa origem se aberto numa aba.
            if (!IMAGE.test(file.mimeType)) throw new Error('Arquivo não é uma imagem.');
            const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
            return URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
          });
          found.catch(() => blobs.delete(id));
          blobs.set(id, found);
        }
        return found;
      },
    },
    [provider],
  );

  const slashItems = useMemo(
    () => async (query: string) =>
      filterSuggestionItems(
        [
          ...getDefaultReactSlashMenuItems(editor),
          {
            title: 'Sumário',
            subtext: 'Lista os títulos da página',
            aliases: ['sumario', 'indice', 'toc'],
            group: 'Outros',
            icon: <IconListTree size={18} />,
            onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: 'toc' }),
          },
        ],
        query,
      ),
    [editor],
  );

  return (
    <div className={classes.editor}>
      <BlockNoteView editor={editor} editable={editable} theme={scheme} slashMenu={false}>
        <SuggestionMenuController triggerCharacter="/" getItems={slashItems} />
      </BlockNoteView>
    </div>
  );
}
