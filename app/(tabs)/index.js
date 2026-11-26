import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { signOut } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { clearLastChat, loadLastChat } from '../../lib/storage';

export default function HomeTab() {
  const user = auth.currentUser;
  const router = useRouter();
  const [lastChat, setLastChat] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadLastChat().then((saved) => {
        if (active) setLastChat(saved);
      });
      return () => {
        active = false;
      };
    }, [])
  );

  async function handleLogout() {
    await clearLastChat();
    await signOut(auth);
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>
        Welcome{user?.displayName ? `, ${user.displayName}` : ''}
      </Text>
      <Text style={styles.subtitle}>{user?.email}</Text>

      {lastChat ? (
        <Pressable
          style={styles.resumeCard}
          onPress={() =>
            router.push({
              pathname: '/chat/[chatId]',
              params: {
                chatId: lastChat.chatId,
                otherUid: lastChat.otherUid,
                name: lastChat.name,
                email: lastChat.email,
              },
            })
          }
        >
          <Text style={styles.resumeLabel}>Resume Last Chat</Text>
          <Text style={styles.resumeTarget}>
            {lastChat.name || lastChat.email || lastChat.chatId}
          </Text>
        </Pressable>
      ) : null}

      <Pressable style={styles.button} onPress={handleLogout}>
        <Text style={styles.buttonText}>Log Out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fff',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    color: '#6b7280',
    marginBottom: 20,
  },
  resumeCard: {
    width: '100%',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
    marginBottom: 20,
  },
  resumeLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6b7280',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  resumeTarget: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
  },
  button: {
    backgroundColor: '#111827',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  buttonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
});

