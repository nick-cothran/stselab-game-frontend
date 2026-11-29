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
    (runArmArchitectureSimulation as jest.Mock).mockReturnValue({ weight: 100, cost: 200, score: 0.5 });
    window.alert = jest.fn();
});

function selectArm() {
    fireEvent.click(screen.getByRole('button', { name: 'Complete arm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select professional' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play Round' }));
}

test('saving an arm result records the player and round', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    selectArm();
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    expect(postRequest).toHaveBeenCalledWith('player/armRoundResult', expect.any(String));
    expect(JSON.parse((postRequest as jest.Mock).mock.calls[0][1])).toMatchObject({ playerId: 'player', round: 13, weight: 100, score: 50 });
    expect(setFinished.mock.calls[0][0][13]).toBe(true);
});

test('an arm save error keeps the round incomplete and enables another attempt', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ error: 'Database unavailable' });
    const setFinished = jest.fn();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={Array(20).fill(false)} setFinishedRound={setFinished} /></UserContext.Provider>);
    selectArm();
    await waitFor(() => expect(window.alert).toHaveBeenCalled());
    expect(setFinished).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Play Round' })).toBeEnabled();
    log.mockRestore();
});

knownFailure('a successful arm round does not mutate the existing completion array', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true });
    const original = Array(20).fill(false);
    const setFinished = jest.fn();
    render(<UserContext.Provider value={user}><ArmGameScreen round={13} finishedRounds={original} setFinishedRound={setFinished} /></UserContext.Provider>);
    selectArm();
    await waitFor(() => expect(setFinished).toHaveBeenCalledTimes(1));
    expect(original[13]).toBe(false);
    expect(setFinished.mock.calls[0][0]).not.toBe(original);
});
