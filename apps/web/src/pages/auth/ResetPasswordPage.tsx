import { Alert, Anchor, Button, Group, PasswordInput, PinInput, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconCheck } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { PASSWORD_MIN_LENGTH, RESET_CODE_LENGTH } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { validateNewPassword, validateResetCode } from './validation';

const RESEND_COOLDOWN_S = 30;

/** Passo 2 da redefinição: código recebido por e-mail + nova senha. */
export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const email = params.get('email');
  const firstAccess = params.get('primeiro-acesso') === '1';

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(() => Date.now() + RESEND_COOLDOWN_S * 1000);

  const form = useForm({
    initialValues: { code: '', password: '', confirmPassword: '' },
    validate: {
      code: validateResetCode,
      password: validateNewPassword,
      confirmPassword: (value, values) => (value === values.password ? null : 'As senhas não conferem'),
    },
  });

  if (!email) return <Navigate to="/esqueci-senha" replace />;

  const handleSubmit = form.onSubmit(async ({ code, password }) => {
    setError(null);
    setSubmitting(true);
    try {
      await api.resetPassword({ email, code, newPassword: password });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  });

  const handleResend = async () => {
    if (Date.now() < cooldownUntil) {
      const seconds = Math.ceil((cooldownUntil - Date.now()) / 1000);
      setResendNotice(`Aguarde ${seconds}s para pedir outro código.`);
      return;
    }
    setResendNotice(null);
    try {
      await api.requestPasswordReset({ email });
      setCooldownUntil(Date.now() + RESEND_COOLDOWN_S * 1000);
      setResendNotice('Enviamos um novo código.');
      form.setFieldValue('code', '');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (done) {
    return (
      <Stack gap="lg" align="center" ta="center">
        <ThemeIcon size={56} radius="xl" color="teal" variant="light" aria-hidden="true">
          <IconCheck size={28} stroke={2.5} />
        </ThemeIcon>
        <div>
          <Title order={3}>{firstAccess ? 'Senha criada' : 'Senha alterada'}</Title>
          <Text size="sm" c="dimmed" mt={4}>
            Agora é só entrar com {email} e a nova senha.
          </Text>
        </div>
        <Button fullWidth radius="sm" onClick={() => navigate('/login', { replace: true })}>
          Ir para o login
        </Button>
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <div>
        <Title order={3}>{firstAccess ? 'Crie sua senha' : 'Defina uma nova senha'}</Title>
        <Text size="sm" c="dimmed" mt={4}>
          Se <b>{email}</b> estiver cadastrado, você recebeu um código de {RESET_CODE_LENGTH} dígitos. Ele vale por 15
          minutos.
        </Text>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {error && (
            <Alert color="red" variant="light" role="alert">
              {error}
            </Alert>
          )}

          <div>
            <Text component="label" htmlFor="reset-code" size="sm" fw={500} display="block" mb={6}>
              Código
            </Text>
            <PinInput
              id="reset-code"
              length={RESET_CODE_LENGTH}
              type="number"
              oneTimeCode
              autoFocus
              {...form.getInputProps('code')}
            />
            {form.errors.code && (
              <Text size="xs" c="red" mt={6}>
                {form.errors.code}
              </Text>
            )}
            <Group gap={6} mt={4}>
              <Text size="sm" c="dimmed">
                Não recebeu?
              </Text>
              <Anchor component="button" type="button" size="sm" className="touch-target" onClick={handleResend}>
                Reenviar código
              </Anchor>
            </Group>
            {resendNotice && (
              <Text size="xs" c="dimmed" mt={4} aria-live="polite">
                {resendNotice}
              </Text>
            )}
          </div>

          <PasswordInput
            label="Nova senha"
            description={`Pelo menos ${PASSWORD_MIN_LENGTH} caracteres`}
            autoComplete="new-password"
            {...form.getInputProps('password')}
          />

          <PasswordInput
            label="Confirme a nova senha"
            autoComplete="new-password"
            {...form.getInputProps('confirmPassword')}
          />

          <Button type="submit" fullWidth radius="sm" loading={submitting}>
            {firstAccess ? 'Criar senha' : 'Salvar nova senha'}
          </Button>
        </Stack>
      </form>

      <Anchor component={Link} to="/login" size="sm" ta="center" className="touch-target">
        Voltar para o login
      </Anchor>
    </Stack>
  );
}
