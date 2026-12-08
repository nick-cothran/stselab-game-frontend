import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import { startPolling } from '../../Utils/Polling';
import { PlayerBrief } from '../../Utils/Types';
import WaitRoom from './WaitRoom';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../Utils/Polling', () => ({ startPolling: jest.fn(() => () => {}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn() }));
jest.mock('../../Utils/Utils', () => ({
    getObjectFromStorage: () => null,
    saveObjectToStorage: jest.fn(),
    clearObjectFromStorage: jest.fn(),
}));
jest.mock('../DiceSelectGame/DiceSelectGame', () => () => null);
jest.mock('../../ReusableComponents/GolfBall', () => () => null);
jest.mock('../../ReusableComponents/VerificationModal', () => () => null);
jest.mock('antd', () => ({
    Button: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
    FloatButton: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
    Table: ({ columns, dataSource }: any) => <table>
        <thead><tr>{columns.map((column: any) => <th key={column.key}>{column.title}</th>)}</tr></thead>
        <tbody>{dataSource.map((row: any) => <tr key={row.key}>
            {columns.map((column: any) => <td key={column.key}>
                {column.render ? column.render(row[column.dataIndex]) : row[column.dataIndex]}
            </td>)}
        </tr>)}</tbody>
    </table>,
    Tooltip: ({ children }: any) => <>{children}</>,
    message: { useMessage: () => [{ open: jest.fn() }, null] },
}));

const player = {
    sessionId: 123456, playerId: 'player', playerColor: 'blue',
    setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn(),
};

function renderLobby(isHost: boolean) {
    render(<UserContext.Provider value={{ ...player, isHost }}><WaitRoom onboardingCompleted={jest.fn()} /></UserContext.Provider>);
}

async function receiveRoster(players: PlayerBrief[]) {
    (postRequest as jest.Mock).mockResolvedValueOnce({ success: true, players });
    const poll = (startPolling as jest.Mock).mock.calls[0][0];
    await act(async () => { await poll(new AbortController().signal); });
}

beforeEach(() => {
    jest.clearAllMocks();
    (postRequest as jest.Mock).mockReset();
});

describe.each([true, false])('lobby invitation with isHost=%s', isHost => {
    test('displays and copies the current frontend origin and session code', async () => {
        const writeText = jest.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        renderLobby(isHost);
        const link = `${window.location.origin}/register/join/123456`;
        expect(await screen.findByText(link)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Copy Join Link' }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(link));
    });
});

test.each([true, false])('shows progress only for assigned players (isHost=%s)', async isHost => {
    renderLobby(isHost);
    expect(screen.getByRole('heading', { name: 'Loading onboarding status…' })).toBeInTheDocument();
    const roster = [
        { id: 'finished', name: 'Ada', color: 'blue', requiresOnboarding: true, completedOnboarding: true },
        { id: 'pending', name: 'Rae', color: 'blue', requiresOnboarding: true, completedOnboarding: false },
        { id: 'exempt', name: 'Lee', color: 'blue', requiresOnboarding: false, completedOnboarding: true },
    ];
    await receiveRoster(roster);
    expect(screen.getByRole('heading', { name: '1 of 2 required players finished onboarding; 1 player is still pending' })).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Ada/ })).getByText('Finished')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Rae/ })).getByText('Pending')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Lee/ })).getByText('Not assigned')).toBeInTheDocument();

    await receiveRoster(roster.map(row => ({ ...row, completedOnboarding: true })));
    expect(screen.getByRole('heading', { name: '2 of 2 required players finished onboarding; 0 players are still pending' })).toBeInTheDocument();
});

test('shows when the roster has no assigned players', async () => {
    renderLobby(true);
    await receiveRoster([{ id: 'exempt', name: 'Lee', color: 'blue', requiresOnboarding: false, completedOnboarding: false }]);
    expect(screen.getByRole('heading', { name: 'No players assigned to onboarding' })).toBeInTheDocument();
});

test('an older roster without assignment data reports that onboarding status is unavailable', async () => {
    renderLobby(true);
    await receiveRoster([{ id: 'legacy', name: 'Lee', color: 'blue', completedOnboarding: true }]);
    expect(screen.getByRole('heading', { name: 'Onboarding status unavailable' })).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Lee/ })).getByText('Unknown')).toBeInTheDocument();
});
