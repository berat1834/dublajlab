import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';

import { theme } from '@/constants/app-theme';
import { api } from '@/lib/api';
import { noteBlockChange } from '@/lib/block-changes';

const REASONS = [
  { key: 'copyright', label: 'Telif hakkı ihlali' },
  { key: 'inappropriate', label: 'Uygunsuz veya zararlı içerik' },
  { key: 'misleading', label: 'Yanıltıcı içerik veya kimliğe bürünme' },
  { key: 'personal_data', label: 'Kişisel veri veya gizlilik ihlali' },
  { key: 'other', label: 'Diğer' },
];

type Props = {
  projectId: string;
  /** Yorum bildiriliyorsa dolu; yoksa konu dublajdır. */
  commentId?: string;
  /** Dublajı yapan ya da yorumu yazan. Eski sunucu kimlik göndermez; o zaman engelleme gösterilmez. */
  author: { id?: string | null; name: string };
  token: string | null;
  onClose: () => void;
  onBlocked: (userId: string) => void;
};

export function ReportModal({ projectId, commentId, author, token, onClose, onBlocked }: Props) {
  const [target, setTarget] = useState<'content' | 'user'>('content');
  const [reason, setReason] = useState(commentId ? 'inappropriate' : 'copyright');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await api.report(projectId, commentId ?? null, { reason, details: details.trim() || undefined, target }, token);
      onClose();
      Alert.alert('Teşekkürler', 'Bildirimin alındı. En kısa sürede inceleyeceğiz.');
    } catch (failure) {
      Alert.alert('Gönderilemedi', failure instanceof Error ? failure.message : 'Tekrar dene.');
    } finally {
      setBusy(false);
    }
  };

  const block = async (userId: string, activeToken: string) => {
    setBusy(true);
    try {
      await api.blockUser(userId, activeToken);
      noteBlockChange();
      onClose();
      onBlocked(userId);
      Alert.alert('Engellendi', `${author.name} adlı kullanıcının dublajlarını ve yorumlarını artık görmezsin. Engeli Hesabım sayfasından kaldırabilirsin.`);
    } catch (failure) {
      Alert.alert('Engellenemedi', failure instanceof Error ? failure.message : 'Tekrar dene.');
    } finally {
      setBusy(false);
    }
  };

  const confirmBlock = () => {
    const userId = author.id;
    if (!userId) return;
    if (!token) { onClose(); router.navigate('/account'); return; }
    Alert.alert(`${author.name} engellensin mi?`, 'Dublajlarını ve yorumlarını görmezsin, o da senin dublajlarına yorum yazamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Engelle', style: 'destructive', onPress: () => void block(userId, token) },
    ]);
  };

  const targets = [
    { key: 'content' as const, label: commentId ? 'Bu yorumu' : 'Bu dublajı' },
    { key: 'user' as const, label: `${author.name} adlı kullanıcıyı` },
  ];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <ScrollView style={styles.modal} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Bildir veya engelle</Text>
          {author.id ? <>
            <Text style={styles.hint}>Neyi bildiriyorsun?</Text>
            <View style={styles.targets}>
              {targets.map((item) => (
                <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: target === item.key }} onPress={() => setTarget(item.key)} style={[styles.target, target === item.key && styles.targetActive]}>
                  <Text style={[styles.targetText, target === item.key && styles.targetTextActive]}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          </> : null}
          <Text style={styles.hint}>En uygun nedeni seç.</Text>
          {REASONS.map((item) => (
            <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ checked: reason === item.key }} onPress={() => setReason(item.key)} style={styles.reason}>
              <Text style={[styles.radio, reason === item.key && styles.radioSelected]}>{reason === item.key ? '●' : '○'}</Text>
              <Text style={styles.reasonLabel}>{item.label}</Text>
            </Pressable>
          ))}
          <TextInput value={details} onChangeText={setDetails} maxLength={1000} multiline placeholder="İstersen ayrıntı ekle" placeholderTextColor={theme.muted} style={styles.input} />
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submit()} style={[styles.submit, busy && styles.disabled]}>
            {busy ? <ActivityIndicator color={theme.background} /> : <Text style={styles.submitText}>Bildir</Text>}
          </Pressable>
          {author.id ? (
            <Pressable accessibilityRole="button" disabled={busy} onPress={confirmBlock} style={[styles.block, busy && styles.disabled]}>
              <Text style={styles.blockText}>{token ? `${author.name} adlı kullanıcıyı engelle` : 'Engellemek için giriş yap'}</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={styles.cancel}><Text style={styles.cancelText}>Vazgeç</Text></Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 18, backgroundColor: '#000000cc' },
  modal: { flexGrow: 0, maxHeight: '90%', borderRadius: 22, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  content: { padding: 20, gap: 10 },
  title: { color: theme.text, fontSize: 20, fontWeight: '900' },
  hint: { color: theme.muted, lineHeight: 19 },
  targets: { flexDirection: 'row', gap: 8 },
  target: { flex: 1, justifyContent: 'center', padding: 12, borderRadius: 13, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceRaised },
  targetActive: { borderColor: theme.green, backgroundColor: theme.greenDark },
  targetText: { color: theme.text, fontWeight: '800', textAlign: 'center' },
  targetTextActive: { color: theme.green },
  reason: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderRadius: 12, backgroundColor: theme.surfaceRaised },
  radio: { color: theme.muted, fontSize: 18 },
  radioSelected: { color: theme.green },
  reasonLabel: { color: theme.text, flex: 1 },
  input: { minHeight: 70, color: theme.text, textAlignVertical: 'top', padding: 12, borderRadius: 12, backgroundColor: theme.background, borderWidth: 1, borderColor: theme.border },
  submit: { minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 4, borderRadius: 13, backgroundColor: theme.green },
  submitText: { color: theme.background, fontWeight: '900' },
  block: { minHeight: 50, alignItems: 'center', justifyContent: 'center', padding: 12, borderRadius: 13, borderWidth: 1, borderColor: '#fda4af55' },
  blockText: { color: '#fda4af', fontWeight: '900', textAlign: 'center' },
  disabled: { opacity: 0.55 },
  cancel: { alignItems: 'center', padding: 12 },
  cancelText: { color: theme.muted, fontWeight: '800' },
});
