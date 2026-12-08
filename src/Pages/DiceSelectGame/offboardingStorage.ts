import { getObjectFromStorage, saveObjectToStorage } from '../../Utils/Utils';

export type OffboardingStage = 'golf' | 'arm';

export const emptySurveyAnswers = {
    finalReasoning: '',
    reasoning2: '',
    reasoning3: '',
    reasoning4: '',
    reasoning5: '',
};

export type OffboardingAnswers = typeof emptySurveyAnswers;

export type OffboardingDraft = {
    diceResultId: number;
    answers: OffboardingAnswers;
    submitted: boolean;
};

export function offboardingKey(stage: OffboardingStage | undefined, sessionId: number | null, playerId: string | null) {
    if (!stage || !sessionId || !playerId) return null;
    return `diceOffboarding:${stage}:${sessionId}:${playerId}`;
}

export function readOffboardingDraft(key: string | null): OffboardingDraft | null {
    if (!key) return null;
    try {
        const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null') as OffboardingDraft | null;
        if (draft && Number.isInteger(draft.diceResultId) && draft.diceResultId > 0 &&
            typeof draft.submitted === 'boolean' &&
            Object.keys(emptySurveyAnswers).every(field => typeof draft.answers?.[field as keyof OffboardingAnswers] === 'string')) {
            return draft;
        }
    } catch {
        // An unreadable draft cannot be resumed.
    }
    return null;
}

export function writeOffboardingDraft(key: string | null, draft: OffboardingDraft) {
    if (!key) return true;
    try {
        sessionStorage.setItem(key, JSON.stringify(draft));
        return true;
    } catch {
        return false;
    }
}

export function hasFinishedOffboarding(stage: OffboardingStage, sessionId: number | null, playerId: string | null) {
    const key = offboardingKey(stage, sessionId, playerId);
    if (!key) return false;
    try {
        if (getObjectFromStorage(`${key}:finished`) === true) return true;
        // Golf used a shared marker before stage-specific completion was added.
        if (stage === 'golf' && !readOffboardingDraft(key)) {
            const legacy = getObjectFromStorage('diceGameFinished');
            return legacy?.sessionId === sessionId && legacy?.playerId === playerId && legacy?.onboarding === false;
        }
    } catch {
        // An unreadable marker cannot establish completion.
    }
    return false;
}

export function finishOffboarding(key: string | null) {
    if (!key) return;
    try {
        saveObjectToStorage(`${key}:finished`, true);
        sessionStorage.removeItem(key);
    } catch {
        // Browser storage failures do not undo a confirmed database save.
    }
}
