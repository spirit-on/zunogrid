/**
 * Ponte com o app de desktop (Electron, `apps/desktop`): o `preload` põe `window.zunogridDesktop`. No navegador, nada
 * disso existe e tudo aqui vira "não faz nada".
 */
export interface DesktopBridge {
  version: string;
  platform: 'win32' | 'darwin' | 'linux';
  /** Contador no ícone (dock/barra de tarefas) e na bandeja. */
  setBadge(count: number): void;
  /** Notificação do sistema (o app mostra só se a janela não estiver em foco). */
  notify(n: { title: string; body: string; path: string; tag: string }): void;
  /** Clique numa notificação ou link `zunogrid://`: abrir este caminho. */
  onNavigate(cb: (path: string) => void): () => void;
}

declare global {
  interface Window {
    zunogridDesktop?: DesktopBridge;
  }
}

export const desktop = (): DesktopBridge | null => (typeof window !== 'undefined' ? (window.zunogridDesktop ?? null) : null);
export const isDesktopApp = () => !!desktop();
