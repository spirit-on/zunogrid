import { createContext, useContext } from 'react';
import { Outlet } from 'react-router';
import type { Contact, ContactSummary, ContactTag } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useList } from '../../entities/useList';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';

interface ContactsValue {
  contacts: ReturnType<typeof useList<ContactSummary>>;
  tags: ReturnType<typeof useList<ContactTag>>;
}
const ContactsContext = createContext<ContactsValue | null>(null);

export function useContacts(): ContactsValue {
  const ctx = useContext(ContactsContext);
  if (!ctx) throw new Error('useContacts precisa estar dentro de <ContactsLayout>.');
  return ctx;
}

/** Converte o contato completo (do salvar/abrir) no resumo usado pela lista. */
export function toSummary({ photo, notes, ...rest }: Contact): ContactSummary {
  void notes;
  return { ...rest, hasPhoto: !!photo };
}

/** Rotas #/o/:orgKey/contatos/*: carrega contatos e marcadores da org uma vez para lista e ficha. */
export function ContactsLayout() {
  return (
    <AppGate app="contatos">
      <ContactsData />
    </AppGate>
  );
}

function ContactsData() {
  const { token } = useSession();
  const { org } = useOrg();
  const contacts = useList(() => api.listContacts(token, org.id), [token, org.id], `contacts.${org.id}`);
  const tags = useList(() => api.listContactTags(token, org.id), [token, org.id], `contactTags.${org.id}`);
  return (
    <ContactsContext.Provider value={{ contacts, tags }}>
      <Outlet />
    </ContactsContext.Provider>
  );
}
