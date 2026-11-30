import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import { runArmArchitectureSimulation } from '../../Utils/ArmSimulation';
import ArmGameScreen from './ArmGameScreen';

jest.mock('../../App', () => ({ UserContext: require('react').createContext({}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('../../ReusableComponents/FactoryBackground', () => () => null);
jest.mock('./ArmSolverCards/ArmSolverCards', () => (props: any) => (
    <button onClick={() => props.selectSolver(1)}>Select professional</button>
));
jest.mock('../../Utils/ArmSimulation', () => ({
    armArchitectures: [{ architecture: 'Complete arm', description: '', components: [{ component: 'Arm', description: '', image: '' }] }],
    armSolverImages: ['solver.png'],
    runArmArchitectureSimulation: jest.fn(),
}));
jest.mock('antd', () => ({
    Button: ({ children, onClick, disabled }: any) => <button onClick={onClick} disabled={disabled}>{children}</button>,
    Slider: () => null,
    Tooltip: ({ children }: any) => <>{children}</>,
}));

const user = {
    isHost: false, sessionId: 123456, playerId: 'player', playerColor: 'blue',
    setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn(),
};
const knownFailure = process.env.REACT_APP_RUN_KNOWN_FAILURES === 'true' ? test : test.skip;

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    (runArmArchitectureSimulation as jest.Mock).mockReturnValue({ weight: 100, cost: 200, score: 0.5 });
    window.alert = jest.fn();
});

function selectArm() {
    fireEvent.click(screen.getByRole('button', { name: 'Complete arm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select professional' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play Round' }));
}

test('saving an arm result records the player and round', async () => {
    (postRequest as jest.Mock).mockImplementation((endpoint: string) => Promise.resolve(endpoint.startsWith('/session/') ? { success: true, results: [{ id: 'player' }] } : { success: true }));
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    await screen.findByRole('button', { name: 'Complete arm' });
    selectArm();
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    expect(postRequest).toHaveBeenCalledWith('player/armRoundResult', expect.any(String));
    expect(JSON.parse((postRequest as jest.Mock).mock.calls.find((call: any[]) => call[0] === 'player/armRoundResult')[1])).toMatchObject({ playerId: 'player', round: 13, weight: 100, score: 50 });
    expect(setFinished.mock.calls[0][0][13]).toBe(true);
});

test('an arm save error keeps the round incomplete and enables another attempt', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ error: 'Database unavailable' });
    const setFinished = jest.fn();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    selectArm();
    expect(await screen.findByRole('button', { name: 'Retry submission' })).toBeEnabled();
    expect(setFinished).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Play Round' })).not.toBeInTheDocument();
    const firstPayload = (postRequest as jest.Mock).mock.calls.find((call: any[]) => call[0] === 'player/armRoundResult')[1];
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    fireEvent.click(screen.getByRole('button', { name: 'Retry submission' }));
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    const attempts = (postRequest as jest.Mock).mock.calls.filter((call: any[]) => call[0] === 'player/armRoundResult');
    expect(attempts[1][1]).toBe(firstPayload);
    log.mockRestore();
});

test('a successful arm round does not mutate the existing completion array', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    const original = Array(20).fill(false);
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={original} setFinishedRound={setFinished} /></UserContext.Provider>);
    selectArm();
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    expect(original[13]).toBe(false);
    expect(setFinished.mock.calls[0][0]).not.toBe(original);
});

test('a lost arm response is retried with the original payload after remount', async () => {
    (postRequest as jest.Mock).mockRejectedValueOnce(new Error('response lost'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const finished = jest.fn();
    const view = render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={finished} /></UserContext.Provider>);
    selectArm();
    await screen.findByRole('button', { name: 'Retry submission' });
    const payload = (postRequest as jest.Mock).mock.calls[0][1];
    view.unmount();
    (postRequest as jest.Mock).mockResolvedValueOnce({ success: true });
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={finished} /></UserContext.Provider>);
    await waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect((postRequest as jest.Mock).mock.calls[1][1]).toEqual(payload);
    expect(runArmArchitectureSimulation).toHaveBeenCalledTimes(1);
    log.mockRestore();
});

test('a completed arm round is restored after remount', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    const first = jest.fn();
    const view = render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={first} /></UserContext.Provider>);
    selectArm();
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
    view.unmount();
    const restored = jest.fn();
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={restored} /></UserContext.Provider>);
    await waitFor(() => expect(restored).toHaveBeenCalledTimes(1));
    expect(restored.mock.calls[0][0][13]).toBe(true);
    expect(postRequest).toHaveBeenCalledTimes(1);
});

test('a server lookup failure blocks play and can be retried safely', async () => {
    localStorage.setItem('essentialPlayerInformation', JSON.stringify({ sessionId: 444, playerId: 'lookup-player' }));
    (postRequest as jest.Mock).mockRejectedValueOnce(new Error('network'))
        .mockResolvedValueOnce({ success: true, results: [{ id: 'lookup-player', weight: 0 }] });
    const restored = jest.fn();
    render(<UserContext.Provider value={{ ...user, sessionId: 444, playerId: 'lookup-player' }}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={restored} /></UserContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(restored).toHaveBeenCalledTimes(1));
    expect(restored.mock.calls[0][0][13]).toBe(true);
    expect(runArmArchitectureSimulation).not.toHaveBeenCalled();
});

test('a pending result from another player is never replayed', async () => {
    localStorage.setItem('stse-pending:arm:123456:someone-else:13', JSON.stringify({ playerId: 'someone-else', round: 13 }));
    const finished = jest.fn();
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={finished} /></UserContext.Provider>);
    expect(await screen.findByRole('button', { name: 'Complete arm' })).toBeEnabled();
    expect(postRequest).not.toHaveBeenCalled();
    expect(finished).not.toHaveBeenCalled();
});
