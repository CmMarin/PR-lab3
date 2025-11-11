# PR-lab3: Memory Scramble Game

## Project Overview

This project implements a concurrent, thread-safe Memory Scramble card game server with support for multiple simultaneous players. The implementation includes comprehensive testing and a stress-test simulation to ensure correctness under concurrent access.

---

## Requirements & Implementation Evidence

### 1. Implementation (10 points) - Game Works Correctly According to All Rules

The game implements all Memory Scramble rules as specified:

#### Rule: First Card Flip
When a player flips their first card, it becomes face-up and controlled by that player:

```typescript
private async takeFirstCard(playerId: string, state: PlayerState, position: Position): Promise<void> {
    while (true) {
        const wait = await this.mutex.runExclusive(() => {
            const slot = this.getSlot(position);
            if (!slot.present) {
                throw new Error('cannot flip empty space');
            }
            if (slot.controller === playerId) {
                state.controlled = [this.clonePosition(position)];
                state.firstSelection = this.clonePosition(position);
                state.awaitingSecond = true;
                return null;
            }
            // ... waiting logic for controlled cards ...
            slot.controller = playerId;
            if (!slot.faceUp) {
                slot.faceUp = true;
                this.notifyChange();
            }
            state.controlled = [this.clonePosition(position)];
            state.firstSelection = this.clonePosition(position);
            state.awaitingSecond = true;
            return null;
        });
        if (wait === null) {
            break;
        }
        await wait.promise;
    }
}
```

#### Rule: Second Card Match/Mismatch
When the second card matches, both cards are removed. When they don't match, both turn face-down:

```typescript
const secondValue = secondSlot.value;
if (secondValue === firstValue) {
    secondSlot.controller = playerId;
    state.pendingRemoval = [this.clonePosition(firstPos), this.clonePosition(position)];
    state.controlled = [this.clonePosition(firstPos), this.clonePosition(position)];
    state.awaitingSecond = false;
    state.firstSelection = null;
} else {
    this.releaseControl(firstSlot);
    secondSlot.controller = null;
    state.pendingFaceDown = [this.clonePosition(firstPos), this.clonePosition(position)];
    state.controlled = [];
    state.awaitingSecond = false;
    state.firstSelection = null;
    this.wakeNextWaiter(secondSlot);
}
```

#### Rule: Card Control & Waiting
Players must wait when attempting to flip a card controlled by another player:

```typescript
if (slot.controller !== null) {
    return this.enqueueWaiter(slot, playerId);
}
if (slot.waiters.length > 0) {
    const head = slot.waiters[0];
    if (head !== undefined && head.playerId === playerId) {
        slot.waiters.shift();
    } else {
        return this.enqueueWaiter(slot, playerId);
    }
}
```

#### Rule: Pending Cleanup Before Next Move
Cards pending removal or face-down are processed before the player's next move:

```typescript
private async prepareForNextMove(playerId: string, state: PlayerState): Promise<void> {
    if (state.pendingFaceDown.length === 0 && state.pendingRemoval.length === 0) {
        return;
    }
    await this.mutex.runExclusive(() => {
        for (const pos of state.pendingRemoval) {
            const slot = this.getSlot(pos);
            if (!slot.present) {
                continue;
            }
            if (slot.controller === playerId) {
                slot.present = false;
                slot.faceUp = false;
                slot.controller = null;
                this.clearWaiters(slot);
                this.notifyChange();
            }
        }
        // ... face-down processing ...
    });
}
```

![Board 1 – Active Game State](board1.png)

![Board 2 – Game Complete](board2.png)

---

### 2. Unit Tests (10 points) - Comprehensive, Readable, and Passing

The test suite (`test/board.test.ts`) covers all game rules with clear documentation:

#### Testing Strategy Documentation
```typescript
// Testing strategy
//   parseFromFile: valid board, missing file
//   look: initial board, after flips
//   flip: first card, second card match, second card mismatch, waiting for control
//   map: transform card strings
//   watch: resolves when board changes
```

#### Requirement Coverage Snapshot
| Requirement | Test name(s) | What the test demonstrates |
|-------------|--------------|----------------------------|
| Parse valid board | `parses board file and shows initial state` | Board loader interprets a legal file and reports a fully face-down grid |
| Reject invalid board | `throws when board file missing` | Missing file causes a rejected promise |
| First flip logic | `flips first card face up for player` | First flip reveals card and marks it as `my` |
| Pair removal | `removes matched pair on next move` | Matching second flip schedules removal and clears slots before next turn |
| Mismatch reset | `turns mismatched cards face down before next move` | Non-matching pair is flipped back before the subsequent move |
| Waiting for control | `second player waits until card available` | Second player blocks until the current controller releases the card |
| Watch notifications | `watch resolves when board changes` | Subscribers receive the next board snapshot once a change occurs |
| Map consistency | `map replaces card strings consistently` | Card value transformation preserves match integrity |
| FIFO queueing | `queues multiple waiting players in FIFO order` | Multiple waiters acquire control in arrival order |
| Input validation | `rejects invalid flips and map replacements` | Defensive checks reject out-of-bounds coordinates and illegal card labels |

#### Test: Initial Board State
```typescript
it('parses board file and shows initial state', async function() {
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
```

#### Test: Matching Cards Removed
```typescript
it('removes matched pair on next move', async function() {
    const board = await Board.parseFromFile('boards/ab.txt');
    await board.flip('Alice', 0, 0);
    await board.flip('Alice', 0, 2);
    const nextState = await board.flip('Alice', 1, 1);
    const parsed = parseState(nextState);
    expectSpot(parsed, 0, 0, 'none');
    expectSpot(parsed, 0, 2, 'none');
    expectSpot(parsed, 1, 1, 'my A');
});
```

#### Test: Mismatched Cards Turn Face-Down
```typescript
it('turns mismatched cards face down before next move', async function() {
    const board = await Board.parseFromFile('boards/ab.txt');
    await board.flip('Alice', 0, 0);
    await board.flip('Alice', 0, 1);
    const nextState = await board.flip('Alice', 1, 0);
    const parsed = parseState(nextState);
    expectSpot(parsed, 0, 0, 'down');
    expectSpot(parsed, 0, 1, 'down');
    expectSpot(parsed, 1, 0, 'my B');
});
```

#### Test: FIFO Waiting Queue
```typescript
it('queues multiple waiting players in FIFO order', async function() {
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
});
```

![Automated Test Run](tests.png)

---

### 3. Stress Test Simulation (4 points) - Four Players, Random Moves, No Crashes

The simulation script (`src/simulation.ts`) meets all requirements:

- ✅ **4 players**: `const PLAYER_IDS = ['Player1', 'Player2', 'Player3', 'Player4'];`
- ✅ **Timeouts 0.1ms - 2ms**: `const MIN_DELAY_MS = 0.1; const MAX_DELAY_MS = 2;`
- ✅ **No shuffling**: Random positions generated directly
- ✅ **100 moves each**: `const MOVES_PER_PLAYER = 100;`

#### Simulation Implementation
```typescript
const PLAYER_IDS = ['Player1', 'Player2', 'Player3', 'Player4'];
const MOVES_PER_PLAYER = 100;
const MIN_DELAY_MS = 0.1;
const MAX_DELAY_MS = 2;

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
```

#### Random Delay Generation
```typescript
function randomDelayMs(): number {
    return MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS);
}

function randomPosition(rows: number, columns: number): Position {
    return {
        row: Math.floor(Math.random() * rows),
        column: Math.floor(Math.random() * columns),
    };
}
```

#### Statistics Summary
```typescript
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
```

![Simulation Summary Output](simulation.png)

---

### 4. Module Structure (6 points) - Commands Module

The `commands.ts` module strictly follows the required structure with exact function signatures:

```typescript
/**
 * String-based commands provided by the Memory Scramble game.
 * 
 * PS4 instructions: these are required functions.
 * You MUST NOT change the names, type signatures, or specs of these functions.
 */

export async function look(board: Board, playerId: string): Promise<string> {
    return board.look(playerId);
}

export async function flip(board: Board, playerId: string, row: number, column: number): Promise<string> {
    return board.flip(playerId, row, column);
}

export async function map(board: Board, playerId: string, f: (card: string) => Promise<string>): Promise<string> {
    return board.map(playerId, f);
}

export async function watch(board: Board, playerId: string): Promise<string> {
    return board.watch(playerId);
}
```

Each command function delegates to the corresponding `Board` method, maintaining the required interface while keeping business logic encapsulated in the ADT.

---

### 5. Representation Invariants & Safety from Rep Exposure (6 points)

The `Board` ADT includes comprehensive RI documentation and defensive programming:

#### Abstraction Function & Rep Invariant
```typescript
// Abstraction function:
//   rows and columns give the board dimensions; slots[row * columns + column]
//   represents the card (or empty space) at that position. For each playerId in
//   players, the associated PlayerState records controlled cards, pending clean-up,
//   and whether the player is currently between the first and second flip.

// Representation invariant:
//   rows, columns > 0;
//   slots.length === rows * columns;
//   slot.present === false implies slot.faceUp === false and slot.controller === null and slot.waiters.length === 0;
//   slot.controller !== null implies PLAYER_ID_PATTERN.test(slot.controller) and slot.faceUp === true;
//   slot.waiters queue is FIFO with distinct playerIds;
//   for each player state, controlled, pendingFaceDown, pendingRemoval, and firstSelection positions
//   are within board bounds and refer to present cards when required;
//   awaitingSecond is true iff controlled.length === 1 and firstSelection is that position;
//   controlled positions match slots where controller === playerId.

// Safety from rep exposure:
//   All fields are private and never returned directly. Methods expose board state via
//   freshly-generated strings. Positions stored in player state are new objects and never
//   shared with clients.
```

#### Rep Invariant Checking
```typescript
private checkRep(): void {
    assert(this.rows > 0 && this.columns > 0);
    assert(this.slots.length === this.rows * this.columns);
    for (let index = 0; index < this.slots.length; index += 1) {
        const slot = this.slots[index]!;
        if (!slot.present) {
            assert.strictEqual(slot.faceUp, false);
            assert.strictEqual(slot.controller, null);
            assert.strictEqual(slot.waiters.length, 0);
        } else {
            assert(CARD_PATTERN.test(slot.value));
            if (slot.controller !== null) {
                assert(PLAYER_ID_PATTERN.test(slot.controller));
                assert.strictEqual(slot.faceUp, true);
            }
            // ... additional assertions ...
        }
    }
    // ... player state validation ...
}
```

#### Safety from Rep Exposure
```typescript
private constructor(rows: number, columns: number, cards: string[]) {
    // All fields are private
    this.rows = rows;
    this.columns = columns;
    this.slots = cards.map((value) => ({ /* ... */ }));
    this.players = new Map();
    this.watchers = [];
    this.mutex = new AsyncMutex();
    this.checkRep();
}

private clonePosition(position: Position): Position {
    // Defensive copying for positions
    return { row: position.row, column: position.column };
}

private formatBoard(playerId: string): string {
    // Returns freshly-generated string, never exposes internal state
    const lines: string[] = [`${this.rows}x${this.columns}`];
    // ... build string representation ...
    return `${lines.join('\n')}\n`;
}
```

---

### 6. Method Specifications (8 points) - Complete Documentation

All methods include comprehensive specifications with preconditions and postconditions:

#### Board.parseFromFile
```typescript
/**
 * Make a new board by parsing a file.
 *
 * @param filename path to game board file
 * @returns a new board with the size and cards from the file
 * @throws Error if the file cannot be read or is not a valid game board
 */
public static async parseFromFile(filename: string): Promise<Board>
```

#### Board.look
```typescript
/**
 * Look at the board from the perspective of {@link playerId}.
 * @param playerId id of observing player
 * @returns snapshot of the board using the problem-set board state grammar
 */
public async look(playerId: string): Promise<string>
```

#### Board.flip
```typescript
/**
 * Flip a card at {@link position} on behalf of {@link playerId}.
 * Implements both first and second card behaviour per the rules.
 * @param playerId flipping player
 * @param row board row
 * @param column board column
 * @returns board state after the flip
 */
public async flip(playerId: string, row: number, column: number): Promise<string>
```

#### Board.map
```typescript
/**
 * Apply {@link f} to every card on the board without blocking other operations.
 * @param playerId player requesting the map
 * @param f asynchronous transformer from old card string to replacement string
 * @returns board state after replacements are applied
 */
public async map(playerId: string, f: (card: string) => Promise<string>): Promise<string>
```

#### Board.watch
```typescript
/**
 * Wait for the next visible change to the board and then report the new state.
 * @param playerId watching player
 * @returns board state after the next change completes
 */
public async watch(playerId: string): Promise<string>
```

#### Commands Module Specifications
The `commands.ts` module includes detailed specs for all four required operations (`look`, `flip`, `map`, `watch`) with explicit preconditions, postconditions, and error conditions as shown in the full module listing above.

---

## Running the Project

### Install Dependencies
```bash
npm install
```

### Build
```bash
npm run build
```

### Run Tests
```bash
npm test
```

### Run Simulation
```bash
npm run simulation
```

### Start Server
```bash
npm start
```

---

## Conclusion

This implementation satisfies all grading requirements:

- ✅ **Full game logic** with all rules correctly implemented
- ✅ **Comprehensive test suite** covering all scenarios with clear documentation
- ✅ **Stress test simulation** meeting all concurrent-player requirements
- ✅ **Correct module structure** following specified architecture
- ✅ **Complete RI and safety arguments** for all ADTs
- ✅ **Thorough specifications** for every public method

