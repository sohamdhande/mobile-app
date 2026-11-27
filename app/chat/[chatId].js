import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { useAppState } from '../../lib/appStateContext';
import { auth, db } from '../../lib/firebase';
import { clearDraft, loadDraft, saveDraft, saveLastChat } from '../../lib/storage';

/**
 * One-on-one chat screen scoped to the deterministic pair `chatId`.
 */
export default function ChatScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const chatId = Array.isArray(params.chatId) ? params.chatId[0] : params.chatId;
  const paramOtherUid = Array.isArray(params.otherUid)
    ? params.otherUid[0]
    : params.otherUid;
  const paramName = Array.isArray(params.name) ? params.name[0] : params.name;
  const paramEmail = Array.isArray(params.email) ? params.email[0] : params.email;

  const currentUser = auth.currentUser;
  const peerUid =
    paramOtherUid ||
    (chatId ? chatId.split('_').find((id) => id !== currentUser?.uid) : undefined);

  const { setActiveChatId } = useAppState();
  const [peerName, setPeerName] = useState(paramName || '');
  const [peerEmail, setPeerEmail] = useState(paramEmail || '');
  const [messages, setMessages] = useState([]);
  const [pendingMessages, setPendingMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [draftLoaded, setDraftLoaded] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    if (!chatId) return;
    let active = true;
    loadDraft(chatId).then((savedDraft) => {
      if (!active) return;
      if (savedDraft) setText(savedDraft);
      setDraftLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [chatId]);

  useEffect(() => {
    if (!chatId || !draftLoaded) return;
    saveDraft(chatId, text);
  }, [chatId, text, draftLoaded]);

  useEffect(() => {
    if (!chatId) return;
    saveLastChat({
      chatId,
      otherUid: peerUid || '',
      name: peerName,
      email: peerEmail,
    });
  }, [chatId, peerUid, peerName, peerEmail]);

  useFocusEffect(
    useCallback(() => {
      if (!chatId) return undefined;
      setActiveChatId(chatId);
      return () => setActiveChatId(null);
    }, [chatId, setActiveChatId])
  );

  useEffect(() => {
    if (peerName || !peerUid) return;
    let active = true;
    getDoc(doc(db, 'users', peerUid))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data();
        setPeerName(data.name || '');
        setPeerEmail(data.email || '');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [peerName, peerUid]);

  useEffect(() => {
    if (!chatId) {
      setLoading(false);
      return;
    }

    const messagesQuery = query(
      collection(db, 'chats', chatId, 'messages'),
      orderBy('createdAt', 'asc')
    );

    const unsubscribe = onSnapshot(
      messagesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((msgDoc) => ({
          id: msgDoc.id,
          ...msgDoc.data(),
        }));
        setMessages(list);
        setError('');
        setLoading(false);
      },
      () => {
        setError('Could not load messages.');
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [chatId]);

  async function transmitMessage({ clientId, messageText }) {
    if (!chatId || !currentUser?.uid) return;

    try {
      await setDoc(doc(db, 'chats', chatId, 'messages', clientId), {
        text: messageText,
        senderId: currentUser.uid,
        clientId,
        createdAt: serverTimestamp(),
      });

      const members = [currentUser.uid, peerUid].filter(Boolean).sort();
      await setDoc(
        doc(db, 'chats', chatId),
        {
          members,
          lastMessage: messageText,
          lastSenderId: currentUser.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setError('');
    } catch {
      setPendingMessages((prev) =>
        prev.map((m) => (m.id === clientId ? { ...m, status: 'failed' } : m))
      );
      setError('Some messages failed to send. Tap a failed message to retry.');
    }
  }

  async function handleSend() {
    const trimmed = text.trim();
    if (!trimmed || !chatId || !currentUser?.uid) return;

    const clientId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setText('');
    clearDraft(chatId);

    setPendingMessages((prev) => [
      ...prev,
      {
        id: clientId,
        clientId,
        text: trimmed,
        senderId: currentUser.uid,
        status: 'sending',
      },
    ]);

    await transmitMessage({ clientId, messageText: trimmed });
  }

  async function handleRetry(failedMsg) {
    setPendingMessages((prev) =>
      prev.map((m) => (m.id === failedMsg.id ? { ...m, status: 'sending' } : m))
    );
    await transmitMessage({
      clientId: failedMsg.id,
      messageText: failedMsg.text,
    });
  }

  const syncedIds = new Set(messages.map((m) => m.clientId || m.id));
  const displayMessages = [
    ...messages,
    ...pendingMessages.filter((p) => !syncedIds.has(p.id)),
  ];

  function handleBack() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/users');
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={handleBack} style={styles.backButton}>
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {peerName || peerEmail || 'Chat'}
          </Text>
          {peerName && peerEmail ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {peerEmail}
            </Text>
          ) : null}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={displayMessages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={
              displayMessages.length === 0 ? styles.emptyContainer : styles.messagesList
            }
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            ListEmptyComponent={
              <Text style={styles.emptyText}>No messages yet. Say hello!</Text>
            }
            renderItem={({ item }) => {
              const isMine = item.senderId === currentUser?.uid;
              return (
                <View style={isMine ? styles.rowMine : styles.rowTheirs}>
                  <View
                    style={[
                      styles.bubble,
                      isMine ? styles.bubbleMine : styles.bubbleTheirs,
                      item.status === 'failed' && styles.bubbleFailed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.bubbleText,
                        isMine ? styles.bubbleTextMine : styles.bubbleTextTheirs,
                      ]}
                    >
                      {item.text}
                    </Text>
                  </View>
                  {isMine ? (
                    item.status === 'failed' ? (
                      <Pressable onPress={() => handleRetry(item)}>
                        <Text style={styles.statusFailed}>Failed · Tap to retry</Text>
                      </Pressable>
                    ) : (
                      <Text style={styles.statusText}>
                        {item.status === 'sending' ? 'Sending...' : 'Sent'}
                      </Text>
                    )
                  ) : null}
                </View>
              );
            }}
          />
        )}

        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            placeholder="Type a message..."
            value={text}
            onChangeText={setText}
            multiline
          />
          <Pressable
            style={[
              styles.sendButton,
              !text.trim() && styles.sendButtonDisabled,
            ]}
            onPress={handleSend}
            disabled={!text.trim()}
          >
            <Text style={styles.sendButtonText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#fff',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e7eb',
    backgroundColor: '#fff',
  },
  backButton: {
    paddingVertical: 4,
    paddingRight: 12,
  },
  backText: {
    fontSize: 16,
    color: '#2563eb',
    fontWeight: '600',
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#6b7280',
  },
  errorBanner: {
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    paddingHorizontal: 16,
    paddingVertical: 8,
    fontSize: 14,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messagesList: {
    padding: 16,
    gap: 8,
  },
  emptyContainer: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyText: {
    color: '#6b7280',
    fontSize: 15,
  },
  bubble: {
    maxWidth: '78%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  rowMine: {
    alignItems: 'flex-end',
  },
  rowTheirs: {
    alignItems: 'flex-start',
  },
  bubbleMine: {
    backgroundColor: '#111827',
  },
  bubbleTheirs: {
    backgroundColor: '#f3f4f6',
  },
  bubbleFailed: {
    backgroundColor: '#991b1b',
  },
  statusText: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
    marginRight: 4,
  },
  statusFailed: {
    fontSize: 11,
    color: '#dc2626',
    fontWeight: '600',
    marginTop: 2,
    marginRight: 4,
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 20,
  },
  bubbleTextMine: {
    color: '#fff',
  },
  bubbleTextTheirs: {
    color: '#111827',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e5e7eb',
    backgroundColor: '#fff',
    gap: 8,
  },
  input: {
    flex: 1,
    maxHeight: 100,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: '#f9fafb',
  },
  sendButton: {
    backgroundColor: '#111827',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
  sendButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
});
