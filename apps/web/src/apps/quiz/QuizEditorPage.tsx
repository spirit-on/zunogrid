import { ActionIcon, Alert, Button, Center, CloseButton, Group, Loader, Paper, Radio, Select, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router';
import { QUIZ_DEFAULT_SECONDS, QUIZ_LIMITS as L, QUIZ_SECONDS, type QuizInput, type QuizQuestion } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';

export const OPTION_COLORS = ['teal', 'orange', 'indigo', 'pink'];
export const LETTERS = ['A', 'B', 'C', 'D'];
export const optionStyle = (i: number) =>
  ({
    '--opt': `var(--mantine-color-${OPTION_COLORS[i]}-6)`,
    '--opt-light': `var(--mantine-color-${OPTION_COLORS[i]}-light)`,
  }) as CSSProperties;

const blank = (): QuizQuestion => ({ text: '', options: ['', ''], correct: 0, seconds: QUIZ_DEFAULT_SECONDS });

/** O que falta para salvar (a mesma regra do servidor, para avisar antes). */
function problemOf(input: QuizInput): string | null {
  if (!input.title.trim()) return 'Dê um título ao quiz.';
  for (const [i, q] of input.questions.entries()) {
    const n = `Pergunta ${i + 1}`;
    if (!q.text.trim()) return `${n}: escreva a pergunta.`;
    if (q.options.some((o) => !o.trim())) return `${n}: preencha todas as alternativas (ou tire as vazias).`;
    if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== q.options.length) return `${n}: há alternativas repetidas.`;
  }
  return null;
}

/** Criar (#/o/:orgKey/quiz/novo) ou editar (#/o/:orgKey/quiz/:quizId/editar) um quiz. */
export function QuizEditorPage() {
  const { quizId } = useParams();
  const { token } = useSession();
  const { org } = useOrg();
  const navigate = useNavigate();
  const listPath = `/o/${org.key}/quiz`;
  const [input, setInput] = useState<QuizInput | null>(quizId ? null : { title: '', questions: [blank()] });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!quizId) return;
    api.getQuiz(token, quizId).then((q) => setInput({ title: q.title, questions: q.questions }), (err) => setError(errorMessage(err)));
  }, [token, quizId]);

  const header = <HeaderTitle back={{ to: listPath, label: 'Quizzes' }} icon={<AppIcon app="quiz" size={28} />} title={quizId ? 'Editar quiz' : 'Novo quiz'} />;
  if (!input) {
    return (
      <GridPage left={header}>
        {error ? (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        ) : (
          <Center py="xl">
            <Loader />
          </Center>
        )}
      </GridPage>
    );
  }

  const setQuestion = (index: number, patch: Partial<QuizQuestion>) =>
    setInput((v) => v && { ...v, questions: v.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) });
  const move = (index: number, delta: -1 | 1) =>
    setInput((v) => {
      if (!v) return v;
      const list = [...v.questions];
      const [q] = list.splice(index, 1);
      list.splice(index + delta, 0, q!);
      return { ...v, questions: list };
    });
  const problem = problemOf(input);

  const save = async () => {
    setTried(true);
    if (problem) return;
    setSaving(true);
    setError(null);
    try {
      const clean: QuizInput = { title: input.title.trim(), questions: input.questions.map((q) => ({ ...q, text: q.text.trim(), options: q.options.map((o) => o.trim()) })) };
      await api.saveQuiz(token, org.id, quizId ?? null, clean);
      navigate(listPath);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <GridPage left={header}>
      <Stack gap="md">
        <TextInput label="Título" value={input.title} maxLength={L.title} onChange={(e) => setInput({ ...input, title: e.currentTarget.value })} placeholder="Ex.: Quanto você conhece o time?" />

        {input.questions.map((q, index) => (
          <Paper key={index} withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
            <Stack gap="sm">
              <Group justify="space-between" gap="xs">
                <Title order={3} size="h5">
                  Pergunta {index + 1}
                </Title>
                <Group gap={4}>
                  <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Subir pergunta" disabled={index === 0} onClick={() => move(index, -1)}>
                    <IconArrowUp size={16} />
                  </ActionIcon>
                  <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Descer pergunta" disabled={index === input.questions.length - 1} onClick={() => move(index, 1)}>
                    <IconArrowDown size={16} />
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    className="touch-target"
                    aria-label="Excluir pergunta"
                    disabled={input.questions.length === 1}
                    onClick={() => setInput({ ...input, questions: input.questions.filter((_, i) => i !== index) })}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                </Group>
              </Group>
              <Textarea aria-label={`Texto da pergunta ${index + 1}`} placeholder="Escreva a pergunta" autosize minRows={2} maxLength={L.question} value={q.text} onChange={(e) => setQuestion(index, { text: e.currentTarget.value })} />
              <Radio.Group value={String(q.correct)} onChange={(v) => setQuestion(index, { correct: Number(v) })} label="Alternativas" description="Marque a certa.">
                <Stack gap="xs" mt="xs">
                  {q.options.map((option, oi) => (
                    <Group key={oi} gap="xs" wrap="nowrap" style={optionStyle(oi)}>
                      <Radio value={String(oi)} aria-label={`Alternativa ${LETTERS[oi]} é a certa`} color="teal" />
                      <TextInput
                        style={{ flex: 1 }}
                        aria-label={`Alternativa ${LETTERS[oi]}`}
                        placeholder={`Alternativa ${LETTERS[oi]}`}
                        maxLength={L.option}
                        value={option}
                        leftSection={
                          <Text fw={700} c={`${OPTION_COLORS[oi]}.7`}>
                            {LETTERS[oi]}
                          </Text>
                        }
                        onChange={(e) => setQuestion(index, { options: q.options.map((o, i) => (i === oi ? e.currentTarget.value : o)) })}
                      />
                      {q.options.length > L.optionsMin && (
                        <CloseButton
                          className="touch-target"
                          aria-label={`Tirar a alternativa ${LETTERS[oi]}`}
                          onClick={() =>
                            setQuestion(index, {
                              options: q.options.filter((_, i) => i !== oi),
                              correct: q.correct === oi ? 0 : q.correct > oi ? q.correct - 1 : q.correct,
                            })
                          }
                        />
                      )}
                    </Group>
                  ))}
                </Stack>
              </Radio.Group>
              <Group justify="space-between" gap="sm" align="flex-end">
                {q.options.length < L.options ? (
                  <Button variant="subtle" leftSection={<IconPlus size={16} />} onClick={() => setQuestion(index, { options: [...q.options, ''] })}>
                    Alternativa
                  </Button>
                ) : (
                  <span />
                )}
                <Select
                  label="Tempo"
                  w={170}
                  data={QUIZ_SECONDS.map((s) => ({ value: String(s), label: `${s} segundos` }))}
                  value={String(q.seconds)}
                  allowDeselect={false}
                  onChange={(v) => setQuestion(index, { seconds: Number(v) })}
                />
              </Group>
            </Stack>
          </Paper>
        ))}

        {input.questions.length < L.questions && (
          <Button variant="default" leftSection={<IconPlus size={18} />} onClick={() => setInput({ ...input, questions: [...input.questions, blank()] })}>
            Adicionar pergunta
          </Button>
        )}

        {tried && problem && (
          <Alert color="orange" variant="light">
            {problem}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={() => navigate(listPath)}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            Salvar quiz
          </Button>
        </Group>
      </Stack>
    </GridPage>
  );
}
