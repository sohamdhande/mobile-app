import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

/**
 * Configures foreground notification presentation behavior.
 */
export function configureNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Requests notification permissions and sets up the default Android channel.
 * Returns true when granted, false otherwise without throwing.
 */
export async function requestNotificationPermissions() {
  if (Platform.OS === 'web') return false;

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) return true;

    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch {
    return false;
  }
}

/**
 * Schedules an immediate local notification for an incoming chat message.
 */
export async function showIncomingMessageNotification({
  chatId,
  otherUid,
  senderName,
  text,
}) {
  if (Platform.OS === 'web' || !chatId) return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: senderName || 'New Message',
        body: text || 'Sent a message',
        data: {
          chatId,
          otherUid: otherUid || '',
          name: senderName || '',
        },
      },
      trigger: null,
    });
  } catch {
    // Ignore notification scheduling failures when permission is denied.
  }
}

