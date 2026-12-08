import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import ArmFinalResults from './ArmFinalResults';
import { finishOffboarding, offboardingKey } from '../DiceSelectGame/offboardingStorage';

jest.mock('../../App', () => ({ UserContext: require('react').createContext({}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('react-to-print', () => ({ useReactToPrint: () => jest.fn() }));
jest.mock('react-chartjs-2', () => ({ Scatter: () => null }));
jest.mock('../../ReusableComponents/Confetti', () => ({ FullScreenConfetti: () => null }));
jest.mock('../../ReusableComponents/VerificationModal', () => () => null);
jest.mock('../DiceSelectGame/DiceSelectGame', () => ({ stage }: { stage: string }) => <div>Offboarding: {stage}</div>);
jest.mock('antd', () => ({ Button: ({ children, ...props }: any) => <button {...props}>{children}</button>, Table: () => null }));

const user = {
    isHost: false, sessionId: 123456, playerId: 'player', playerColor: 'blue',
    setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn(),
};
beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

test('a participant fetches arm final results without ending the session', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true, results: [] });
    render(<UserContext.Provider value={user}><ArmFinalResults /></UserContext.Provider>);
    await waitFor(() => expect(postRequest).toHaveBeenCalledTimes(1));
    expect(postRequest).toHaveBeenCalledWith('/session/armfinalresults', JSON.stringify({ sessionId: 123456 }), expect.any(AbortSignal));
});

test('golf completion does not skip arm offboarding, and arm completion survives a remount', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true, results: [] });
    finishOffboarding(offboardingKey('golf', user.sessionId, user.playerId));
    const view = render(<UserContext.Provider value={user}><ArmFinalResults /></UserContext.Provider>);
    expect(screen.getByText('Offboarding: arm')).toBeInTheDocument();
    view.unmount();

    finishOffboarding(offboardingKey('arm', user.sessionId, user.playerId));
    render(<UserContext.Provider value={user}><ArmFinalResults /></UserContext.Provider>);
    expect(await screen.findByText('Final Results of the Mechanical Arm Mission:')).toBeInTheDocument();
    expect(screen.queryByText('Offboarding: arm')).not.toBeInTheDocument();
});

test('the host requests session end after fetching arm final results', async () => {
    (postRequest as jest.Mock).mockResolvedValue({ success: true, results: [] });
    render(<UserContext.Provider value={{ ...user, isHost: true }}><ArmFinalResults /></UserContext.Provider>);
    await waitFor(() => expect(postRequest).toHaveBeenCalledTimes(2));
    expect((postRequest as jest.Mock).mock.calls[1]).toEqual(['session/end', JSON.stringify({ sessionId: 123456 })]);
});

test('a results error is visible and retry can recover', async () => {
    (postRequest as jest.Mock).mockResolvedValueOnce({ error: 'Results unavailable' }).mockResolvedValueOnce({ success: true, results: [] });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<UserContext.Provider value={user}><ArmFinalResults /></UserContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: /retry/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(postRequest).toHaveBeenCalledTimes(2);
    log.mockRestore();
});

test('a stalled results request times out and offers retry', async () => {
    jest.useFakeTimers();
    try {
        (postRequest as jest.Mock).mockImplementation(() => new Promise(() => {}));
        render(<UserContext.Provider value={user}><ArmFinalResults /></UserContext.Provider>);
        await act(async () => { jest.advanceTimersByTime(15000); await Promise.resolve(); });
        expect(screen.getByRole('button', { name: /retry/i })).toBeEnabled();
    } finally {
        jest.useRealTimers();
    }
});
