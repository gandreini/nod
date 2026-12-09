import { CreditCard, KeyRound, Vault } from '../ui/icons';
import { useState } from 'react';
import { Alert } from 'react-native';
import { errorText } from '../connection/api';
import type { VaultListEntry } from '../connection/contracts';
import { Empty, Group, Loaded, Notice, Page, Row, SectionTitle } from '../ui/ui';
import { useRequest, useResource } from './use-resource';

function site(origin: string) {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

export function VaultScreen() {
  const send = useRequest();
  const entries = useResource<VaultListEntry[]>('/api/vault');
  const [error, setError] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const logins = (entries.data ?? []).filter((entry) => entry.kind === 'login');
  const cards = (entries.data ?? []).filter((entry) => entry.kind === 'card');

  function confirm(title: string, body: string, path: string, after: () => void) {
    if (deleting) return;
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setError(undefined);
          setDeleting(path);
          try {
            await send(path, 'DELETE');
          } catch (problem) {
            setError(`${title.replace(/\?$/, '')} failed: ${errorText(problem)}`);
          } finally {
            setDeleting(undefined);
            after();
          }
        },
      },
    ]);
  }

  const removeEntry = (entry: VaultListEntry) =>
    confirm(
      'Delete this item?',
      `${entry.label} is removed from Nod. Nod can't use it again until you save it again.`,
      `/api/vault/${encodeURIComponent(entry.id)}`,
      entries.reload,
    );

  const empty = !logins.length && !cards.length;

  return (
    <Page title="Vault" back refreshing={entries.loading} onRefresh={() => void entries.reload()}>
      {error ? <Notice text={error} /> : null}
      {empty && entries.data ? (
        <Empty
          fill
          icon={Vault}
          title="Nothing saved yet"
          body="Logins and cards you save in Nod show up here."
        />
      ) : null}
      <Loaded resource={entries} label="Vault">
        {() => (
          <>
            {logins.length ? (
              <>
                <SectionTitle count={logins.length}>Logins</SectionTitle>
                <Group>
                  {logins.map((entry, index) => (
                    <Row
                      key={entry.id}
                      first={index === 0}
                      icon={KeyRound}
                      title={entry.label}
                      detail={[entry.username || entry.usernameHint, site(entry.origin)]
                        .filter(Boolean)
                        .join(' · ')}
                      onPress={() => removeEntry(entry)}
                    />
                  ))}
                </Group>
              </>
            ) : null}
            {cards.length ? (
              <>
                <SectionTitle count={cards.length}>Cards</SectionTitle>
                <Group>
                  {cards.map((entry, index) =>
                    entry.kind === 'card' ? (
                      <Row
                        key={entry.id}
                        first={index === 0}
                        icon={CreditCard}
                        title={entry.label}
                        detail={`${entry.brand} •••• ${entry.last4} · ${String(entry.expiryMonth).padStart(2, '0')}/${String(entry.expiryYear).slice(-2)}`}
                        onPress={() => removeEntry(entry)}
                      />
                    ) : null,
                  )}
                </Group>
              </>
            ) : null}
          </>
        )}
      </Loaded>
    </Page>
  );
}
