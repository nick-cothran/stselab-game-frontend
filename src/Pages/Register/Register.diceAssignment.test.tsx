import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { UserContext } from '../../App';
import { postRequest } from '../../Utils/Api';
import { shouldPlayDiceGame } from '../../Utils/diceAssignment';
import { getObjectFromStorage, saveObjectToStorage } from '../../Utils/Utils';
import WaitRoom from '../GameScreens/WaitRoom';
import Register from './Register';

jest.mock('../../App', () => ({ UserContext: require('react').createContext({}) }));
jest.mock('../../Utils/Api', () => ({ postRequest: jest.fn(), advanceSession: jest.fn() }));
jest.mock('../../Utils/Polling', () => ({ startPolling: () => () => {} }));
jest.mock('../../ReusableComponents/VerificationModal', () => () => null);
jest.mock('../../ReusableComponents/GolfBall', () => () => null);
jest.mock('antd/es/input/TextArea', () => () => <textarea />);
jest.mock('antd', () => ({
    Button: ({ children, onClick, disabled }: any) => <button onClick={onClick} disabled={disabled}>{children}</button>,
    FloatButton: () => null, ColorPicker: () => null, Input: () => null, InputNumber: () => null,
    Select: () => null, Table: () => null, Tooltip: () => null,
    Radio: Object.assign(() => null, { Group: () => null }),
    message: { useMessage: () => [null, null] },
}));

const profile = {
    name: 'Test player', color: '#225588', participationReason: 'Class', gender: 'Prefer not to say',
    age: 25, residence: 'United States', ethnicity: 'Prefer not to say', isCollegeStudent: 0,
    riskAnalysisExperience: '3', supplierExperience: '3', proposalOrStatementOfWorkExperience: '3',
    bidsForRequestsExperience: '3', systemArchitectureExperience: '3', golfExperience: '3',
    systemsEngineeringExpertise: '3', statementOfWorkExpertise: '3',
};

function RegistrationFlow({ path }: { path: string }) {
    const [sessionId, setSessionId] = useState<number | null>(null);
    const [playerId, setPlayerId] = useState<string | null>(null);
    const [playerColor, setPlayerColor] = useState<string | null>(null);
    const [isHost, setIsHost] = useState(false);
    return <UserContext.Provider value={{ sessionId, setSessionId, playerId, setPlayerId, playerColor, setPlayerColor, isHost, setIsHost }}>
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path='/register/:playerType/:joinCodeUrl?' element={<Register />} />
                <Route path='/game' element={<WaitRoom onboardingCompleted={() => {}} />} />
            </Routes>
        </MemoryRouter>
    </UserContext.Provider>;
}

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.scrollTo = jest.fn();
    saveObjectToStorage('playerInformation', profile);
});

test.each([
    { role: 'host', selected: true, source: 'server' }, { role: 'host', selected: false, source: 'server' },
    { role: 'join', selected: true, source: 'server' }, { role: 'join', selected: false, source: 'server' },
    { role: 'host', selected: false, source: 'fallback' }, { role: 'join', selected: true, source: 'fallback' },
])('$role registration shows onboarding for $source assignment $selected', async ({ role, selected, source }) => {
    // Deliberately disagree with local parity to prove the server assignment wins.
    const evenId = source === 'server' ? !selected : selected;
    const playerId = `00000000-0000-4000-8000-00000000000${evenId ? '0' : '1'}`;
    const assignment = source === 'server' ? { requiresOnboarding: selected } : {};
    (postRequest as jest.Mock).mockResolvedValueOnce(role === 'host'
        ? { success: true, playerId, joinCode: 123456, ...assignment }
        : { success: true, playerId, ...assignment });
    render(<RegistrationFlow path={role === 'host' ? '/register/host' : '/register/join/123456'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    await waitFor(() => expect(Boolean(screen.queryByRole('heading', { name: 'Join Code: 123456' }))).toBe(!selected));
    await waitFor(() => expect(Boolean(screen.queryByText(/Play the Dice Game to join your session/))).toBe(selected));
    expect(postRequest).toHaveBeenCalledWith(`player/${role}`, expect.any(String));
    expect(getObjectFromStorage('essentialPlayerInformation')).toMatchObject({
        isHost: role === 'host', playerId, sessionId: 123456, shouldPlayDiceGame: selected,
    });
});

test.each(['00000000-0000-4000-8000-0000000000', '9e1b4976-6012-4820-b9ee-60b1234567'])('a uniformly random UUID byte produces a 50/50 split (%s)', prefix => {
    const ids = Array.from({ length: 256 }, (_, byte) => prefix + byte.toString(16).padStart(2, '0'));
    expect(ids.filter(shouldPlayDiceGame)).toHaveLength(128);
});

test.each([true, false])('restores missing assignment and ignores another session completion (selected: %s)', async selected => {
    const playerId = `00000000-0000-4000-8000-00000000000${selected ? '0' : '1'}`;
    saveObjectToStorage('essentialPlayerInformation', { playerId, sessionId: 123456 });
    saveObjectToStorage('diceGameFinished', { playerId: 'old-player', sessionId: 111111, onboarding: true });
    const completed = jest.fn();
    const user = { playerId, sessionId: 123456, isHost: false, playerColor: 'blue',
        setIsHost: jest.fn(), setSessionId: jest.fn(), setPlayerId: jest.fn(), setPlayerColor: jest.fn() };
    render(<UserContext.Provider value={user}><MemoryRouter><WaitRoom onboardingCompleted={completed} /></MemoryRouter></UserContext.Provider>);
    await waitFor(() => expect(Boolean(screen.queryByText(/Play the Dice Game to join your session/))).toBe(selected));
    expect(completed.mock.calls.length > 0).toBe(!selected);
});
