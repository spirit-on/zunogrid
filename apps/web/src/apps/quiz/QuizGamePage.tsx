import { useNavigate, useParams } from 'react-router';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';
import { QuizPlay } from './QuizPlay';

/** Uma partida (#/o/:orgKey/quiz/partida/:gameId), para membros da org. Convidados: pages/live/LiveGuestPage. */
export function QuizGamePage() {
  const { gameId = '' } = useParams();
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const listPath = `/o/${org.key}/quiz`;
  return (
    <QuizPlay
      token={token}
      gameId={gameId}
      backPath={listPath}
      onDeleted={() => navigate(listPath, { replace: true })}
      shell={(title, body) => <GridPage left={<HeaderTitle back={{ to: listPath, label: 'Quizzes' }} icon={<AppIcon app="quiz" size={28} />} title={title ?? 'Quiz'} />}>{body}</GridPage>}
    />
  );
}
