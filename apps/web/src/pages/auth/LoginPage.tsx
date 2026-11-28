import { Alert, Anchor, Button, Group, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { auth, errorMessage } from '../../api';
import { useAuth } from '../../auth/useAuth';
import { normalizeEmail, validateEmail } from './validation';

/** Aviso da mudança do login (senhas passaram a ser guardadas pelo Zunogrid; todos redefinem). Some sozinho. */
const LOGIN_NOTICE_UNTIL = '2027-01-15';
const showLoginNotice = () => new Date().toISOString().slice(0, 10) < LOGIN_NOTICE_UNTIL;

export function LoginPage() {
  const { signIn, bootError, clearBootError } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(bootError);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => clearBootError(), [clearBootError]);

  const form = useForm({
    initialValues: { email: '', password: '' },
    validate: {
      email: validateEmail,
      password: (value) => (value ? null : 'Informe sua senha'),
    },
  });

  const handleSubmit = form.onSubmit(async ({ email, password }) => {
    setError(null);
    setSubmitting(true);
    try {
      signIn(await auth.loginWithPassword({ email: normalizeEmail(email), password }));
      navigate('/organizacoes', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      form.setFieldValue('password', '');
    } finally {
      setSubmitting(false);
    }
  });

  const forgotLink = (firstAccess: boolean) => {
    const params = new URLSearchParams();
    const email = form.values.email.trim();
    if (email) params.set('email', email);
    if (firstAccess) params.set('primeiro-acesso', '1');
    const query = params.toString();
    return `/esqueci-senha${query ? `?${query}` : ''}`;
  };

  return (
    <Stack gap="lg">
      <div>
        <Title order={3}>Entrar</Title>
        <Text size="sm" c="dimmed" mt={4}>
          Acesse o Zunogrid com sua conta.
        </Text>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {showLoginNotice() && (
            <Alert color="brand" variant="light">
              Mudamos o login. Se é seu primeiro acesso depois da atualização, use "Esqueci a senha".
            </Alert>
          )}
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

          <div>
            <PasswordInput
              label="Senha"
              placeholder="Sua senha"
              autoComplete="current-password"
              {...form.getInputProps('password')}
            />
            <Group justify="flex-end" mt={4}>
              <Anchor component={Link} to={forgotLink(false)} size="sm" className="touch-target">
                Esqueceu a senha?
              </Anchor>
            </Group>
          </div>

          <Button type="submit" fullWidth radius="sm" loading={submitting}>
            Entrar
          </Button>
        </Stack>
      </form>

      <Text size="sm" c="dimmed" ta="center">
        Primeiro acesso?{' '}
        <Anchor component={Link} to={forgotLink(true)} size="sm" className="touch-target">
          Defina sua senha
        </Anchor>
      </Text>

      <Text size="sm" c="dimmed" ta="center">
        Recebeu um PIN de Quiz?{' '}
        <Anchor component={Link} to="/entrar" size="sm" className="touch-target">
          Entrar com o PIN
        </Anchor>
      </Text>
    </Stack>
  );
}
