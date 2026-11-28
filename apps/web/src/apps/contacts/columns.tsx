import { Text } from '@mantine/core';
import { formatDocument, type ContactSummary, type ContactTag } from '@smarthub/shared';
import type { ReactNode } from 'react';
import { TagBadges } from '../../components/tags/TagBadges';

export interface ColumnDef {
  id: string;
  label: string;
  render(contact: ContactSummary, tags: ContactTag[]): ReactNode;
  /** Largura mínima (px) na tabela. */
  width?: number;
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const plain = (value: string) => (value ? <Text size="sm" truncate>{value}</Text> : null);

/** Colunas opcionais da tabela (o nome é fixo). A escolha fica salva no navegador. */
export const COLUMNS: ColumnDef[] = [
  { id: 'email', label: 'E-mail', width: 200, render: (c) => plain(c.email) },
  { id: 'phone', label: 'Telefone', width: 150, render: (c) => plain(c.phone) },
  { id: 'company', label: 'Empresa', width: 160, render: (c) => plain(c.companyName ?? '') },
  { id: 'jobTitle', label: 'Cargo', width: 140, render: (c) => plain(c.jobTitle) },
  { id: 'document', label: 'CPF/CNPJ', width: 170, render: (c) => plain(c.document ? formatDocument(c.document) : '') },
  { id: 'city', label: 'Cidade', width: 130, render: (c) => plain(c.city) },
  { id: 'state', label: 'UF', width: 60, render: (c) => plain(c.state) },
  { id: 'country', label: 'País', width: 100, render: (c) => plain(c.country) },
  { id: 'instagram', label: 'Instagram', width: 150, render: (c) => plain(c.instagram ? `@${c.instagram}` : '') },
  {
    id: 'followers',
    label: 'Seguidores',
    width: 110,
    render: (c) => plain(c.followers === null ? '' : c.followers.toLocaleString('pt-BR')),
  },
  { id: 'tags', label: 'Marcadores', width: 180, render: (c, tags) => <TagBadges ids={c.tagIds} tags={tags} max={2} /> },
  {
    id: 'updatedAt',
    label: 'Atualizado em',
    width: 120,
    render: (c) => plain(c.updatedAt ? dateFormat.format(new Date(c.updatedAt)) : ''),
  },
];

export const DEFAULT_COLUMNS = ['email', 'phone', 'company', 'city', 'state', 'tags'];
export const COLUMNS_KEY = 'smarthub.contacts.columns';
