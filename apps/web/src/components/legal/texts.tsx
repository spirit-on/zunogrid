import { Anchor, List, Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

/*
 * Política de Privacidade e Termos de Uso do Zunogrid.
 * RASCUNHO redigido a partir do que o sistema faz de fato (ver CLAUDE.md). Precisa de revisão jurídica antes de
 * valer. Ao mudar o que o sistema coleta ou com quem compartilha, atualize aqui e a data abaixo.
 */
export const LEGAL_UPDATED_AT = '29 de novembro de 2026';
const CONTACT = 'atendimento@spiriton.com.br';

const Mail = () => <Anchor href={`mailto:${CONTACT}`}>{CONTACT}</Anchor>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={6} component="section">
      <Title order={3} size="h5">
        {title}
      </Title>
      {children}
    </Stack>
  );
}

const P = ({ children }: { children: ReactNode }) => (
  <Text size="sm" lh={1.6}>
    {children}
  </Text>
);

const L = ({ items }: { items: ReactNode[] }) => (
  <List size="sm" spacing={4} lh={1.6}>
    {items.map((item, i) => (
      <List.Item key={i}>{item}</List.Item>
    ))}
  </List>
);

export function PrivacyPolicy() {
  return (
    <Stack gap="lg">
      <P>
        Esta política explica como o Zunogrid, plataforma de gestão desenvolvida e operada pela Spiriton, trata dados
        pessoais, de acordo com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018, LGPD).
      </P>

      <Section title="1. Quem trata os dados">
        <P>
          A Spiriton é a <b>controladora</b> dos dados das contas de acesso (quem usa o Zunogrid). Os dados que cada
          organização cliente registra na plataforma (contatos, oportunidades, anexos, documentos e respostas de formulários)
          pertencem a ela: a organização é a <b>controladora</b> desses dados e a Spiriton atua como{' '}
          <b>operadora</b>, tratando-os apenas para prestar o serviço.
        </P>
      </Section>

      <Section title="2. Quais dados coletamos">
        <L
          items={[
            <>
              <b>Conta de acesso:</b> nome e e-mail, cadastrados pelo administrador. A senha nunca é guardada: só um
              resumo criptográfico (hash) dela.
            </>,
            <>
              <b>Perfil:</b> o que você mesmo preencher em &quot;Meu perfil&quot; (nome público, foto, pronome, bio e a
              gravação de como se fala o seu nome), visível para as pessoas das organizações de que você participa.
            </>,
            <>
              <b>Uso da plataforma:</b> o que você e sua organização registram, como contatos (nome, e-mail, telefone,
              CPF/CNPJ, endereço, redes sociais), oportunidades, tarefas, notas, anexos e formulários.
            </>,
            <>
              <b>Documentos:</b> o texto e as imagens das páginas, com o histórico de edições necessário para várias
              pessoas escreverem ao mesmo tempo, e, enquanto a página está aberta, o nome e a posição do cursor de quem
              está nela (visíveis para quem abre a mesma página). Páginas privadas só são mostradas a quem as criou.
            </>,
            <>
              <b>Conversas:</b> as mensagens, reações e arquivos (fotos, vídeos, áudios, inclusive mensagens de voz
              gravadas e a transcrição delas, e documentos) trocados nos canais e conversas diretas, quem leu até onde e seu status (online,
              ausente, não perturbe e a frase que você escrever), visível para as pessoas da sua organização.
              Conversas privadas e diretas só são mostradas a quem participa delas.
            </>,
            <>
              <b>Reuniões:</b> as salas da organização (nome e quem criou) e, de quem entra por um link de convidado, o
              nome que a pessoa digitar. O áudio, o vídeo e a tela compartilhada vão direto entre os participantes e
              o servidor de chamadas e <b>não são gravados</b>; o chat da chamada também não fica guardado (só quem está nela vê, enquanto está). O fundo desfocado ou a imagem de fundo são feitos no
              seu aparelho; a imagem que você escolher fica só no seu navegador.
            </>,
            <>
              <b>Feed (Conversas):</b> as publicações, fotos, vídeos, reações, comentários, respostas e curtidas,
              visíveis para todos os membros da organização. Vídeos do YouTube citados numa publicação mostram a
              miniatura do próprio YouTube e, só quando você toca para assistir, carregam o player dele (pelo domínio
              sem cookies, youtube-nocookie.com), sujeito à política do Google.
            </>,
            <>
              <b>RH:</b> a ficha de cada pessoa que a organização cadastrar (nome, cargo, departamento, filial, gestor,
              data de admissão, aniversário só com dia e mês, telefone de trabalho, local, tipo de contrato e os projetos
              em que trabalha), o perfil profissional que a própria pessoa preencher (resumo, skills, formação,
              experiência, links de redes sociais e o currículo em arquivo), os dados pessoais (e-mail e telefone
              pessoais, endereço e contato de emergência) e as ausências (tipo, datas e observação). Todos os membros
              veem o diretório, o perfil profissional e as ausências aprovadas; o currículo, só a pessoa, os gestores
              acima dela e o Administrador do app; os dados pessoais e o tipo de contrato, só a pessoa e o
              Administrador do app; o motivo de atestados e licenças, só a própria pessoa, o gestor dela e o
              Administrador do app (os colegas veem apenas &quot;Ausente&quot;). Não guardamos documentos de
              identidade, salários nem dados de saúde além do tipo de ausência.
            </>,
            <>
              <b>Desempenho:</b> os ciclos de avaliação, as metas que cada pessoa define, a autoavaliação e a avaliação
              do gestor (conceitos e comentários), os feedbacks (elogios, pontos de melhoria e o que clientes disseram
              da pessoa, com o nome do cliente) e os pedidos de feedback. A avaliação do gestor só aparece para a pessoa
              quando o ciclo encerra; feedbacks privados e avaliações ficam só com a pessoa, quem escreveu, os gestores
              acima dela e o Administrador do app.
            </>,
            <>
              <b>Flow:</b> as listas de prospecção que a organização importa (nome, telefone, e-mail e empresa de pessoas,
              inclusive de fora do Zunogrid), as mensagens enviadas e as respostas recebidas, e a lista "Não contatar" de
              quem pediu para sair. O WhatsApp é enviado pela conta da organização num provedor que ela mesma contrata
              (hoje, a uazapi), com quem as mensagens e os números são compartilhados; os e-mails saem pelo nosso
              provedor de e-mail, com link de descadastro. A organização é responsável por ter base legal para contatar
              essas pessoas.
            </>,
            <>
              <b>Agenda:</b> os eventos (título, horário, local, descrição), quem foi convidado (inclusive e-mails de
              pessoas de fora da organização, que recebem o convite por e-mail com o arquivo .ics) e as respostas e
              sugestões de horário de cada um. Membros da organização veem a agenda uns dos outros; evento privado
              aparece para os outros só como "Ocupado".
            </>,
            <>
              <b>Notificações:</b> os avisos da central (o sino: o que aconteceu nos apps, com o título e um trecho, guardados
              por cerca de 3 meses), as suas preferências de push e, se você ativar, o endereço de notificação do seu
              navegador ou celular, usado só para mandar esses avisos.
            </>,
            <>
              <b>Formulários públicos:</b> as respostas e os arquivos enviados por quem preenche um formulário
              compartilhado por uma organização.
            </>,
            <>
              <b>Segurança:</b> registros de sessão e de tentativas de acesso, usados para proteger as contas.
            </>,
          ]}
        />
      </Section>

      <Section title="3. Para que usamos">
        <L
          items={[
            'Permitir o acesso à plataforma e manter sua sessão.',
            'Prestar o serviço contratado pela sua organização.',
            'Enviar e-mails e notificações do próprio serviço: códigos de acesso, menções, mensagens não lidas e avisos de formulários respondidos.',
            'Proteger as contas contra acessos indevidos (por exemplo, bloqueio após várias senhas erradas).',
          ]}
        />
        <P>
          Não vendemos dados, não fazemos publicidade e não usamos ferramentas de rastreamento ou análise de
          comportamento.
        </P>
      </Section>

      <Section title="4. Bases legais">
        <P>
          Tratamos dados para executar o contrato com a organização cliente, cumprir obrigações legais e, no caso da
          segurança das contas, por legítimo interesse. Quem responde a um formulário público envia os dados por
          vontade própria, para a finalidade indicada pela organização que o compartilhou.
        </P>
      </Section>

      <Section title="5. Com quem compartilhamos">
        <L
          items={[
            <>
              <b>Google:</b> a plataforma roda no Google Cloud / Firebase (hospedagem, banco de dados Firestore,
              login, funções e armazenamento de arquivos), na região de São Paulo, onde os dados e arquivos ficam
              guardados.
            </>,
            <>
              <b>Chamadas (Reuniões e Conversas):</b> o áudio e o vídeo das reuniões e das chamadas feitas pelas
              Conversas passam por um servidor de chamadas próprio
              da Spiriton (LiveKit), hospedado na Contabo, na Europa. Ele recebe o nome de quem está na
              chamada (sem e-mail) e repassa a mídia em tempo real, sem gravar.
            </>,
            <>
              <b>Envio de e-mails:</b> o provedor de e-mail transacional (Resend) recebe o destinatário e o conteúdo
              da mensagem.
            </>,
            <>
              <b>Transcrição de áudios:</b> se você deixar ligada (padrão; desliga no seu status em Conversas), enquanto
              você grava uma mensagem de voz o próprio navegador a transcreve, usando o serviço de voz dele (Google no
              Chrome, Apple no Safari). O texto vai junto com o áudio para quem está na conversa.
            </>,
            <>
              <b>Notificações no aparelho:</b> quando você as ativa, o aviso de mensagem nova (remetente e começo do
              texto) passa pelo serviço de notificações do seu navegador ou sistema (Google, Mozilla, Apple ou
              Microsoft) até chegar ao seu aparelho.
            </>,
            <>
              <b>ViaCEP:</b> ao preencher um endereço, só o CEP digitado é consultado, direto do seu navegador.
            </>,
            'Autoridades, quando a lei exigir.',
          ]}
        />
        <P>Esses serviços podem guardar dados fora do Brasil, com as garantias previstas na LGPD.</P>
      </Section>

      <Section title="6. Armazenamento e segurança">
        <P>
          Os arquivos não têm link público: o download passa pela plataforma, que confere quem está pedindo. As
          senhas ficam no serviço de login do Firebase (nunca em texto puro) e os códigos de acesso, só como hash; o
          acesso de cada pessoa depende da organização da qual ela faz parte e pode ser cortado a qualquer momento.
        </P>
      </Section>

      <Section title="7. Por quanto tempo guardamos">
        <P>
          Os dados ficam guardados enquanto a organização usar o serviço ou até serem excluídos por ela. Quando a
          organização desinstala um aplicativo, os dados dele (inclusive os arquivos) são apagados de vez 30 dias
          depois; até lá, reinstalar recupera tudo. Códigos de acesso valem 15 minutos. Arquivos excluídos são apagados
          na hora.
        </P>
      </Section>

      <Section title="8. Armazenamento no navegador">
        <P>
          Não usamos cookies de rastreamento. O navegador guarda apenas o que o app precisa para funcionar: a sessão
          de acesso e preferências como o tema claro ou escuro.
        </P>
      </Section>

      <Section title="9. Seus direitos">
        <P>
          Você pode pedir confirmação do tratamento, acesso, correção, anonimização, portabilidade ou exclusão dos seus
          dados, além de informações sobre compartilhamento (art. 18 da LGPD). Se os dados foram registrados por uma
          organização, encaminharemos o pedido a ela, que é quem decide sobre eles.
        </P>
      </Section>

      <Section title="10. Contato">
        <P>
          Para dúvidas ou pedidos sobre seus dados, escreva para <Mail />.
        </P>
      </Section>

      <Section title="11. Mudanças nesta política">
        <P>Podemos atualizar esta política. A data da última atualização fica no topo desta página.</P>
      </Section>
    </Stack>
  );
}

export function TermsOfUse() {
  return (
    <Stack gap="lg">
      <P>
        Estes termos regem o uso do Zunogrid, plataforma de gestão desenvolvida e operada pela Spiriton. Ao usar a
        plataforma, você concorda com eles.
      </P>

      <Section title="1. O serviço">
        <P>
          O Zunogrid reúne aplicativos de gestão (como CRM, contatos e formulários) para organizações clientes da
          Spiriton. Os recursos podem mudar com o tempo, e novos aplicativos podem ser incluídos ou retirados.
        </P>
      </Section>

      <Section title="2. Contas de acesso">
        <L
          items={[
            'O acesso é pessoal e liberado pelo administrador da sua organização. Não há cadastro aberto.',
            'Você é responsável por manter sua senha em segredo e pelo que for feito com sua conta.',
            <>
              Ao suspeitar de uso indevido, troque a senha e avise o administrador ou escreva para <Mail />.
            </>,
          ]}
        />
      </Section>

      <Section title="3. Uso aceitável">
        <P>Não é permitido:</P>
        <L
          items={[
            'usar a plataforma para atividades ilegais, fraude, spam ou assédio;',
            'enviar arquivos com vírus ou conteúdo que viole direitos de terceiros;',
            'tentar acessar dados de outras organizações ou burlar os controles de acesso;',
            'coletar, por formulários, dados que a organização não tenha base legal para tratar.',
          ]}
        />
      </Section>

      <Section title="4. Dados da organização">
        <P>
          Os dados que a organização registra são dela. Ela é responsável pelo que registra, inclusive pelos dados
          pessoais de seus contatos e de quem responde aos seus formulários, e por ter base legal para tratá-los. A
          Spiriton trata esses dados só para prestar o serviço, como descrito na Política de Privacidade.
        </P>
      </Section>

      <Section title="5. Disponibilidade">
        <P>
          Trabalhamos para manter a plataforma disponível, mas ela depende de serviços de terceiros (como o Google) e
          pode passar por interrupções ou manutenções. Recomendamos manter cópia das informações essenciais.
        </P>
      </Section>

      <Section title="6. Propriedade intelectual">
        <P>
          A marca Zunogrid, o software e o design da plataforma pertencem à Spiriton. O uso da plataforma não transfere
          nenhum desses direitos.
        </P>
      </Section>

      <Section title="7. Responsabilidade">
        <P>
          A Spiriton não responde por danos causados por uso indevido da plataforma, por conteúdo registrado pelas
          organizações ou por falhas de serviços de terceiros, nos limites permitidos pela lei.
        </P>
      </Section>

      <Section title="8. Suspensão">
        <P>
          O acesso pode ser suspenso em caso de violação destes termos ou por pedido da organização à qual a conta
          pertence.
        </P>
      </Section>

      <Section title="9. Mudanças e lei aplicável">
        <P>
          Estes termos podem ser atualizados; a data da última atualização fica no topo desta página. Eles seguem as
          leis do Brasil. Dúvidas: <Mail />.
        </P>
      </Section>
    </Stack>
  );
}
