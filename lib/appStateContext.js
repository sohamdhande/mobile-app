import { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

const AppStateContext = createContext({
  appState: AppState.currentState,
  activeChatId: null,
  setActiveChatId: () => {},
});

/**
 * Tracks foreground/background AppState transitions and the currently focused chatId.
 */
export function AppStateProvider({ children }) {
  const [appState, setAppState] = useState(AppState.currentState);
  const [activeChatId, setActiveChatId] = useState(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
    });
    return () => subscription.remove();
  }, []);

  return (
    <AppStateContext.Provider value={{ appState, activeChatId, setActiveChatId }}>
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  return useContext(AppStateContext);
}

