/**
 * "(n)" no título da aba: soma das fontes (não lidas das Conversas + notificações da central). Cada fonte manda o
 * próprio número; o título mostra a soma (sem duas fontes brigando pelo mesmo prefixo).
 */
const counts = new Map<string, number>();

export function setTitleCount(source: string, count: number) {
  counts.set(source, Math.max(0, count));
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const base = document.title.replace(/^\(\d+\+?\) /, '');
  document.title = total ? `(${total > 99 ? '99+' : total}) ${base}` : base;
}
