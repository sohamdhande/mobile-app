import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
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
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { useAppState } from '../../lib/appStateContext';
import { auth, db, storage } from '../../lib/firebase';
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
  const [previewUri, setPreviewUri] = useState(null);
  const [previewCaption, setPreviewCaption] = useState('');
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

  async function uploadImageToStorage(localUri, clientId) {
    const response = await fetch(localUri);
    const blob = await response.blob();
    const storageRef = ref(storage, `chats/${chatId}/${clientId}.jpg`);
    await uploadBytes(storageRef, blob);
    return getDownloadURL(storageRef);
  }

  async function transmitMessage({ clientId, messageText, localImageUri, existingImageUrl }) {
    if (!chatId || !currentUser?.uid) return;

    try {
      let imageUrl = existingImageUrl || '';
      if (localImageUri && !imageUrl) {
        imageUrl = await uploadImageToStorage(localImageUri, clientId);
      }

      const payload = {
        text: messageText || '',
        senderId: currentUser.uid,
        clientId,
        createdAt: serverTimestamp(),
      };
      if (imageUrl) {
        payload.imageUrl = imageUrl;
      }

      await setDoc(doc(db, 'chats', chatId, 'messages', clientId), payload);

      const members = [currentUser.uid, peerUid].filter(Boolean).sort();
      await setDoc(
        doc(db, 'chats', chatId),
        {
          members,
          lastMessage: messageText || 'Photo',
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

  async function handleSendImage() {
    if (!previewUri || !chatId || !currentUser?.uid) return;

    const localUri = previewUri;
    const caption = previewCaption.trim();
    const clientId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setPreviewUri(null);
    setPreviewCaption('');

    setPendingMessages((prev) => [
      ...prev,
      {
        id: clientId,
        clientId,
        text: caption,
        localImageUri: localUri,
        senderId: currentUser.uid,
        status: 'sending',
      },
    ]);

    await transmitMessage({
      clientId,
      messageText: caption,
      localImageUri: localUri,
    });
  }

  async function handleRetry(failedMsg) {
    setPendingMessages((prev) =>
      prev.map((m) => (m.id === failedMsg.id ? { ...m, status: 'sending' } : m))
    );
    await transmitMessage({
      clientId: failedMsg.id,
      messageText: failedMsg.text,
      localImageUri: failedMsg.localImageUri,
      existingImageUrl: failedMsg.imageUrl,
    });
  }

  function showPermissionDeniedAlert(label, canAskAgain) {
    if (!canAskAgain) {
      Alert.alert(
        `${label} Permission Required`,
        `${label} access was denied. Please enable it in your device settings to share photos.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]
      );
      return;
    }
    Alert.alert(
      `${label} Permission Needed`,
      `Please allow ${label.toLowerCase()} access to share photos in chat.`
    );
  }

  async function handlePickFromGallery() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showPermissionDeniedAlert('Photo Library', permission.canAskAgain);
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.7,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setPreviewUri(result.assets[0].uri);
      setPreviewCaption('');
    }
  }

  async function handleTakePhoto() {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showPermissionDeniedAlert('Camera', permission.canAskAgain);
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      quality: 0.7,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setPreviewUri(result.assets[0].uri);
      setPreviewCaption('');
    }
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
                    {item.imageUrl || item.localImageUri ? (
                      <Image
                        source={{ uri: item.imageUrl || item.localImageUri }}
                        style={styles.messageImage}
                        resizeMode="cover"
                      />
                    ) : null}
                    {item.text ? (
                      <Text
                        style={[
                          styles.bubbleText,
                          isMine ? styles.bubbleTextMine : styles.bubbleTextTheirs,
                        ]}
                      >
                        {item.text}
                      </Text>
                    ) : null}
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
          <Pressable style={styles.mediaButton} onPress={handleTakePhoto}>
            <Text style={styles.mediaButtonText}>Cam</Text>
          </Pressable>
          <Pressable style={styles.mediaButton} onPress={handlePickFromGallery}>
            <Text style={styles.mediaButtonText}>Pic</Text>
          </Pressable>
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

      <Modal
        visible={Boolean(previewUri)}
        transparent
        animationType="slide"
        onRequestClose={() => setPreviewUri(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Preview Photo</Text>
            {previewUri ? (
              <Image
                source={{ uri: previewUri }}
                style={styles.previewImage}
                resizeMode="contain"
              />
            ) : null}
            <TextInput
              style={styles.previewInput}
              placeholder="Add a caption (optional)..."
              value={previewCaption}
              onChangeText={setPreviewCaption}
            />
            <View style={styles.modalActions}>
              <Pressable
                style={styles.modalCancelButton}
                onPress={() => {
                  setPreviewUri(null);
                  setPreviewCaption('');
                }}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.modalSendButton} onPress={handleSendImage}>
                <Text style={styles.modalSendText}>Send Photo</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  mediaButton: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  mediaButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  messageImage: {
    width: 210,
    height: 160,
    borderRadius: 10,
    marginBottom: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 12,
  },
  previewImage: {
    width: '100%',
    height: 260,
    borderRadius: 10,
    backgroundColor: '#f3f4f6',
    marginBottom: 12,
  },
  previewInput: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 14,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancelButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
  },
  modalCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  modalSendButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#111827',
  },
  modalSendText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#fff',
  },
});
