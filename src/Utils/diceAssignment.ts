export function shouldPlayDiceGame(playerId: string): boolean {
    const characterSum = playerId.split('').reduce((sum, character) => sum + character.charCodeAt(0), 0);
    return characterSum % 2 === 0;
}
