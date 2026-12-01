import { NativeModules } from 'react-native';

type GoogleBridge = { chooseAccount(clientId: string): Promise<string>; clearSession(): Promise<void> };

export async function clearGoogleSession() {
  await (NativeModules.LevelmaxingGoogle as GoogleBridge | undefined)?.clearSession();
}

export function googlePicker(clientId?: string): (() => Promise<string>) | undefined {
  const bridge = NativeModules.LevelmaxingGoogle as GoogleBridge | undefined;
  if (!bridge || !clientId || !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) return undefined;
  return () => bridge.chooseAccount(clientId);
}
