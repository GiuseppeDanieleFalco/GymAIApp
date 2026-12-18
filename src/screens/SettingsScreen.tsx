import React, { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import { getGithubToken, removeGithubToken, saveGithubToken } from '../services/githubWorkoutSync';

export default function SettingsScreen() {
    const [token, setToken] = useState('');
    const [hasToken, setHasToken] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        const loadTokenStatus = async () => {
            try {
                setHasToken(Boolean(await getGithubToken()));
            } catch (error) {
                console.error('Unable to read GitHub token status:', error);
                Alert.alert('Errore', 'Impossibile leggere le impostazioni del token.');
            } finally {
                setIsLoading(false);
            }
        };
        loadTokenStatus();
    }, []);

    const handleSave = async () => {
        if (!token.trim()) {
            Alert.alert('Token richiesto', 'Inserisci un token GitHub prima di salvarlo.');
            return;
        }

        setIsSaving(true);
        try {
            await saveGithubToken(token);
            setToken('');
            setHasToken(true);
            Alert.alert('Token salvato', 'Il token è stato salvato in modo sicuro sul dispositivo.');
        } catch (error) {
            console.error('Unable to save GitHub token:', error);
            Alert.alert('Errore', 'Impossibile salvare il token in modo sicuro.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleRemove = () => {
        Alert.alert('Rimuovere il token?', 'La sincronizzazione GitHub verrà disattivata.', [
            { text: 'Annulla', style: 'cancel' },
            {
                text: 'Rimuovi',
                style: 'destructive',
                onPress: async () => {
                    try {
                        await removeGithubToken();
                        setHasToken(false);
                        setToken('');
                    } catch (error) {
                        console.error('Unable to remove GitHub token:', error);
                        Alert.alert('Errore', 'Impossibile rimuovere il token.');
                    }
                },
            },
        ]);
    };

    return (
        <SafeAreaView style={styles.safeArea}>
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                    <View style={styles.card}>
                        <Text style={styles.title}>Sincronizzazione GitHub</Text>
                        <Text style={styles.description}>
                            Le sessioni completate vengono aggiunte a WorkoutUpdate/workouts.json.
                            Per autorizzare l&apos;app, crea un token fine-grained limitato al repository
                            GiuseppeDanieleFalco/WorkoutUpdate con Contents: Read and write.
                        </Text>

                        <Text style={styles.label}>Token GitHub</Text>
                        <TextInput
                            style={styles.input}
                            value={token}
                            onChangeText={setToken}
                            placeholder={hasToken ? 'Inserisci un nuovo token per sostituirlo' : 'github_pat_...'}
                            autoCapitalize="none"
                            autoCorrect={false}
                            secureTextEntry
                            editable={!isLoading && !isSaving}
                            accessibilityLabel="GitHub fine-grained personal access token"
                        />

                        {isLoading ? (
                            <ActivityIndicator color={colors.primary} style={styles.loader} />
                        ) : (
                            <Text style={hasToken ? styles.statusActive : styles.statusInactive}>
                                {hasToken ? 'Token configurato in SecureStore' : 'Token non configurato'}
                            </Text>
                        )}

                        <TouchableOpacity
                            style={[styles.saveButton, (isLoading || isSaving) && styles.buttonDisabled]}
                            onPress={handleSave}
                            disabled={isLoading || isSaving}
                            activeOpacity={0.8}
                        >
                            {isSaving
                                ? <ActivityIndicator color="#FFFFFF" />
                                : <Text style={styles.saveButtonText}>{hasToken ? 'Aggiorna token' : 'Salva token'}</Text>}
                        </TouchableOpacity>

                        {hasToken && (
                            <TouchableOpacity style={styles.removeButton} onPress={handleRemove}>
                                <Text style={styles.removeButtonText}>Rimuovi token</Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    <Text style={styles.securityNote}>
                        Il token viene conservato con la memorizzazione cifrata del sistema operativo e non è incluso nel codice dell&apos;app.
                    </Text>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1 },
    content: { padding: 18 },
    card: {
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: 16,
        borderWidth: 1,
        padding: 18,
    },
    title: { color: colors.textPrimary, fontSize: 20, fontWeight: '800', marginBottom: 8 },
    description: { color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginBottom: 22 },
    label: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', marginBottom: 8 },
    input: {
        backgroundColor: colors.background,
        borderColor: colors.border,
        borderRadius: 10,
        borderWidth: 1,
        color: colors.textPrimary,
        fontSize: 14,
        paddingHorizontal: 12,
        paddingVertical: 13,
    },
    statusActive: { color: colors.success, fontSize: 13, fontWeight: '600', marginTop: 10 },
    statusInactive: { color: colors.textMuted, fontSize: 13, marginTop: 10 },
    loader: { alignSelf: 'flex-start', marginTop: 10 },
    saveButton: {
        alignItems: 'center',
        backgroundColor: colors.primary,
        borderRadius: 10,
        justifyContent: 'center',
        marginTop: 18,
        minHeight: 48,
    },
    buttonDisabled: { opacity: 0.6 },
    saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
    removeButton: { alignItems: 'center', paddingTop: 18 },
    removeButtonText: { color: colors.danger, fontSize: 14, fontWeight: '600' },
    securityNote: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 14, paddingHorizontal: 4 },
});
