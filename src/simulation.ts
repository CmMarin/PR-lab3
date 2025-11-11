/* Copyright (c) 2021-25 MIT 6.102/6.031 course staff, all rights reserved.
 * Redistribution of original or derived work requires permission of course staff.
 */

import { Board } from './board.js';

interface Position {
    readonly row: number;
    readonly column: number;
}

const PLAYER_IDS = ['Player1', 'Player2', 'Player3', 'Player4'];
const MOVES_PER_PLAYER = 100;
const MIN_DELAY_MS = 0.1;
const MAX_DELAY_MS = 2;

interface PlayerStats {
    successes: number;
    failures: number;
}

async function simulationMain(): Promise<void> {
    const filename = process.env.SIM_BOARD ?? 'boards/ab.txt';
    const board = await Board.parseFromFile(filename);

    const dimensions = parseDimensions(await board.look('setup'));
    console.log(`Loaded ${filename} (${dimensions.rows}x${dimensions.columns}). Running ${PLAYER_IDS.length} players with ${MOVES_PER_PLAYER} random moves each.`);

    const scoreboard = new Map<string, PlayerStats>();
    PLAYER_IDS.forEach((playerId) => {
        scoreboard.set(playerId, { successes: 0, failures: 0 });
    });

    await Promise.all(
        PLAYER_IDS.map((playerId) => runPlayer(board, playerId, dimensions.rows, dimensions.columns, scoreboard.get(playerId)!)),
    );

    printSummary(scoreboard);
}

async function runPlayer(
    board: Board,
    playerId: string,
    rows: number,
    columns: number,
    stats: PlayerStats,
): Promise<void> {
    console.log(`[${playerId}] starting simulation`);

    for (let move = 0; move < MOVES_PER_PLAYER; move += 1) {
        await timeout(randomDelayMs());
        const target = randomPosition(rows, columns);
        try {
            await board.flip(playerId, target.row, target.column);
            stats.successes += 1;
            console.log(`[${playerId}] move ${move + 1} success at (${target.row}, ${target.column})`);
        } catch (err) {
            const message = formatError(err);
            stats.failures += 1;
            console.error(`[${playerId}] move ${move + 1} failed at (${target.row}, ${target.column}): ${message}`);
        }
    }

    console.log(`[${playerId}] finished ${MOVES_PER_PLAYER} moves`);
}

function printSummary(scoreboard: Map<string, PlayerStats>): void {
    let totalSuccess = 0;
    let totalFailure = 0;

    console.log('\nSimulation summary:');
    scoreboard.forEach((stats, playerId) => {
        totalSuccess += stats.successes;
        totalFailure += stats.failures;
        console.log(` - ${playerId}: ${stats.successes} successes, ${stats.failures} failures`);
    });

    const totalMoves = totalSuccess + totalFailure;
    console.log(`Overall: ${totalMoves} attempts (${totalSuccess} successes, ${totalFailure} failures)`);
    console.log('Simulation finished without crashes.');
}

function parseDimensions(state: string): { rows: number; columns: number } {
    const lines = state.trim().split(/\r?\n/);
    const header = lines[0];
    if (header === undefined || header.length === 0) {
        throw new Error('board state missing dimensions');
    }
    const match = /^(\d+)x(\d+)$/.exec(header.trim());
    if (match === null) {
        throw new Error('invalid board state header');
    }
    const rows = Number.parseInt(match[1]!, 10);
    const columns = Number.parseInt(match[2]!, 10);
    return { rows, columns };
}

function randomPosition(rows: number, columns: number): Position {
    return {
        row: Math.floor(Math.random() * rows),
        column: Math.floor(Math.random() * columns),
    };
}

function randomDelayMs(): number {
    return MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS);
}

function formatError(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error);
}

async function timeout(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, milliseconds);
    });
}

void simulationMain();
