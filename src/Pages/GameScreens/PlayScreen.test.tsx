import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import { runSimEntireHole } from '../../Utils/Simulation';
import PlayScreen from './PlayScreen';

jest.mock('../../App', () => ({ UserContext: require('react').createContext({}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('../../Utils/Simulation', () => ({
    runSimEntireHole: jest.fn().mockResolvedValue({ shots: 4, cost: 2 }),
    runDS: jest.fn(), runLP: jest.fn(), runDAP: jest.fn(),
}));
jest.mock('../../ReusableComponents/PlayGolfBackground', () => () => null);
jest.mock('../../ReusableComponents/FactoryBackground', () => () => null);
jest.mock('./RoundScreens/ProfessionalOnly', () => (props: any) => (
    <button disabled={props.playingRound} onClick={() => props.playRound('h', 'A considered answer', 1)}>Submit round</button>
));
jest.mock('./RoundScreens/AmateurOnly', () => () => null);
jest.mock('./RoundScreens/EntireHole', () => () => null);
jest.mock('./RoundScreens/TournamentStage', () => () => null);

const user = {
    isHost: false, sessionId: 123456, playerId: 'player', playerColor: 'blue',
    setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn(),
};

beforeEach(() => {
    jest.clearAllMocks();
    (runSimEntireHole as jest.Mock).mockResolvedValue({ shots: 4, cost: 2 });
    localStorage.clear();
    sessionStorage.clear();
    window.alert = jest.fn();
});

test('a successful golf save sends the round and records completion', async () => {
    (postRequest as jest.Mock).mockImplementation((endpoint: string) => Promise.resolve(endpoint.startsWith('/session/') ? { success: true, results: [{ id: 'player' }] } : { success: true }));
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><PlayScreen round={1} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit round' }));
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    expect(postRequest).toHaveBeenCalledWith('player/roundResult', expect.any(String));
    const payload = JSON.parse((postRequest as jest.Mock).mock.calls.find((call: any[]) => call[0] === 'player/roundResult')[1]);
    expect(payload).toMatchObject({ playerId: 'player', round: 1, shots: 4, reasoning: 'A considered answer' });
    expect(setFinished.mock.calls[0][0][1]).toBe(true);
});

test('a rejected golf save does not mark the round complete and permits another attempt', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ error: 'Database unavailable' });
    const setFinished = jest.fn();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<UserContext.Provider value={user}><PlayScreen round={1} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Submit round' }));
    expect(await screen.findByRole('button', { name: 'Retry submission' })).toBeEnabled();
    expect(setFinished).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Submit round' })).not.toBeInTheDocument();
    log.mockRestore();
});

const knownFailure = process.env.REACT_APP_RUN_KNOWN_FAILURES === 'true' ? test : test.skip;
test('a successful round does not mutate the existing completion array', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    const original = Array(20).fill(false);
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><PlayScreen round={1} finishedRounds={original} setFinishedRound={setFinished} /></UserContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Submit round' }));
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    expect(original[1]).toBe(false);
    expect(setFinished.mock.calls[0][0]).not.toBe(original);
});

test('a lost save response can be retried without changing the submitted score', async () => {
    (runSimEntireHole as jest.Mock)
        .mockResolvedValueOnce({ shots: 4, cost: 2 })
        .mockResolvedValueOnce({ shots: 9, cost: 7 });
    (postRequest as jest.Mock)
        .mockRejectedValueOnce(new Error('Response lost'))
        .mockResolvedValueOnce({ success: true });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><PlayScreen round={1} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Submit round' }));
    await waitFor(() => expect(postRequest).toHaveBeenCalledTimes(1));
    await screen.findByRole('button', { name: 'Retry submission' });
    const firstPayload = JSON.parse((postRequest as jest.Mock).mock.calls[0][1]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry submission' }));
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    const retryPayload = JSON.parse((postRequest as jest.Mock).mock.calls[1][1]);
    expect(retryPayload).toEqual(firstPayload);
    log.mockRestore();
});

test('a lost golf response is retried with the same saved payload after remount', async () => {
    (postRequest as jest.Mock).mockRejectedValueOnce(new Error('response lost'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const finished = jest.fn();
    const view = render(<UserContext.Provider value={user}><PlayScreen round={1} finishedRounds={Array(20).fill(false)} setFinishedRound={finished} /></UserContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Submit round' }));
    await screen.findByRole('button', { name: 'Retry submission' });
    const payload = (postRequest as jest.Mock).mock.calls[0][1];
    view.unmount();
    (postRequest as jest.Mock).mockResolvedValueOnce({ success: true });
    render(<UserContext.Provider value={user}><PlayScreen round={1} finishedRounds={Array(20).fill(false)} setFinishedRound={finished} /></UserContext.Provider>);
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect((postRequest as jest.Mock).mock.calls[1][1]).toEqual(payload);
    expect(runSimEntireHole).toHaveBeenCalledTimes(1);
    log.mockRestore();
});
