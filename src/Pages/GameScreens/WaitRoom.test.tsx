import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserContext } from '../../App';
import WaitRoom from './WaitRoom';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../Utils/Polling', () => ({ startPolling: () => () => {} }));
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
    Table: () => null,
    Tooltip: ({ children }: any) => <>{children}</>,
    message: { useMessage: () => [{ open: jest.fn() }, null] },
}));

describe.each([true, false])('lobby invitation with isHost=%s', isHost => {
    test('displays and copies the current frontend origin and session code', async () => {
        const writeText = jest.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        const user = {
            isHost, sessionId: 123456, playerId: 'player', playerColor: 'blue',
            setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn(),
        };
        render(<UserContext.Provider value={user}><WaitRoom onboardingCompleted={jest.fn()} /></UserContext.Provider>);
        const link = `${window.location.origin}/register/join/123456`;
        expect(await screen.findByText(link)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Copy Join Link' }));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(link));
    });
});
