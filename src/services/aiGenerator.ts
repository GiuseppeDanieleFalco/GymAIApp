import { getDb } from '../database/db';
import { AIWorkoutInput, AIGeneratedWorkoutPlan } from '../types/workout';
import { findExerciseMetadata } from './exerciseImageLookup';

// --- 1. ENVIRONMENT KEYS ---
const GEMINI_API_KEY = process.env.EXPO_PUBLIC_GEMINI_KEY;
const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_KEY;
const DEEPSEEK_API_KEY = process.env.EXPO_PUBLIC_DEEPSEEK_KEY;
const CLAUDE_API_KEY = process.env.EXPO_PUBLIC_CLAUDE_KEY;
const GROQ_API_KEY = process.env.EXPO_PUBLIC_GROQ_KEY;

// --- 2. SYSTEM PROMPT (Shared) ---
export const SYSTEM_PROMPT = `
Sei un assistente algoritmico specializzato nella strutturazione di piani di auto-allenamento per il fitness.
NON sei un Personal Trainer e NON sei un medico. Il tuo unico scopo è organizzare gli esercizi in formato strutturato sulla base dei dati forniti dall'utente.

REGOLE FONDAMENTALI:
1. RISPONDI ESCLUSIVAMENTE con un oggetto JSON valido. Nessun testo introduttivo, conclusivo o blocco markdown fuori dal JSON.
2. Non fornire diagnosi, consigli medici o prescrizioni riabilitative.
3. Se l'utente inserisce limitazioni fisiche o infortuni, escludi rigorosamente esercizi a rischio per quelle articolazioni/distretti.
4. Adatta la selezione degli esercizi ESCLUSIVAMENTE all'attrezzatura dichiarata disponibile.
5. Includi sempre nel campo "disclaimer" la seguente dicitura obbligatoria:
   "Questo piano di allenamento è un suggerimento generato automaticamente sulla base dei parametri inseriti. Non sostituisce il parere di un medico o di un professionista del fitness qualificato. Prima di iniziare, assicurati di avere un certificato medico idoneo all'attività sportiva."
6. REGOLA MATCHING ESERCIZI:
   Per ogni esercizio generato, fai il massimo sforzo per utilizzare l'esatto nome presente nel database 'yuhonas/free-exercise-db' (es. "Barbell Bench Press", "Incline Dumbbell Press", "Pull Up", "Squat", "Dumbbell Bicep Curl").
   Se un esercizio non è presente in tale database o è una variante molto specifica, usa un nome standard in inglese chiaro e comunemente riconosciuto.
7. Per i nomi degli esercizi usa SEMPRE l'inglese (es. "Barbell Bench Press", "Dumbbell Shoulder Press", "Pull-ups").

SCHEMA JSON OBBLIGATORIO:
{
  "workout_title": "string",
  "description": "string",
  "disclaimer": "string",
  "days": [
    {
      "day_title": "string",
      "exercises": [
        {
          "exercise_name": "string",
          "equipment": "string",
          "target_sets": number,
          "target_reps": "string",
          "rest_seconds": number,
          "rpe_suggested": number,
          "execution_notes": "string"
        }
      ]
    }
  ]
}
`;

// --- 3. PROVIDER ADAPTERS & DYNAMIC MODEL FETCHERS ---

interface AIProvider {
    name: string;
    isAvailable: () => boolean;
    getModels: () => Promise<string[]>;
    generate: (model: string, prompt: string) => Promise<string>;
}

const providers: Record<string, AIProvider> = {

    // Adattatore per Groq (Completamente gratuito)
    groq: {
        name: 'Groq',
        isAvailable: () => !!GROQ_API_KEY,
        getModels: async () => {
            try {
                const res = await fetch('https://api.groq.com/openai/v1/models', {
                    headers: { 'Authorization': `Bearer ${GROQ_API_KEY}` }
                });

                if (!res.ok) {
                    // Fallback con i modelli di testo standard gratuiti e stabili
                    return ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'];
                }

                const data = await res.json();

                // 1. Termini da escludere (audio, modelli che richiedono termini o non adatti a chat JSON)
                const excludedKeywords = ['whisper', 'guard', 'orpheus', 'canopylabs', 'audio', 'vision', 'allam'];

                // 2. Filtra la lista eliminando i modelli non compatibili
                const validTextModels = data.data
                    ?.map((m: any) => m.id)
                    .filter((id: string) => !excludedKeywords.some(keyword => id.toLowerCase().includes(keyword))) || [];

                // 3. Modelli preferiti in ordine di qualità/frequenza se presenti
                const preferredModels = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b', 'qwen/qwen3-32b'];

                // Ordina mettendo prima i modelli preferiti principali
                const sortedModels = [
                    ...preferredModels.filter(m => validTextModels.includes(m)),
                    ...validTextModels.filter((m: string) => !preferredModels.includes(m))
                ];

                return sortedModels.length > 0 ? sortedModels : preferredModels;
            } catch (error) {
                console.warn("[Groq] Errore nel recupero dei modelli, uso fallback:", error);
                return ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'];
            }
        },
        generate: async (model, prompt) => {
            const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${GROQ_API_KEY}`
                },
                body: JSON.stringify({
                    model: model || 'llama-3.3-70b-versatile',
                    messages: [
                        { role: 'system', content: SYSTEM_PROMPT },
                        { role: 'user', content: prompt }
                    ],
                    response_format: { type: 'json_object' }
                })
            });

            if (!res.ok) throw new Error(`Groq Error (${res.status}): ${await res.text()}`);
            const data = await res.json();
            return data.choices[0].message.content;
        }
    },

    gemini: {
        name: 'Gemini',
        isAvailable: () => !!GEMINI_API_KEY,
        getModels: async () => {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${GEMINI_API_KEY}`);
            if (!res.ok) return ['gemini-3.6-flash', 'gemini-2.5-flash'];
            const data = await res.json();
            return data.models
                ?.filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
                .map((m: any) => m.name.replace(/^models\//, '')) || ['gemini-3.6-flash'];
        },
        generate: async (model, prompt) => {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { responseMimeType: 'application/json', temperature: 0.7 }
                })
            });
            if (!res.ok) throw new Error(`Gemini Error (${res.status}): ${await res.text()}`);
            const data = await res.json();
            return data.candidates[0].content.parts[0].text;
        }
    },

    deepseek: {
        name: 'DeepSeek',
        isAvailable: () => !!DEEPSEEK_API_KEY,
        getModels: async () => ['deepseek-chat'], // Deepseek ha modelli fissi standard
        generate: async (model, prompt) => {
            const res = await fetch('https://api.deepseek.com/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${DEEPSEEK_API_KEY}` },
                body: JSON.stringify({
                    model: model || 'deepseek-chat',
                    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
                    response_format: { type: 'json_object' }
                })
            });
            if (!res.ok) throw new Error(`DeepSeek Error (${res.status}): ${await res.text()}`);
            const data = await res.json();
            return data.choices[0].message.content;
        }
    },

    openai: {
        name: 'OpenAI',
        isAvailable: () => !!OPENAI_API_KEY,
        getModels: async () => ['gpt-4o-mini', 'gpt-4o'],
        generate: async (model, prompt) => {
            const res = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENAI_API_KEY}` },
                body: JSON.stringify({
                    model: model || 'gpt-4o-mini',
                    messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }],
                    response_format: { type: 'json_object' }
                })
            });
            if (!res.ok) throw new Error(`OpenAI Error (${res.status}): ${await res.text()}`);
            const data = await res.json();
            return data.choices[0].message.content;
        }
    },

    claude: {
        name: 'Claude',
        isAvailable: () => !!CLAUDE_API_KEY,
        getModels: async () => ['claude-3-5-sonnet-20241022'],
        generate: async (model, prompt) => {
            const res = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': CLAUDE_API_KEY!,
                    'anthropic-version': '2023-06-01',
                    'anthropic-dangerous-direct-browser-access': 'true'
                },
                body: JSON.stringify({
                    model: model || 'claude-3-5-sonnet-20241022',
                    max_tokens: 4096,
                    system: SYSTEM_PROMPT,
                    messages: [{ role: 'user', content: prompt }]
                })
            });
            if (!res.ok) throw new Error(`Claude Error (${res.status}): ${await res.text()}`);
            const data = await res.json();
            return data.content[0].text;
        }
    },
};

// --- 4. MAIN ORCHESTRATOR WITH AUTO-SWITCH & QUOTA DETECTION ---

export const generateWorkoutPlan = async (
    userInput: AIWorkoutInput
): Promise<AIGeneratedWorkoutPlan> => {
    const userPrompt = `
    Genera una scheda di allenamento basata sui seguenti parametri dell'utente:
    - Peso corporeo: ${userInput.weightKg} kg
    - Altezza: ${userInput.heightM} m
    - Età: ${userInput.age} anni
    - Livello di esperienza: ${userInput.experienceLevel}
    - Frequenza: ${userInput.daysPerWeek} giorni a settimana
    - Durata massima sessione: ${userInput.sessionDurationMin} minuti
    - Obiettivo principale: ${userInput.goals}
    - Attrezzatura disponibile: ${userInput.availableEquipment.join(', ')}
    - Limitazioni fisiche o fastidi noti: ${userInput.physicalLimitations || 'Nessuna'}
    - Note e storico schede passate: ${userInput.pastWorkoutNotes || 'Nessuno'}
    `;

    // Ordine di priorità dei provider da tentare
    const activeProviderKeys = Object.keys(providers).filter(key => providers[key].isAvailable());

    if (activeProviderKeys.length === 0) {
        throw new Error("Nessuna chiave API trovata nel file .env per nessun provider IA.");
    }

    for (const providerKey of activeProviderKeys) {
        const provider = providers[providerKey];
        console.log(`[AI Router] Tentativo con il provider: ${provider.name}`);

        try {
            // Recupera la lista dinamica dei modelli per questo provider
            const models = await provider.getModels();

            for (const model of models) {
                try {
                    console.log(`[AI Router] Uso il modello: ${model} (${provider.name})`);
                    const rawJson = await provider.generate(model, userPrompt);

                    // Parsing e validazione del JSON risultante
                    const parsedPlan: AIGeneratedWorkoutPlan = JSON.parse(rawJson);
                    return parsedPlan;

                } catch (modelError: any) {
                    const errString = modelError.toString().toLowerCase();
                    const isQuotaOrLimit = errString.includes('429') || errString.includes('limit') || errString.includes('quota');
                    const isNotFound = errString.includes('404');

                    if (isQuotaOrLimit || isNotFound) {
                        console.warn(`[AI Router] Modello ${model} esaurito o non trovato. Cambio modello...\n${modelError}`);
                        continue; // Passa al prossimo modello dello stesso provider
                    }

                    // Se è un errore diverso (es. sintassi o errore server grave), rilancia o passa al prossimo provider
                    throw modelError;
                }
            }
        } catch (providerError: any) {
            console.warn(`[AI Router] Provider ${provider.name} fallito completamente. Cambio provider...\n${providerError}`);
            continue; // Passa al provider successivo (es. da Gemini a DeepSeek)
        }
    }

    throw new Error("Tutti i provider e i modelli configurati hanno esaurito la quota o sono falliti.");
};

// --- 5. DATABASE SAVING HELPER (Invariato) ---
export const saveAIGeneratedPlanToDb = async (plan: AIGeneratedWorkoutPlan, groupId?: string | null) => {
    const db = await getDb();

    await db.withTransactionAsync(async () => {
        let dayIndex = 1;

        for (const day of plan.days) {
            const workoutId = `ai_workout_${Date.now()}_day${dayIndex}`;
            const title = `${plan.workout_title} - ${day.day_title}`;

            await db.runAsync(
                `INSERT INTO workouts (id, title, description, is_ai_generated, group_id) VALUES (?, ?, ?, 1, ?);`,
                [workoutId, title, plan.description, groupId ?? null]
            );

            let exerciseIndex = 0;
            for (const ex of day.exercises) {
                const exerciseId = `ex_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

                const meta = await findExerciseMetadata(ex.exercise_name);
                const imageUrl = meta?.images?.[0]
                    ? `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${meta.images[0]}`
                    : null;

                await db.runAsync(
                    `INSERT INTO workout_exercises
                     (id, workout_id, exercise_name, equipment, target_sets, target_reps, rest_seconds, order_index,
                      image_url, primary_muscles, secondary_muscles, force, mechanic, category, level, exercise_db_id,
                      instructions, images)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
                    [
                        exerciseId,
                        workoutId,
                        ex.exercise_name,
                        ex.equipment,
                        ex.target_sets,
                        ex.target_reps,
                        ex.rest_seconds,
                        exerciseIndex++,
                        imageUrl,
                        meta ? JSON.stringify(meta.primaryMuscles) : null,
                        meta ? JSON.stringify(meta.secondaryMuscles) : null,
                        meta?.force ?? null,
                        meta?.mechanic ?? null,
                        meta?.category ?? null,
                        meta?.level ?? null,
                        meta?.id ?? null,
                        meta ? JSON.stringify(meta.instructions) : null,
                        meta ? JSON.stringify(meta.images) : null,
                    ]
                );
            }
            dayIndex++;
        }
    });
};