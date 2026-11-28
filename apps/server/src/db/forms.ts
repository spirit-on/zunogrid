import { orgRepository } from './repository';

/**
 * Formulários (app Formulários). `campos`: JSON com a lista de FormField. `aceita_respostas`: SIM liga o link aberto.
 * `tema`: JSON (FormTheme). `capa`: data URL da imagem do topo (até 45 mil caracteres) ou vazio.
 * `token`: do link aberto, em texto puro (o link precisa poder ser copiado de novo; ele só dá acesso a responder).
 */
export const forms = orgRepository('formularios', [
  'id',
  'org_id',
  'nome',
  'descricao',
  'campos',
  'aceita_respostas',
  'token',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
  'tema',
  'capa',
] as const);

/**
 * Links individuais, enviados das oportunidades do CRM. Guardam uma cópia do formulário (`modelo_nome`,
 * `modelo_descricao`, `campos`), para que editá-lo não mude o que o cliente já recebeu.
 * `status`: ABERTO, RESPONDIDO ou CANCELADO (expirado = ABERTO com `expira_em` no passado).
 * `respostas`: JSON (FormAnswer[]). `arquivos`: JSON `[{id, fieldId, name, size}]` dos anexos enviados pelo link.
 */
export const formLinks = orgRepository('formularios_links', [
  'id',
  'org_id',
  'formulario_id',
  'oportunidade_id',
  'modelo_nome',
  'modelo_descricao',
  'campos',
  'token',
  'expira_em',
  'status',
  'criado_em',
  'criado_por',
  'respondido_em',
  'respostas',
  'arquivos',
] as const);

/**
 * Respostas de um formulário: do link aberto (`link_id` vazio) ou de um link individual (`link_id` e
 * `oportunidade_id`). `respostas`: JSON (FormAnswer[], com a pergunta copiada).
 */
export const formResponses = orgRepository('formularios_respostas', [
  'id',
  'org_id',
  'formulario_id',
  'link_id',
  'oportunidade_id',
  'respostas',
  'enviado_em',
] as const);

export type FormRow = NonNullable<Awaited<ReturnType<typeof forms.byId>>>;
export type FormLinkRow = NonNullable<Awaited<ReturnType<typeof formLinks.byId>>>;
export type FormResponseRow = NonNullable<Awaited<ReturnType<typeof formResponses.byId>>>;
