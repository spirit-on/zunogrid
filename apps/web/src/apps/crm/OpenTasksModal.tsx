import { Button, Group, Modal, Stack, Text } from '@mantine/core';

/** Aviso ao mudar de etapa com tarefas em aberto. Não bloqueia: venda real nem sempre segue o roteiro. */
export function OpenTasksModal({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: { title: string; count: number; stage: string } | null;
  onCancel(): void;
  onConfirm(): void;
}) {
  return (
    <Modal
      opened={!!pending}
      onClose={onCancel}
      title="Ainda há tarefas em aberto"
      centered
      radius="sm"
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="md">
        <Text size="sm">
          {pending?.title} tem {pending?.count === 1 ? '1 tarefa em aberto' : `${pending?.count} tarefas em aberto`}. Mover para{' '}
          <b>{pending?.stage}</b> mesmo assim? As tarefas continuam na oportunidade.
        </Text>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel}>
            Cancelar
          </Button>
          <Button onClick={onConfirm} data-autofocus>
            Mover mesmo assim
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
