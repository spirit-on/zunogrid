import { Alert, Anchor, Button, Stack, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { RESET_CODE_LENGTH } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { normalizeEmail, validateEmail } from './validation';

/** Passo 1 da redefinição (e do primeiro acesso): pedir o código por e-mail. */
export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const firstAccess = params.get('primeiro-acesso') === '1';
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const form = useForm({
    initialValues: { email: params.get('email') ?? '' },
    validate: { email: validateEmail },
  });

  const handleSubmit = form.onSubmit(async ({ email }) => {
    setError(null);
    setSubmitting(true);
    try {
      const normalized = normalizeEmail(email);
      await api.requestPasswordReset({ email: normalized });
      const next = new URLSearchParams({ email: normalized });
      if (firstAccess) next.set('primeiro-acesso', '1');
      navigate(`/redefinir-senha?${next}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Stack gap="lg">
      <div>
        <Title order={3}>{firstAccess ? 'Primeiro acesso' : 'Esqueceu a senha?'}</Title>
        <Text size="sm" c="dimmed" mt={4}>
          Informe o e-mail cadastrado. Vamos enviar um código de {RESET_CODE_LENGTH} dígitos para você{' '}
          {firstAccess ? 'criar' : 'definir uma nova'} senha.
        </Text>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {error && (
            <Alert color="red" variant="light" role="alert">
              {error}
            </Alert>
          )}

          <TextInput
            label="E-mail"
            placeholder="voce@exemplo.com"
            type="email"
            autoComplete="email"
            autoFocus
            {...form.getInputProps('email')}
          />

          <Button type="submit" fullWidth radius="sm" loading={submitting}>
            Enviar código
          </Button>
        </Stack>
      </form>

      <Anchor component={Link} to="/login" size="sm" ta="center" className="touch-target">
        Voltar para o login
      </Anchor>
    </Stack>
  );
}
