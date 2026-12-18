import * as SecureStore from 'expo-secure-store';
import type { ExerciseItem } from '../store/activeSessionStore';

const TOKEN_KEY = 'github-workout-update-token';
const GITHUB_API_URL = 'https://api.github.com/repos/GiuseppeDanieleFalco/WorkoutUpdate/contents/workouts.json';
const GITHUB_API_HEADERS = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
};

interface SessionExercise extends Record<string, unknown> {
    session_id: string;
    name: string;
    weekday: null;
    completed_at: string;
    session_duration_minutes: number;
    session_duration_seconds: number;
    exercises: {
        equipment: string;
        name: string;
        primary_muscles: string[];
        reps: string;
        rest_seconds: number;
        sets: number;
        actual_sets: {
            set_number: number;
            reps_completed: number;
            weight_kg: number;
            completed: boolean;
        }[];
    }[];
}

interface ContentsResponse {
    sha?: string;
    content?: string;
    encoding?: string;
    message?: string;
}

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const encodeUtf8 = (value: string): number[] => {
    const bytes: number[] = [];

    for (const character of value) {
        const codePoint = character.codePointAt(0)!;
        if (codePoint <= 0x7f) {
            bytes.push(codePoint);
        } else if (codePoint <= 0x7ff) {
            bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
        } else if (codePoint <= 0xffff) {
            bytes.push(
                0xe0 | (codePoint >> 12),
                0x80 | ((codePoint >> 6) & 0x3f),
                0x80 | (codePoint & 0x3f),
            );
        } else {
            bytes.push(
                0xf0 | (codePoint >> 18),
                0x80 | ((codePoint >> 12) & 0x3f),
                0x80 | ((codePoint >> 6) & 0x3f),
                0x80 | (codePoint & 0x3f),
            );
        }
    }

    return bytes;
};

const bytesToBase64 = (bytes: number[]): string => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let encoded = '';

    for (let index = 0; index < bytes.length; index += 3) {
        const first = bytes[index];
        const hasSecond = index + 1 < bytes.length;
        const hasThird = index + 2 < bytes.length;
        const second = hasSecond ? bytes[index + 1] : 0;
        const third = hasThird ? bytes[index + 2] : 0;

        encoded += alphabet[first >> 2];
        encoded += alphabet[((first & 0x03) << 4) | (second >> 4)];
        encoded += hasSecond ? alphabet[((second & 0x0f) << 2) | (third >> 6)] : '=';
        encoded += hasThird ? alphabet[third & 0x3f] : '=';
    }

    return encoded;
};

const base64ToUtf8 = (value: string): string => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const cleanValue = value.replace(/\s/g, '');
    const bytes: number[] = [];

    for (let index = 0; index < cleanValue.length; index += 4) {
        const first = alphabet.indexOf(cleanValue[index]);
        const second = alphabet.indexOf(cleanValue[index + 1]);
        const third = cleanValue[index + 2] === '=' ? 0 : alphabet.indexOf(cleanValue[index + 2]);
        const fourth = cleanValue[index + 3] === '=' ? 0 : alphabet.indexOf(cleanValue[index + 3]);

        bytes.push((first << 2) | (second >> 4));
        if (cleanValue[index + 2] !== '=') bytes.push(((second & 0x0f) << 4) | (third >> 2));
        if (cleanValue[index + 3] !== '=') bytes.push(((third & 0x03) << 6) | fourth);
    }

    let decoded = '';
    for (let index = 0; index < bytes.length;) {
        const first = bytes[index++];
        if (first <= 0x7f) {
            decoded += String.fromCodePoint(first);
        } else if (first <= 0xdf) {
            decoded += String.fromCodePoint(((first & 0x1f) << 6) | (bytes[index++] & 0x3f));
        } else if (first <= 0xef) {
            decoded += String.fromCodePoint(
                ((first & 0x0f) << 12) |
                ((bytes[index++] & 0x3f) << 6) |
                (bytes[index++] & 0x3f),
            );
        } else {
            decoded += String.fromCodePoint(
                ((first & 0x07) << 18) |
                ((bytes[index++] & 0x3f) << 12) |
                ((bytes[index++] & 0x3f) << 6) |
                (bytes[index++] & 0x3f),
            );
        }
    }

    return decoded;
};

const getApiError = async (response: Response): Promise<string> => {
    const body = await response.text();
    if (!body) return `GitHub API error (${response.status})`;

    try {
        const errorBody: unknown = JSON.parse(body);
        if (isJsonObject(errorBody) && typeof errorBody.message === 'string') {
            return `GitHub API error (${response.status}): ${errorBody.message}`;
        }
    } catch {
        return `GitHub API error (${response.status}): ${body}`;
    }

    return `GitHub API error (${response.status})`;
};

export const getGithubToken = () => SecureStore.getItemAsync(TOKEN_KEY);

export const saveGithubToken = (token: string) =>
    SecureStore.setItemAsync(TOKEN_KEY, token.trim());

export const removeGithubToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);

export const syncCompletedWorkout = async ({
    sessionId,
    workoutTitle,
    completedAt,
    durationSeconds,
    exercises,
}: {
    sessionId: string;
    workoutTitle: string;
    completedAt: string;
    durationSeconds: number;
    exercises: ExerciseItem[];
}): Promise<void> => {
    const token = await getGithubToken();
    if (!token) {
        throw new Error('GitHub token not configured. Add it in Settings to enable sync.');
    }

    const headers = {
        ...GITHUB_API_HEADERS,
        Authorization: `Bearer ${token}`,
    };

    const getResponse = await fetch(GITHUB_API_URL, { headers });
    let document: Record<string, unknown>;
    let sha: string | undefined;

    if (getResponse.status === 404) {
        document = {
            days: [],
            name: 'Workout Session History',
            schema_version: 1,
        };
    } else {
        if (!getResponse.ok) throw new Error(await getApiError(getResponse));

        const file: ContentsResponse = await getResponse.json();
        if (!file.sha || !file.content || file.encoding !== 'base64') {
            throw new Error('GitHub returned an unsupported file response for workouts.json.');
        }

        let parsed: unknown;
        try {
            parsed = JSON.parse(base64ToUtf8(file.content));
        } catch {
            throw new Error('workouts.json is not valid JSON; it was not overwritten.');
        }
        if (!isJsonObject(parsed) || !Array.isArray(parsed.days)) {
            throw new Error('workouts.json must contain a top-level days array; it was not overwritten.');
        }

        document = parsed;
        sha = file.sha;
    }

    const days = document.days as unknown[];
    if (days.some((day) => isJsonObject(day) && day.session_id === sessionId)) return;

    const session: SessionExercise = {
        session_id: sessionId,
        name: `${workoutTitle} — ${completedAt.slice(0, 10)}`,
        weekday: null,
        completed_at: completedAt,
        session_duration_minutes: Math.max(1, Math.round(durationSeconds / 60)),
        session_duration_seconds: durationSeconds,
        exercises: exercises.map((exercise) => ({
            equipment: exercise.equipment ?? '',
            name: exercise.exercise_name,
            primary_muscles: exercise.primaryMuscles ?? [],
            reps: exercise.target_reps,
            rest_seconds: exercise.rest_seconds,
            sets: exercise.target_sets,
            actual_sets: exercise.sets
                .filter((set) => {
                    const reps = parseInt(set.reps, 10);
                    const weight = parseFloat(set.weightKg.replace(',', '.'));
                    return set.completed || reps > 0 || weight > 0;
                })
                .map((set) => ({
                    set_number: set.setNumber,
                    reps_completed: parseInt(set.reps, 10) || 0,
                    weight_kg: parseFloat(set.weightKg.replace(',', '.')) || 0,
                    completed: set.completed,
                })),
        })),
    };

    const updatedDocument = {
        ...document,
        days: [...days, session],
        name: typeof document.name === 'string' ? document.name : 'Workout Session History',
        schema_version: typeof document.schema_version === 'number' ? document.schema_version : 1,
        updated_at: new Date().toISOString(),
    };
    const body: Record<string, unknown> = {
        message: `Save workout session: ${workoutTitle}`,
        content: bytesToBase64(encodeUtf8(JSON.stringify(updatedDocument, null, 2))),
    };
    if (sha) body.sha = sha;

    const putResponse = await fetch(GITHUB_API_URL, {
        method: 'PUT',
        headers: {
            ...headers,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
    });
    if (!putResponse.ok) throw new Error(await getApiError(putResponse));
};
