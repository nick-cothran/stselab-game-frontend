import { useCallback, useEffect, useRef, useState } from 'react';
import { postRequest } from './Api';
import { getObjectFromStorage, saveObjectToStorage } from './Utils';

type RecoveryState = 'checking' | 'ready' | 'error';
// Reconcile once on the first scored screen per identity per page load, not on every round.
const checkedIdentities = new Set<string>();

export function useRoundRecovery(
    game: 'golf' | 'arm', sessionId: number | null, playerId: string | null, round: number,
    finishedRounds: Array<Boolean>, setFinishedRound: (value: Array<Boolean>) => void,
) {
    const [state, setState] = useState<RecoveryState>('checking');
    const [errorMessage, setErrorMessage] = useState('Couldn’t check your saved result. Please retry before playing.');
    const [attempt, setAttempt] = useState(0);
    const current = useRef({ finishedRounds, setFinishedRound });
    current.current = { finishedRounds, setFinishedRound };
    const identity = `${sessionId}:${playerId}`;
    const storageKey = `stse-pending:${game}:${identity}:${round}`;

    const complete = useCallback(() => {
        const saved = getObjectFromStorage('finishedRound');
        const values: Array<Boolean> = saved?.sessionId === sessionId && saved?.playerId === playerId && Array.isArray(saved.data)
            ? [...saved.data] : [...current.current.finishedRounds];
        values[round] = true;
        saveObjectToStorage('finishedRound', { playerId, sessionId, data: values });
        current.current.setFinishedRound(values);
    }, [playerId, sessionId, round]);

    const pending = useCallback(() => localStorage.getItem(storageKey), [storageKey]);
    const remember = useCallback((payload: string) => localStorage.setItem(storageKey, payload), [storageKey]);
    const clear = useCallback(() => localStorage.removeItem(storageKey), [storageKey]);

    useEffect(() => {
        if (!sessionId || !playerId || (game === 'golf' && round === 2)) {
            setState('ready');
            return;
        }
        let active = true;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const request = async (endpoint: string, payload: string) => {
            const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => { controller.abort(); reject(new Error('Recovery timed out')); }, 15000);
            });
            try {
                return await Promise.race([postRequest(endpoint, payload, controller.signal), timeout]);
            } finally {
                if (timer) clearTimeout(timer);
            }
        };
        async function reconcile() {
            setState('checking');
            try {
                const existing = getObjectFromStorage('finishedRound');
                if (existing?.sessionId === sessionId && existing?.playerId === playerId && existing.data?.[round]) {
                    if (active) { complete(); clear(); }
                    return;
                }
                const payload = pending();
                if (payload) {
                    const response = await request(game === 'arm' ? 'player/armRoundResult' : 'player/roundResult', payload);
                    if (!response.success) {
                        if (response.conflict && active) setErrorMessage('A different result was already saved. Please contact the host.');
                        throw new Error(response.error || 'Unable to confirm result');
                    }
                    if (active) { complete(); clear(); }
                    return;
                }
                if (!checkedIdentities.has(identity)) {
                    const response = await request(game === 'arm' ? '/session/armroundresults' : '/session/roundresults', JSON.stringify({ sessionId, round }));
                    if (!response.success || !Array.isArray(response.results)) throw new Error('Unable to check saved result');
                    const player = response.results.find((entry: any) => String(entry.id).toLowerCase() === String(playerId).toLowerCase());
                    if (!player) throw new Error('Player not found in results');
                    if (active) {
                        checkedIdentities.add(identity);
                        if (game === 'arm' ? player.weight != null : player.shots != null) complete();
                    }
                }
                if (active) setState('ready');
            } catch (error) {
                if (active) setState('error');
            }
        }
        reconcile();
        return () => { active = false; if (timer) clearTimeout(timer); controller.abort(); };
    }, [attempt, clear, complete, game, identity, pending, playerId, round, sessionId]);

    return { state, errorMessage, retry: () => setAttempt(value => value + 1), pending, remember, clear, complete };
}
