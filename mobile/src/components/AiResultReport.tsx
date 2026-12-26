import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';

import { theme } from '@/constants/app-theme';
import { api } from '@/lib/api';

const REASONS = [
  { key: 'inappropriate', label: 'Uygunsuz ya da incitici' },
  { key: 'misleading', label: 'Gerçek birini taklit ediyor ya da yanıltıcı' },
  { key: 'other', label: 'Ses bozuk, yanlış ya da başka bir sorun' },
];

/** AI dublajı yapan kişi, hatalı ya da uygunsuz sonucu buradan bildirir. */
export function AiResultReport({ outputId, token }: { outputId: string; token: string }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('inappropriate');
  const [details, setDetails] = useState('');

  const submit = async () => {
    setBusy(true);
    try {
      await api.reportAiResult(outputId, { reason, details: details.trim() || undefined }, token);
      setSent(true);
      Alert.alert('Teşekkürler', 'Bildirimin alındı. En kısa sürede inceleyeceğiz.');
    } catch (failure) {
      Alert.alert('Gönderilemedi', failure instanceof Error ? failure.message : 'Tekrar dene.');
    } finally {
      setBusy(false);
    }
  };

  if (sent) return <Text style={styles.sent}>Bu sonucu bildirdin, teşekkürler.</Text>;
  if (!open) {
    return <Pressable accessibilityRole="button" style={styles.open} onPress={() => setOpen(true)}>
      <Feather name="flag" size={13} color={theme.muted} /><Text style={styles.openText}>Sorunlu AI sonucunu bildir</Text>
    </Pressable>;
  }

  return <View style={styles.panel}>
    <Text style={styles.title}>AI sesinde ne yanlış?</Text>
    {REASONS.map((item) => (
      <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ checked: reason === item.key }} onPress={() => setReason(item.key)} style={styles.reason}>
        <Text style={[styles.radio, reason === item.key && styles.radioSelected]}>{reason === item.key ? '●' : '○'}</Text>
        <Text style={styles.reasonLabel}>{item.label}</Text>
      </Pressable>
    ))}
    <TextInput value={details} onChangeText={setDetails} maxLength={1000} multiline placeholder="İstersen ne duyduğunu yaz" placeholderTextColor={theme.muted} style={styles.input} />
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submit()} style={[styles.submit, busy && styles.disabled]}>
      {busy ? <ActivityIndicator color={theme.background} /> : <Text style={styles.submitText}>Bildir</Text>}
    </Pressable>
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => setOpen(false)} style={styles.open}><Text style={styles.openText}>Vazgeç</Text></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  open: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  openText: { color: theme.muted, fontWeight: '800', fontSize: 13 },
  sent: { color: theme.muted, textAlign: 'center', paddingVertical: 12 },
  panel: { gap: 9, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  title: { color: theme.text, fontSize: 15, fontWeight: '900' },
  reason: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderRadius: 12, backgroundColor: theme.surfaceRaised },
  radio: { color: theme.muted, fontSize: 18 },
  radioSelected: { color: theme.green },
  reasonLabel: { color: theme.text, flex: 1 },
  input: { minHeight: 64, color: theme.text, textAlignVertical: 'top', padding: 12, borderRadius: 12, backgroundColor: theme.background, borderWidth: 1, borderColor: theme.border },
  submit: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: theme.green },
  submitText: { color: theme.background, fontWeight: '900' },
  disabled: { opacity: 0.55 },
});
