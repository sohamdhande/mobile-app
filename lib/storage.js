import AsyncStorage from '@react-native-async-storage/async-storage';

const LAST_CHAT_KEY = 'lastChat';

function draftKey(chatId) {
  return `draft:${chatId}`;
}

/**
 * Persists an unsent message draft for a chat using JSON serialization.
 */
export async function saveDraft(chatId, text) {
  if (!chatId) return;
  try {
    if (!text) {
      await AsyncStorage.removeItem(draftKey(chatId));
      return;
    }
    await AsyncStorage.setItem(
      draftKey(chatId),
      JSON.stringify({ text, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage write failures to keep typing responsive.
  }
}

/**
 * Restores a previously saved message draft for a chat.
 */
export async function loadDraft(chatId) {
  if (!chatId) return '';
  try {
    const raw = await AsyncStorage.getItem(draftKey(chatId));
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return typeof parsed?.text === 'string' ? parsed.text : '';
  } catch {
    return '';
  }
}

export async function clearDraft(chatId) {
  if (!chatId) return;
  try {
    await AsyncStorage.removeItem(draftKey(chatId));
  } catch {
    // Ignore storage cleanup errors.
  }
}

/**
 * Persists the most recently opened chat metadata across app restarts.
 */
export async function saveLastChat(chat) {
  if (!chat?.chatId) return;
  try {
    await AsyncStorage.setItem(
      LAST_CHAT_KEY,
      JSON.stringify({
        chatId: chat.chatId,
        otherUid: chat.otherUid || '',
        name: chat.name || '',
        email: chat.email || '',
        updatedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage write errors.
  }
}

/**
 * Restores the most recently opened chat metadata.
 */
export async function loadLastChat() {
  try {
    const raw = await AsyncStorage.getItem(LAST_CHAT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.chatId ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearLastChat() {
  try {
    await AsyncStorage.removeItem(LAST_CHAT_KEY);
  } catch {
    // Ignore storage cleanup errors.
  }
}

