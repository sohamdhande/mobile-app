import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter, useSegments } from 'expo-router';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { AppStateProvider, useAppState } from '../lib/appStateContext';
import { auth, db } from '../lib/firebase';
import {
  configureNotifications,
  requestNotificationPermissions,
  showIncomingMessageNotification,
} from '../lib/notifications';

configureNotifications();

function NotificationBridge({ user }) {
  const router = useRouter();
  const { appState, activeChatId } = useAppState();
  const appStateRef = useRef(appState);
  const activeChatIdRef = useRef(activeChatId);
  const senderNamesRef = useRef({});
  const lastUpdatedRef = useRef({});

  useEffect(() => {
    appStateRef.current = appState;
  }, [appState]);

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    if (!user) return;
    requestNotificationPermissions();
  }, [user]);

  useEffect(() => {
    if (!user) return;

    function navigateFromResponse(response) {
      const data = response?.notification?.request?.content?.data;
      if (!data?.chatId) return;
      router.push({
        pathname: '/chat/[chatId]',
        params: {
          chatId: String(data.chatId),
          otherUid: data.otherUid ? String(data.otherUid) : '',
          name: data.name ? String(data.name) : '',
        },
      });
    }

    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) navigateFromResponse(response);
      })
      .catch(() => {});

    const subscription = Notifications.addNotificationResponseReceivedListener(
      navigateFromResponse
    );

    return () => subscription.remove();
  }, [user, router]);

  useEffect(() => {
    if (!user?.uid) return;

    let initialLoad = true;
    const chatsQuery = query(
      collection(db, 'chats'),
      where('members', 'array-contains', user.uid)
    );

    const unsubscribe = onSnapshot(chatsQuery, (snapshot) => {
      if (initialLoad) {
        snapshot.docs.forEach((chatDoc) => {
          const updatedAt = chatDoc.data()?.updatedAt?.toMillis?.() || 0;
          lastUpdatedRef.current[chatDoc.id] = updatedAt;
        });
        initialLoad = false;
        return;
      }

      snapshot.docChanges().forEach(async (change) => {
        if (change.type !== 'added' && change.type !== 'modified') return;

        const chatId = change.doc.id;
        const data = change.doc.data();
        const updatedAt = data?.updatedAt?.toMillis?.() || Date.now();
        const prevUpdatedAt = lastUpdatedRef.current[chatId] || 0;
        lastUpdatedRef.current[chatId] = updatedAt;

        if (updatedAt <= prevUpdatedAt) return;
        if (!data?.lastSenderId || data.lastSenderId === user.uid) return;

        const isViewingThisChat =
          appStateRef.current === 'active' && activeChatIdRef.current === chatId;
        if (isViewingThisChat) return;

        let senderName = senderNamesRef.current[data.lastSenderId];
        if (!senderName) {
          try {
            const userSnap = await getDoc(doc(db, 'users', data.lastSenderId));
            senderName = userSnap.data()?.name || userSnap.data()?.email || 'New Message';
            senderNamesRef.current[data.lastSenderId] = senderName;
          } catch {
            senderName = 'New Message';
          }
        }

        await showIncomingMessageNotification({
          chatId,
          otherUid: data.lastSenderId,
          senderName,
          text: data.lastMessage,
        });
      });
    });

    return unsubscribe;
  }, [user?.uid]);

  return null;
}

export default function RootLayout() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (loading) return;

    const inAuthGroup = segments[0] === '(auth)';
    if (!user && !inAuthGroup) {
      router.replace('/login');
    } else if (user && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [user, loading, segments, router]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <AppStateProvider>
      <NotificationBridge user={user} />
      <Stack screenOptions={{ headerShown: false }} />
    </AppStateProvider>
  );
}
