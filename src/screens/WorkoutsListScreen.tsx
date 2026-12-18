import React, { useState, useCallback } from 'react';
import {
    StyleSheet, Text, View, SectionList, TouchableOpacity,
    Alert, RefreshControl, Modal, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { getAllWorkouts, WorkoutItem } from '../database/workoutQueries';
import { getAllGroups, assignWorkoutToGroup, WorkoutGroup } from '../database/groupQueries';
import { getDb } from '../database/db';
import { useActiveSessionStore } from '../store/activeSessionStore';
import { colors } from '../theme/colors';

type WorkoutSection = {
    groupId: string | null;
    title: string;
    color: string;
    data: WorkoutItem[];
};

export default function WorkoutsListScreen({ navigation }: any) {
    const [workouts, setWorkouts] = useState<WorkoutItem[]>([]);
    const [groups, setGroups] = useState<WorkoutGroup[]>([]);
    const [refreshing, setRefreshing] = useState(false);
    const [assignTarget, setAssignTarget] = useState<WorkoutItem | null>(null);
    const [toShow, setToShow] = useState<string[]>([]);

    const activeSessionStore = useActiveSessionStore();
    const activeWorkoutId = activeSessionStore.workoutId;
    const activeWorkoutTitle = activeSessionStore.workoutTitle;

    const toggleSection = (groupId: string) => {
        if (toShow.includes(groupId)) {
            setToShow(toShow.filter(id => id !== groupId));
        } else {
            setToShow([...toShow, groupId]);
        }
    };

    const loadData = async () => {
        try {
            const [workoutData, groupData] = await Promise.all([
                getAllWorkouts(),
                getAllGroups(),
            ]);
            setWorkouts(workoutData);
            setGroups(groupData);
        } catch (error) {
            console.error('Errore durante il caricamento:', error);
        }
    };

    useFocusEffect(useCallback(() => { loadData(); }, []));

    const onRefresh = async () => {
        setRefreshing(true);
        await loadData();
        setRefreshing(false);
    };

    const handleDelete = (workoutId: string, workoutTitle: string) => {
        Alert.alert('Elimina Scheda', `Vuoi davvero eliminare "${workoutTitle}"?`, [
            { text: 'Annulla', style: 'cancel' },
            {
                text: 'Elimina', style: 'destructive',
                onPress: async () => {
                    try {
                        const db = await getDb();
                        await db.runAsync('DELETE FROM workout_exercises WHERE workout_id = ?;', [workoutId]);
                        await db.runAsync('DELETE FROM workouts WHERE id = ?;', [workoutId]);
                        loadData();
                    } catch (error) {
                        console.error('Errore cancellazione:', error);
                    }
                },
            },
        ]);
    };

    const handleAssignGroup = async (groupId: string | null) => {
        if (!assignTarget) return;
        try {
            await assignWorkoutToGroup(assignTarget.id, groupId);
            setAssignTarget(null);
            await loadData();
        } catch (error) {
            console.error('Errore assegnazione gruppo:', error);
        }
    };

    const buildSections = (): WorkoutSection[] => {
        const groupMap = new Map<string | null, WorkoutItem[]>();
        for (const w of workouts) {
            const key = w.group_id ?? null;
            if (!groupMap.has(key)) groupMap.set(key, []);
            groupMap.get(key)!.push(w);
        }

        const sections: WorkoutSection[] = [];
        for (const [groupId, items] of groupMap) {
            if (groupId !== null) {
                sections.push({
                    groupId,
                    title: items[0].group_name ?? 'Gruppo',
                    color: items[0].group_color ?? colors.primary,
                    data: items,
                });
            }
        }
        sections.sort((a, b) => a.title.localeCompare(b.title));

        const uncategorized = groupMap.get(null) ?? [];
        if (uncategorized.length > 0) {
            sections.push({
                groupId: null, title: 'Senza Gruppo', color: '#94A3B8', data: uncategorized,
            });
        }
        return sections;
    };

    const sections = buildSections();

    const renderWorkoutCard = ({ item }: { item: WorkoutItem }) => {
        if (!toShow.includes(item.group_id ?? "")) {
            return <></>;
        }

        return <TouchableOpacity
            style={styles.card}
            activeOpacity={0.7}
            onPress={() => navigation.navigate('WorkoutDetail', { workoutId: item.id })}
        >
            <View style={styles.cardHeader}>
                <View style={styles.titleContainer}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    {item.is_ai_generated === 1 && (
                        <View style={styles.badgeAi}>
                            <Ionicons name="sparkles" size={12} color={colors.secondary} />
                            <Text style={styles.badgeAiText}>AI</Text>
                        </View>
                    )}
                </View>
                <View style={styles.cardActions}>
                    {/* Assign-to-group button */}
                    <TouchableOpacity
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        onPress={() => setAssignTarget(item)}
                        style={styles.folderBtn}
                    >
                        <Ionicons
                            name={item.group_id ? 'folder' : 'folder-outline'}
                            size={19}
                            color={item.group_id ? (item.group_color ?? colors.primary) : '#94A3B8'}
                        />
                    </TouchableOpacity>
                    <TouchableOpacity
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        onPress={() => handleDelete(item.id, item.title)}
                    >
                        <Ionicons name="trash-outline" size={20} color="#EF4444" />
                    </TouchableOpacity>
                </View>
            </View>

            <Text style={styles.cardDescription} numberOfLines={2}>
                {item.description || 'Nessuna descrizione.'}
            </Text>

            <View style={styles.cardFooter}>
                <View style={styles.infoTag}>
                    <Ionicons name="barbell-outline" size={16} color="#64748B" />
                    <Text style={styles.infoText}>{item.exercise_count || 0} Esercizi</Text>
                </View>
                <View style={styles.infoTag}>
                    <Ionicons name="calendar-outline" size={16} color="#64748B" />
                    <Text style={styles.infoText}>
                        {new Date(item.created_at).toLocaleDateString('it-IT')}
                    </Text>
                </View>
            </View>
        </TouchableOpacity>
            ;
    }



    const renderSectionHeader = ({ section }: { section: WorkoutSection }) => (
        <TouchableOpacity style={styles.sectionHeader} onPress={() => toggleSection(section.groupId ?? "")}>
            <View style={[styles.sectionDot, { backgroundColor: section.color }]} />
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionCount}>{section.data.length}</Text>
        </TouchableOpacity>
    );

    return (
        <SafeAreaView style={styles.container}>
            {/* Header */}
            <View style={styles.headerRow}>
                <Text style={styles.headerTitle}>Le Mie Schede</Text>
                <View style={styles.headerButtons}>
                    <TouchableOpacity
                        style={styles.headerBtn}
                        onPress={() => navigation.navigate('WorkoutGroups')}
                        activeOpacity={0.7}
                    >
                        <Ionicons name="folder-open-outline" size={15} color={colors.primary} />
                        <Text style={styles.headerBtnText}>Gruppi</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.historyBtn}
                        onPress={() => navigation.navigate('WorkoutHistory')}
                        activeOpacity={0.7}
                    >
                        <Ionicons name="stats-chart-outline" size={14} color={colors.secondary} />
                        <Text style={styles.historyBtnText}>Storico</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.settingsBtn}
                        onPress={() => navigation.navigate('Settings')}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel="Impostazioni"
                    >
                        <Ionicons name="settings-outline" size={17} color={colors.textSecondary} />
                    </TouchableOpacity>
                </View>
            </View>

            {activeWorkoutId && (
                <TouchableOpacity
                    style={styles.activeSessionBanner}
                    onPress={() => navigation.navigate('ActiveSession', { workoutId: activeWorkoutId, workoutTitle: activeWorkoutTitle })}
                >
                    <Ionicons name="play-circle" size={28} color="#fff" />
                    <View style={styles.activeSessionBannerTextContainer}>
                        <Text style={styles.activeSessionTitle}>Sessione in corso</Text>
                        <Text style={styles.activeSessionSubtitle}>{activeWorkoutTitle}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={24} color="#fff" />
                </TouchableOpacity>
            )}

            <SectionList
                sections={sections}
                keyExtractor={(item) => item.id}
                renderItem={renderWorkoutCard}
                renderSectionHeader={renderSectionHeader}
                contentContainerStyle={styles.listContent}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
                ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                        <Ionicons name="fitness-outline" size={64} color="#CBD5E1" />
                        <Text style={styles.emptyTitle}>Nessuna scheda salvata</Text>
                        <Text style={styles.emptySubtitle}>
                            Crea la tua prima scheda con l'IA o inseriscila manualmente.
                        </Text>
                    </View>
                }
            />

            {/* Bottom action buttons */}
            <View style={styles.actionButtonsRow}>
                <TouchableOpacity
                    style={styles.manualButton}
                    onPress={() => navigation.navigate('WorkoutForm')}
                >
                    <Text style={styles.manualButtonText}>✏️ Nuova Manuale</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.generateButton}
                    onPress={() => navigation.navigate('GenerateWorkout')}
                >
                    <Text style={styles.generateButtonText}>✨ Genera con IA</Text>
                </TouchableOpacity>
            </View>

            {/* Assign Group Modal */}
            <Modal
                visible={assignTarget !== null}
                transparent
                animationType="slide"
                onRequestClose={() => setAssignTarget(null)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setAssignTarget(null)}
                >
                    <View style={styles.modalSheet}>
                        <View style={styles.modalHandle} />
                        <Text style={styles.modalTitle}>Assegna a un Gruppo</Text>
                        <Text style={styles.modalSubtitle} numberOfLines={1}>
                            {assignTarget?.title}
                        </Text>

                        <FlatList
                            data={groups}
                            keyExtractor={(g) => g.id}
                            style={styles.groupList}
                            renderItem={({ item: g }) => (
                                <TouchableOpacity
                                    style={[
                                        styles.groupOption,
                                        assignTarget?.group_id === g.id && styles.groupOptionActive,
                                    ]}
                                    onPress={() => handleAssignGroup(g.id)}
                                >
                                    <View style={[styles.groupOptionDot, { backgroundColor: g.color }]} />
                                    <Text style={styles.groupOptionName}>{g.name}</Text>
                                    {assignTarget?.group_id === g.id && (
                                        <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                                    )}
                                </TouchableOpacity>
                            )}
                            ListEmptyComponent={
                                <Text style={styles.noGroupsText}>
                                    Nessun gruppo disponibile. Crea un gruppo prima dalla sezione "Gruppi".
                                </Text>
                            }
                        />

                        {/* Remove from group option */}
                        {assignTarget?.group_id && (
                            <TouchableOpacity
                                style={styles.removeGroupOption}
                                onPress={() => handleAssignGroup(null)}
                            >
                                <Ionicons name="close-circle-outline" size={20} color="#EF4444" style={{ marginRight: 10 }} />
                                <Text style={styles.removeGroupText}>Rimuovi dal Gruppo</Text>
                            </TouchableOpacity>
                        )}

                        <TouchableOpacity
                            style={styles.cancelOption}
                            onPress={() => setAssignTarget(null)}
                        >
                            <Text style={styles.cancelText}>Annulla</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            </Modal>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#F8FAFC' },

    // Header
    headerRow: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 16, marginBottom: 12, marginTop: 4,
    },
    headerTitle: { fontSize: 24, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.5 },
    headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    headerBtn: {
        flexDirection: 'row', alignItems: 'center', gap: 5,
        backgroundColor: colors.primarySubtle,
        borderWidth: 1, borderColor: colors.primaryBorder,
        paddingHorizontal: 11, paddingVertical: 7, borderRadius: 20,
    },
    headerBtnText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
    historyBtn: {
        flexDirection: 'row', alignItems: 'center', gap: 5,
        backgroundColor: colors.secondarySubtle,
        borderWidth: 1, borderColor: colors.secondaryBorder,
        paddingHorizontal: 11, paddingVertical: 7, borderRadius: 20,
    },
    historyBtnText: { color: colors.secondary, fontWeight: '700', fontSize: 13 },
    settingsBtn: {
        width: 34, height: 34, borderRadius: 17,
        backgroundColor: colors.cardMuted, alignItems: 'center', justifyContent: 'center',
    },

    // List
    listContent: { padding: 16, paddingBottom: 100 },

    // Section
    sectionHeader: {
        paddingVertical: 8,
        paddingHorizontal: 4,
        flexDirection: 'row', alignItems: 'center', marginTop: 12, marginBottom: 8,
    },
    sectionDot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
    sectionTitle: { fontSize: 15, fontWeight: '700', color: '#334155', flex: 1 },
    sectionCount: {
        fontSize: 12, fontWeight: '700', color: colors.primary,
        backgroundColor: colors.primarySubtle, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 10,
    },

    // Card
    card: {
        backgroundColor: '#FFFFFF', borderRadius: 14, padding: 16, marginBottom: 12,
        borderWidth: 1, borderColor: '#F1F5F9',
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 2,
    },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    titleContainer: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 },
    cardTitle: { fontSize: 16, fontWeight: '700', color: '#1E293B', flexShrink: 1 },
    badgeAi: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: colors.secondarySubtle,
        borderWidth: 1, borderColor: colors.secondaryBorder,
        paddingHorizontal: 7, paddingVertical: 2, borderRadius: 12, marginLeft: 8,
    },
    badgeAiText: { fontSize: 10, fontWeight: '800', color: colors.secondary, marginLeft: 3 },
    cardActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    folderBtn: {},
    cardDescription: { fontSize: 13, color: '#64748B', marginTop: 6, marginBottom: 12, lineHeight: 18 },
    cardFooter: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#F8FAFC', paddingTop: 10 },
    infoTag: { flexDirection: 'row', alignItems: 'center', marginRight: 16 },
    infoText: { fontSize: 12, color: '#64748B', marginLeft: 4, fontWeight: '500' },

    // Empty
    emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
    emptyTitle: { fontSize: 18, fontWeight: 'bold', color: '#475569', marginTop: 12 },
    emptySubtitle: {
        fontSize: 14, color: '#94A3B8', textAlign: 'center',
        marginHorizontal: 32, marginTop: 4,
    },

    // Action buttons
    actionButtonsRow: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        flexDirection: 'row', justifyContent: 'space-between',
        paddingHorizontal: 16, paddingVertical: 14,
        backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#F1F5F9',
        shadowColor: '#000', shadowOffset: { width: 0, height: -3 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 4,
    },
    manualButton: {
        flex: 0.48, backgroundColor: '#F8FAFC', paddingVertical: 14,
        borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0',
    },
    manualButtonText: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
    generateButton: {
        flex: 0.48, backgroundColor: colors.primary, paddingVertical: 14,
        borderRadius: 12, alignItems: 'center',
        shadowColor: colors.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4,
    },
    generateButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },

    // Modal
    modalOverlay: {
        flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)', justifyContent: 'flex-end',
    },
    modalSheet: {
        backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24,
        padding: 20, paddingBottom: 36, maxHeight: '70%',
    },
    modalHandle: {
        width: 40, height: 4, backgroundColor: '#CBD5E1',
        borderRadius: 2, alignSelf: 'center', marginBottom: 16,
    },
    modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#0F172A', marginBottom: 4 },
    modalSubtitle: { fontSize: 13, color: '#64748B', marginBottom: 16 },
    groupList: { maxHeight: 280 },
    groupOption: {
        flexDirection: 'row', alignItems: 'center', paddingVertical: 14,
        borderBottomWidth: 1, borderBottomColor: '#F1F5F9',
    },
    groupOptionActive: { backgroundColor: colors.primarySubtle, borderRadius: 10, paddingHorizontal: 8 },
    groupOptionDot: { width: 12, height: 12, borderRadius: 6, marginRight: 12 },
    groupOptionName: { flex: 1, fontSize: 15, fontWeight: '600', color: '#1E293B' },
    noGroupsText: { fontSize: 13, color: '#94A3B8', textAlign: 'center', paddingVertical: 20 },
    removeGroupOption: {
        flexDirection: 'row', alignItems: 'center', paddingVertical: 14,
        borderTopWidth: 1, borderTopColor: '#F1F5F9', marginTop: 8,
    },
    removeGroupText: { fontSize: 15, color: '#EF4444', fontWeight: '600' },
    cancelOption: {
        backgroundColor: '#F1F5F9', borderRadius: 12, paddingVertical: 14,
        alignItems: 'center', marginTop: 10,
    },
    cancelText: { fontSize: 15, fontWeight: '600', color: '#475569' },
    activeSessionBanner: {
        backgroundColor: colors.primary,
        marginHorizontal: 16,
        marginBottom: 16,
        borderRadius: 14,
        padding: 16,
        flexDirection: 'row',
        alignItems: 'center',
        elevation: 4,
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 8,
    },
    activeSessionBannerTextContainer: {
        flex: 1,
        marginLeft: 12,
    },
    activeSessionTitle: {
        color: '#fff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    activeSessionSubtitle: {
        color: '#FCE7F0',
        fontSize: 14,
        marginTop: 2,
    },
});
