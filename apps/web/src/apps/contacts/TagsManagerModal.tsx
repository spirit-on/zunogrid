import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { TagsManagerModal as GenericTagsManager } from '../../components/tags/TagsManagerModal';
import { useContacts } from './ContactsLayout';

/** Marcadores dos contatos. */
export function TagsManagerModal({ opened, onClose }: { opened: boolean; onClose(): void }) {
  const { token } = useSession();
  const { tags, contacts } = useContacts();
  return (
    <GenericTagsManager
      opened={opened}
      onClose={onClose}
      tags={tags.state.status === 'ready' ? tags.state.data : []}
      createHint="de um contato"
      usedBy="contatos"
      update={(id, input) => api.updateContactTag(token, id, input)}
      remove={(id) => api.deleteContactTag(token, id)}
      onSaved={tags.upsert}
      onDeleted={(id) => {
        tags.remove(id);
        contacts.reload();
      }}
    />
  );
}
