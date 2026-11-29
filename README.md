# Mobile Chat App

A real-time 1-on-1 messaging mobile application built with **Expo (SDK 58)**, **React Native**, **Expo Router**, and **Firebase** (Authentication, Cloud Firestore, and Cloud Storage).

---

## Features

- **Authentication**: Email/password sign up and log in with persistent sessions (`AsyncStorage`) and automatic route protection.
- **Users Directory & Search**: Live list of registered users from Firestore (excluding the signed-in user) with real-time filtering by name or email.
- **Real-Time 1-on-1 Chat**:
  - Deterministic pair rooms (`chatId = [uidA, uidB].sort().join('_')`).
  - Real-time message streaming via Firestore `onSnapshot` ordered by `createdAt`.
  - Incoming/outgoing message bubbles with keyboard-avoiding input bar.
- **Message Lifecycle & Retry**:
  - Optimistic outgoing messages with visible status tracking: **Sending...** → **Sent** → **Failed · Tap to retry**.
  - Idempotent `clientId` document writes prevent duplicate messages on retry.
- **Offline Persistence**:
  - Unsent message drafts are saved per `chatId` in `AsyncStorage` and restored on reopen.
  - Most recently opened chat is persisted so users can jump back in via the **Resume Last Chat** card on the Home screen.
- **Camera & Photo Sharing**:
  - Capture photos with the camera or pick from the photo library (`expo-image-picker`).
  - Handles granted, denied, and permanently revoked permissions (with a direct **Open Settings** prompt).
  - Preview modal with optional caption before uploading to Firebase Storage and saving the remote URL to Firestore.
- **Smart Notifications & Deep-Linking**:
  - Local notifications (`expo-notifications`) alert users to incoming messages.
  - Suppresses redundant alerts when the user is already viewing that chat in the foreground (`AppState`).
  - Tapping a notification deep-links straight to `/chat/[chatId]`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Expo `~58.1.0`, React Native `0.88.1`, React `19.3.0` |
| Navigation | `expo-router` (`Stack` + `Tabs`) |
| Backend | `firebase` (`Auth`, `Cloud Firestore`, `Cloud Storage`) |
| Local Storage | `@react-native-async-storage/async-storage` |
| Media & Permissions | `expo-image-picker` |
| Notifications | `expo-notifications` |

---

## Project Structure

```text
├── app/
│   ├── _layout.js            # Root Stack, auth guard, notification & AppState bridge
│   ├── (auth)/
│   │   ├── _layout.js        # Auth stack
│   │   ├── login.js          # Email/password login
│   │   └── signup.js         # Account creation + Firestore user profile
│   ├── (tabs)/
│   │   ├── _layout.js        # Bottom tabs (Home, Users)
│   │   ├── index.js          # Home screen with Resume Last Chat & Log Out
│   │   └── users.js          # Live users list with name/email search
│   └── chat/
│       └── [chatId].js       # Real-time 1-on-1 chat, media picker, preview, retry
├── lib/
│   ├── appStateContext.js    # Foreground/background & activeChatId tracking
│   ├── firebase.js           # Firebase App, Auth, Firestore, Storage initialization
│   ├── notifications.js      # Notification handler, permissions, local alerts
│   └── storage.js            # JSON-serialized AsyncStorage helpers (drafts, lastChat)
├── firebase.json             # Firebase CLI rules configuration
├── firestore.rules           # Firestore security rules
├── storage.rules             # Firebase Storage security rules
├── app.json                  # Expo config & native permission plugins
└── .env.example              # Required EXPO_PUBLIC_FIREBASE_* environment variables
```

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Firebase Environment

Copy `.env.example` to `.env` and fill in your Firebase Web App credentials:

```bash
cp .env.example .env
```

```env
EXPO_PUBLIC_FIREBASE_API_KEY=
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=
EXPO_PUBLIC_FIREBASE_PROJECT_ID=
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
EXPO_PUBLIC_FIREBASE_APP_ID=
```

### 3. Enable Firebase Services & Deploy Rules

In the Firebase Console for your project:
1. Enable **Authentication → Sign-in method → Email/Password**.
2. Create a **Cloud Firestore** database.
3. Enable **Firebase Storage** (required for photo messages).

Deploy the included security rules using the Firebase CLI:

```bash
firebase deploy --only firestore:rules,storage
```

### 4. Run the App

```bash
npx expo start
```

Or run a native development build:

```bash
npm run android   # expo run:android
npm run ios       # expo run:ios
```

### Build an Android Release APK Locally

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

The generated APK will be at `android/app/build/outputs/apk/release/app-release.apk`.

---

## Security Rules Summary

- **`firestore.rules`**: Requires authentication for all reads/writes; users can only write their own `users/{uid}` profile, and can only read/write `chats/{chatId}` and `chats/{chatId}/messages/{messageId}` if their `uid` is part of `chatId`.
- **`storage.rules`**: Restricts `chats/{chatId}/*` uploads and downloads to authenticated participants in `chatId`.
