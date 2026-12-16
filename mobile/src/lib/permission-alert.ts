import { Alert, Linking } from 'react-native';

/**
 * Explains a missing permission. After "Bir daha sorma" the system no longer shows its
 * own question, so the only way back is the phone's settings: this offers that button.
 */
export function showPermissionAlert(title: string, message: string): void {
  Alert.alert(title, `${message} İzni telefonun ayarlarından açabilirsin.`, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: 'Ayarları aç', onPress: () => void Linking.openSettings() },
  ]);
}
