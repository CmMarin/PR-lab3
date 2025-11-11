/* Copyright (c) 2021-25 MIT 6.102/6.031 course staff, all rights reserved.
 * Redistribution of original or derived work requires permission of course staff.
 */

// @ts-nocheck

import assert from 'node:assert';
import { Board } from '../src/board.js';


/** Tests for the Board abstract data type. */
function logCase(details: string): void {
    console.log(`\n[BoardTest] ${details}`);
}

describe('Board', function() {

    this.timeout(5000);

    // Testing strategy
    //   parseFromFile: valid board, missing file
    //   look: initial board, after flips
    //   flip: first card, second card match, second card mismatch, waiting for control
    //   map: transform card strings
    //   watch: resolves when board changes

    it('parses board file and shows initial state', async function() {
    logCase('parseFromFile loads boards/ab.txt and reports all cards face-down');
    const board = await Board.parseFromFile('boards/ab.txt');
        const state = await board.look('Alice');
        const parsed = parseState(state);
        assert.strictEqual(parsed.rows, 5);
        assert.strictEqual(parsed.columns, 5);
        for (let row = 0; row < parsed.rows; row += 1) {
            for (let column = 0; column < parsed.columns; column += 1) {
                expectSpot(parsed, row, column, 'down');
            }
        }
    });

    it('throws when board file missing', async function() {
    logCase('parseFromFile rejects non-existent file');
    await expectReject(Board.parseFromFile('boards/does-not-exist.txt'));
    });

    it('flips first card face up for player', async function() {
    logCase('flip reveals first card and marks it as controlled by the player');
    const board = await Board.parseFromFile('boards/ab.txt');
        const state = await board.flip('Alice', 0, 0);
        const parsed = parseState(state);
        expectSpot(parsed, 0, 0, 'my A');
        expectSpot(parsed, 0, 1, 'down');
    });

    it('removes matched pair on next move', async function() {
    logCase('matching second flip removes both cards before next move');
    const board = await Board.parseFromFile('boards/ab.txt');
        await board.flip('Alice', 0, 0);
        await board.flip('Alice', 0, 2);
        const nextState = await board.flip('Alice', 1, 1);
        const parsed = parseState(nextState);
        expectSpot(parsed, 0, 0, 'none');
        expectSpot(parsed, 0, 2, 'none');
        expectSpot(parsed, 1, 1, 'my A');
    });

    it('turns mismatched cards face down before next move', async function() {
    logCase('mismatched pair turns face-down before subsequent move');
    const board = await Board.parseFromFile('boards/ab.txt');
        await board.flip('Alice', 0, 0);
        await board.flip('Alice', 0, 1);
        const nextState = await board.flip('Alice', 1, 0);
        const parsed = parseState(nextState);
        expectSpot(parsed, 0, 0, 'down');
        expectSpot(parsed, 0, 1, 'down');
        expectSpot(parsed, 1, 0, 'my B');
    });

    it('second player waits until card available', async function() {
    logCase('second player waits until card is released by controller');
    const board = await Board.parseFromFile('boards/ab.txt');
        await board.flip('Alice', 0, 0);

        let resolved = false;
        const bobPromise = board.flip('Bob', 0, 0).then((state) => {
            resolved = true;
            return state;
        });

        await tick();
        assert.strictEqual(resolved, false, 'Bob should be waiting for the card');

        await board.flip('Alice', 0, 1);
        await tick();
        const bobState = await bobPromise;
        const parsed = parseState(bobState);
        assert.strictEqual(resolved, true);
        expectSpot(parsed, 0, 0, 'my A');
    });

    it('watch resolves when board changes', async function() {
    logCase('watch resolves after a board mutation occurs');
    const board = await Board.parseFromFile('boards/ab.txt');
        const watchPromise = board.watch('Alice');
        await tick();
        await board.flip('Bob', 0, 0);
        const watched = await watchPromise;
        const parsed = parseState(watched);
        expectSpot(parsed, 0, 0, 'up A');
    });

    it('map replaces card strings consistently', async function() {
    logCase('map applies deterministic renaming across the board');
    const board = await Board.parseFromFile('boards/ab.txt');
        await board.map('Alice', async (card) => card === 'A' ? 'X' : 'Y');
        const state = await board.flip('Alice', 0, 0);
        const parsed = parseState(state);
        expectSpot(parsed, 0, 0, 'my X');
        expectSpot(parsed, 0, 1, 'down');
    });

    it('queues multiple waiting players in FIFO order', async function() {
    logCase('waiting players acquire control in FIFO order');
    const board = await Board.parseFromFile('boards/ab.txt');
        await board.flip('Alice', 0, 0);

        let bobResolved = false;
        let charlieResolved = false;

        const bobPromise = board.flip('Bob', 0, 0).then((state) => {
            bobResolved = true;
            return state;
        });
        await tick();
        assert.strictEqual(bobResolved, false, 'Bob should be waiting initially');

        const charliePromise = board.flip('Charlie', 0, 0).then((state) => {
            charlieResolved = true;
            return state;
        });

        await tick();
        assert.strictEqual(bobResolved, false, 'Bob should not resolve before Alice finishes');
        assert.strictEqual(charlieResolved, false, 'Charlie should not resolve before Bob');

        await board.flip('Alice', 0, 1);
        await tick();
        assert.strictEqual(bobResolved, true, 'Bob should be next after Alice releases the card');
        assert.strictEqual(charlieResolved, false, 'Charlie must remain queued until Bob finishes');

        await board.flip('Bob', 0, 1);
        await tick();
        const charlieState = await charliePromise;
        const charlieParsed = parseState(charlieState);
        assert.strictEqual(charlieResolved, true, 'Charlie should resolve after Bob mismatch resets the card');
        expectSpot(charlieParsed, 0, 0, 'my A');
    });

    it('rejects invalid flips and map replacements', async function() {
        logCase('input validation rejects illegal coordinates and card names');
        const board = await Board.parseFromFile('boards/ab.txt');
        await expectReject(board.flip('Alice', -1, 0));
        await expectReject(board.flip('Alice', 0, 99));

        await expectReject(board.map('Bob', async () => 'bad card value with spaces'));
    });
});


function parseState(state: string): { rows: number; columns: number; spots: string[][] } {
    const trimmed = state.trim();
    const lines = trimmed.split(/\n/);
    const header = lines[0];
    if (header === undefined) {
        throw new Error('missing header line in state');
    }
    const dims = header.split('x');
    const rows = Number(dims[0]);
    const columns = Number(dims[1]);
    const spots: string[][] = [];
    let index = 1;
    for (let row = 0; row < rows; row += 1) {
        const rowSpots: string[] = [];
        for (let column = 0; column < columns; column += 1) {
            const value = lines[index];
            if (value === undefined) {
                throw new Error('missing board cell');
            }
            rowSpots.push(value);
            index += 1;
        }
        spots.push(rowSpots);
    }
    return { rows, columns, spots };
}

async function tick(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

async function expectReject(promise: Promise<unknown>): Promise<void> {
    let rejected = false;
    try {
        await promise;
    } catch {
        rejected = true;
    }
    assert.strictEqual(rejected, true, 'expected promise to reject');
}

function expectSpot(parsed: { rows: number; columns: number; spots: string[][] }, row: number, column: number, expected: string): void {
    assert(row >= 0 && row < parsed.rows, 'row out of range');
    assert(column >= 0 && column < parsed.columns, 'column out of range');
    const rowValues = parsed.spots[row];
    if (rowValues === undefined) {
        throw new Error('missing row in parsed state');
    }
    const actual = rowValues[column];
    if (actual === undefined) {
        throw new Error('missing column in parsed state');
    }
    assert.strictEqual(actual, expected);
}
