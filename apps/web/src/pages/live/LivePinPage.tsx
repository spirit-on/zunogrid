import { Alert, Anchor, Button, PinInput, Paper, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../../api';
import { LiveShell } from './LiveShell';

/** Entrar numa sessão ao vivo pelo PIN de 6 dígitos (#/entrar), sem conta. */
export function LivePinPage() {
  const navigate = useNavigate();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (value = pin) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { invite } = await api.resolveLivePin(value);
      navigate(`/ao-vivo/${invite}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <LiveShell narrow>
      <Paper withBorder radius="sm" p={{ base: 'md', sm: 'xl' }} mt={{ base: 'md', sm: 60 }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Stack gap="md" align="center">
            <Title order={1} size="h3" ta="center">
              Entrar com o PIN
            </Title>
            <Text size="sm" c="dimmed" ta="center">
              Digite os 6 números que quem conduz está mostrando.
            </Text>
            {error && (
              <Alert color="red" variant="light" w="100%">
                {error}
              </Alert>
            )}
            <PinInput
              length={6}
              type="number"
              inputMode="numeric"
              oneTimeCode
              size="lg"
              gap={6}
              value={pin}
              onChange={setPin}
              onComplete={(v) => void submit(v)}
              aria-label="PIN"
              autoFocus
            />
            <Button type="submit" fullWidth loading={busy} disabled={pin.length !== 6}>
              Entrar
            </Button>
            <Text size="sm" c="dimmed" ta="center">
              Tem conta no Zunogrid?{' '}
              <Anchor component={Link} to="/login" size="sm" className="touch-target">
                Faça login
              </Anchor>
            </Text>
          </Stack>
        </form>
      </Paper>
    </LiveShell>
  );
}
