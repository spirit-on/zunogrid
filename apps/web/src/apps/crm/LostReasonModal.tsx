import { Button, Group, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { LOST_REASONS } from '@smarthub/shared';

/** Pede o motivo da perda. "Outro" pede o detalhe. */
export function LostReasonModal({
  opened,
  dealTitle,
  onClose,
  onConfirm,
}: {
  opened: boolean;
  dealTitle: string;
  onClose(): void;
  onConfirm(reason: string): Promise<void> | void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) {
      setReason(null);
      setDetail('');
    }
  }, [opened]);
  const final = reason === 'Outro' ? detail.trim() : (reason ?? '');

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(final);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Marcar como perdida"
      centered
      radius="sm"
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="md">
        <Text size="sm">Por que {dealTitle} foi perdida? Isso ajuda a entender onde o funil vaza.</Text>
        <Select label="Motivo" placeholder="Escolha o motivo" data={[...LOST_REASONS]} value={reason} onChange={setReason} allowDeselect={false} />
        {reason === 'Outro' && (
          <TextInput label="Qual?" value={detail} onChange={(e) => setDetail(e.currentTarget.value)} maxLength={200} autoFocus />
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button color="red" onClick={confirm} loading={busy} disabled={!final}>
            Marcar como perdida
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
