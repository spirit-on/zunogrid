/** Textos da grade e do formulário, para organizações e projetos usarem os mesmos componentes. */
export interface EntityLabels {
  /** "Projetos" */
  plural: string;
  /** "Escolha um projeto para entrar." */
  choose: string;
  /** "Novo projeto" */
  create: string;
  /** "Criar projeto" */
  createAction: string;
  /** "Editar projeto" */
  edit: string;
  /** "Nenhum projeto ainda" */
  emptyTitle: string;
  emptyManager: string;
  emptyMember: string;
  /** "Buscar projeto" */
  search: string;
  /** "Nenhum projeto encontrado" */
  notFound: string;
  namePlaceholder: string;
  keyPlaceholder: string;
}

export const ORG_LABELS: EntityLabels = {
  plural: 'Organizações',
  choose: 'Escolha uma organização.',
  create: 'Nova organização',
  createAction: 'Criar organização',
  edit: 'Editar organização',
  emptyTitle: 'Nenhuma organização ainda',
  emptyManager: 'Crie a primeira organização. Depois, adicione os membros e os projetos dela.',
  emptyMember: 'Você ainda não faz parte de nenhuma organização. Peça a um administrador para adicionar você.',
  search: 'Buscar organização',
  notFound: 'Nenhuma organização encontrada',
  namePlaceholder: 'Ex.: Spiriton',
  keyPlaceholder: 'Ex.: SPIR',
};

export const PROJECT_LABELS: EntityLabels = {
  plural: 'Projetos',
  choose: 'Escolha um projeto para entrar.',
  create: 'Novo projeto',
  createAction: 'Criar projeto',
  edit: 'Editar projeto',
  emptyTitle: 'Nenhum projeto ainda',
  emptyManager: 'Crie o primeiro projeto desta organização.',
  emptyMember: 'Quando um administrador criar um projeto, ele aparece aqui.',
  search: 'Buscar projeto',
  notFound: 'Nenhum projeto encontrado',
  namePlaceholder: 'Ex.: Smart Hub Vendas',
  keyPlaceholder: 'Ex.: SHV',
};
