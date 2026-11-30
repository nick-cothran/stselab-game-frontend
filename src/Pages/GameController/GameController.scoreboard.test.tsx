import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import GameController from './GameController';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import { startPolling } from '../../Utils/Polling';

jest.mock('../../App', () => ({ UserContext: require('react').createContext({}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('../../Utils/Polling', () => ({ startPolling: jest.fn(() => () => {}) }));
jest.mock('react-router-dom', () => ({ Navigate: () => null }));
jest.mock('antd', () => ({ Spin: () => <span>Loading</span> }));
jest.mock('../GameScreens/WaitRoom', () => (props: any) => <button onClick={props.onboardingCompleted}>Onboard</button>);
jest.mock('../GameScreens/PlayScreen', () => (props: any) => <button onClick={() => { const next = [...props.finishedRounds]; next[props.round] = true; props.setFinishedRound(next); }}>Finish golf</button>);
jest.mock('../MechanicalArm/ArmGameScreen', () => (props: any) => <button onClick={() => { const next = [...props.finishedRounds]; next[props.round] = true; props.setFinishedRound(next); }}>Finish arm</button>);
jest.mock('../GameScreens/Results/RoundResults', () => (props: any) => <div>Golf scoreboard {props.round}: {props.players[0].name}</div>);
jest.mock('../MechanicalArm/ArmResults/ArmRoundResults', () => (props: any) => <div>Arm scoreboard {props.round}: {props.results[0].name}</div>);
jest.mock('../GameScreens/SessionResults', () => () => null);
jest.mock('../GameScreens/FreeRoam/FreeRoam', () => () => null);
jest.mock('../MechanicalArm/ArmExperiment/ArmExperiment', () => () => null);
jest.mock('../MechanicalArm/ArmFinalResults', () => () => null);

const user = {sessionId: 123456, playerId: 'player', isHost: true, playerColor: 'blue',
    setIsHost: jest.fn(), setPlayerColor: jest.fn(), setPlayerId: jest.fn(), setSessionId: jest.fn()};
let serverRound = 0;
let resultData: any = {success: true, results: []};
const cycle = async () => {
    const poll = (startPolling as jest.Mock).mock.calls.slice(-1)[0][0];
    await act(async () => { await poll(new AbortController().signal, jest.fn()); });
};

beforeEach(() => {
    jest.clearAllMocks();
    serverRound = 0;
    resultData = {success: true, results: []};
    (postRequest as jest.Mock).mockImplementation(async (endpoint: string) => endpoint === 'session/status'
        ? {success: true, session: {round: serverRound}} : resultData);
});

async function beginRound(round: number) {
    render(<UserContext.Provider value={user}><GameController /></UserContext.Provider>);
    fireEvent.click(screen.getByRole('button', {name: 'Onboard'}));
    serverRound = round;
    await cycle();
}

test('golf scoreboard remains unavailable until a current roster arrives', async () => {
    await beginRound(1);
    fireEvent.click(screen.getByRole('button', {name: 'Finish golf'}));
    expect(screen.getByText('Loading round results…')).toBeInTheDocument();
    await cycle(); // Empty result is not proof that everybody finished.
    expect(screen.queryByText(/Golf scoreboard/)).not.toBeInTheDocument();
    resultData = {success: true, results: [{name: 'Current player'}]};
    await cycle();
    expect(screen.getByText('Golf scoreboard 1: Current player')).toBeInTheDocument();
});

test('arm scoreboard never uses the previous round roster', async () => {
    await beginRound(12);
    fireEvent.click(screen.getByRole('button', {name: 'Finish arm'}));
    resultData = {success: true, results: [{name: 'Old player'}]};
    await cycle();
    expect(screen.getByText('Arm scoreboard 12: Old player')).toBeInTheDocument();
    serverRound = 13;
    await cycle();
    fireEvent.click(screen.getByRole('button', {name: 'Finish arm'}));
    expect(screen.getByText('Loading round results…')).toBeInTheDocument();
    expect(screen.queryByText(/Arm scoreboard 13/)).not.toBeInTheDocument();
    resultData = {error: 'Unavailable'};
    await cycle();
    expect(screen.getByText(/Retrying automatically/)).toBeInTheDocument();
    resultData = {success: true, results: [{name: 'New player'}]};
    await cycle();
    expect(screen.getByText('Arm scoreboard 13: New player')).toBeInTheDocument();
});

test('a late response from an old round cannot unlock the new scoreboard', async () => {
    await beginRound(12);
    fireEvent.click(screen.getByRole('button', {name: 'Finish arm'}));
    let finishOld!: (value: object) => void;
    (postRequest as jest.Mock).mockImplementation((endpoint: string) => endpoint === 'session/status'
        ? Promise.resolve({success: true, session: {round: serverRound}})
        : new Promise(resolve => { finishOld = resolve; }));
    const oldPoll = (startPolling as jest.Mock).mock.calls.slice(-1)[0][0];
    let oldRequest!: Promise<void>;
    await act(async () => { oldRequest = oldPoll(new AbortController().signal, jest.fn()); await Promise.resolve(); });
    serverRound = 13;
    await cycle();
    fireEvent.click(screen.getByRole('button', {name: 'Finish arm'}));
    await act(async () => { finishOld({success: true, results: [{name: 'Old player'}]}); await oldRequest; });
    expect(screen.getByText('Loading round results…')).toBeInTheDocument();
    expect(screen.queryByText(/Arm scoreboard 13/)).not.toBeInTheDocument();
});
