
/**
 * A* (A-Star) algorithm for a path finder
 * @author  Andrea Giammarchi
 * @license Mit Style License
 */

/** Rows of cells: grid[y][x] is falsy when the cell can be walked on. */
export type Grid = number[][];
/** A grid position, as [x, y]. */
export type Point = [number, number];
export type Path = Point[];
/** Distance function and whether diagonal moves are allowed. Anything else means "Manhattan". */
export type Heuristic = "Diagonal" | "DiagonalFree" | "Euclidean" | "EuclideanFree" | "Manhattan";

interface Position {
    x: number;
    y: number;
}

interface Node extends Position {
    /** Estimated cost of the whole path through this node. */
    f: number;
    /** Cost from the start to this node. */
    g: number;
    /** Index of the cell in the grid. */
    v: number;
    /** The node this one was reached from. */
    p?: Node;
}

type Abs = (x: number) => number;
type Combine = (...values: number[]) => number;
type Distance = (start: Position, end: Position, f1: Abs, f2: Combine) => number;
type DiagonalSuccessors = (
    $N: boolean, $S: boolean, $E: boolean, $W: boolean,
    N: number, S: number, E: number, W: number,
    grid: Grid, rows: number, cols: number, result: Position[], i: number
) => Position[];

function diagonalSuccessors($N: boolean, $S: boolean, $E: boolean, $W: boolean, N: number, S: number, E: number, W: number, grid: Grid, rows: number, cols: number, result: Position[], i: number): Position[] {
    if($N) {
        $E && !grid[N][E] && (result[i++] = {x:E, y:N});
        $W && !grid[N][W] && (result[i++] = {x:W, y:N});
    }
    if($S){
        $E && !grid[S][E] && (result[i++] = {x:E, y:S});
        $W && !grid[S][W] && (result[i++] = {x:W, y:S});
    }
    return result;
}

function diagonalSuccessorsFree($N: boolean, $S: boolean, $E: boolean, $W: boolean, N: number, S: number, E: number, W: number, grid: Grid, rows: number, cols: number, result: Position[], i: number): Position[] {
    $N = N > -1;
    $S = S < rows;
    $E = E < cols;
    $W = W > -1;
    if($E) {
        $N && !grid[N][E] && (result[i++] = {x:E, y:N});
        $S && !grid[S][E] && (result[i++] = {x:E, y:S});
    }
    if($W) {
        $N && !grid[N][W] && (result[i++] = {x:W, y:N});
        $S && !grid[S][W] && (result[i++] = {x:W, y:S});
    }
    return result;
}

function nothingToDo($N: boolean, $S: boolean, $E: boolean, $W: boolean, N: number, S: number, E: number, W: number, grid: Grid, rows: number, cols: number, result: Position[], i: number): Position[] {
    return result;
}

function successors(find: DiagonalSuccessors, x: number, y: number, grid: Grid, rows: number, cols: number): Position[] {
    const
        N = y - 1,
        S = y + 1,
        E = x + 1,
        W = x - 1,
        $N = N > -1 && !grid[N][x],
        $S = S < rows && !grid[S][x],
        $E = E < cols && !grid[y][E],
        $W = W > -1 && !grid[y][W],
        result: Position[] = []
    ;
    let i = 0;
    $N && (result[i++] = {x:x, y:N});
    $E && (result[i++] = {x:E, y:y});
    $S && (result[i++] = {x:x, y:S});
    $W && (result[i++] = {x:W, y:y});
    return find($N, $S, $E, $W, N, S, E, W, grid, rows, cols, result, i);
}

function diagonal(start: Position, end: Position, f1: Abs, f2: Combine): number {
    return f2(f1(start.x - end.x), f1(start.y - end.y));
}

function euclidean(start: Position, end: Position, f1: Abs, f2: Combine): number {
    const
        x = start.x - end.x,
        y = start.y - end.y
    ;
    return f2(x * x + y * y);
}

function manhattan(start: Position, end: Position, f1: Abs, f2: Combine): number {
    return f1(start.x - end.x) + f1(start.y - end.y);
}

/**
 * Returns the path from start to end, both included, or an empty path when
 * there is none.
 */
function AStar(grid: Grid, start: Point, end: Point, f?: Heuristic): Path {
    const
        cols = grid[0].length,
        rows = grid.length,
        limit = cols * rows,
        f1: Abs = Math.abs,
        list: Record<number, 1> = {},
        result: Path = [],
        open: Node[] = [{x:start[0], y:start[1], f:0, g:0, v:start[0]+start[1]*cols}],
        target = {x:end[0], y:end[1], v:end[0]+end[1]*cols}
    ;
    let
        f2: Combine = Math.max,
        length = 1,
        adj: Node, distance: Distance, find: DiagonalSuccessors | undefined,
        i: number, j: number, max: number, min: number, cost: number,
        current: Node, next: Position[]
    ;
    switch (f) {
        case "Diagonal":
            find = diagonalSuccessors;
            distance = diagonal;
            break;
        case "DiagonalFree":
            distance = diagonal;
            break;
        case "Euclidean":
            find = diagonalSuccessors;
            f2 = Math.sqrt;
            distance = euclidean;
            break;
        case "EuclideanFree":
            f2 = Math.sqrt;
            distance = euclidean;
            break;
        default:
            distance = manhattan;
            find = nothingToDo;
            break;
    }
    find || (find = diagonalSuccessorsFree);
    do {
        max = limit;
        min = 0;
        for(i = 0; i < length; ++i) {
            if((cost = open[i].f) < max) {
                max = cost;
                min = i;
            }
        };
        current = open.splice(min, 1)[0];
        if (current.v != target.v) {
            --length;
            next = successors(find, current.x, current.y, grid, rows, cols);
            for(i = 0, j = next.length; i < j; ++i){
                (adj = next[i] as Node).p = current;
                adj.f = adj.g = 0;
                adj.v = adj.x + adj.y * cols;
                if(!(adj.v in list)){
                    adj.f = (adj.g = current.g + distance(adj, current, f1, f2)) + distance(adj, target, f1, f2);
                    open[length++] = adj;
                    list[adj.v] = 1;
                }
            }
        } else {
            i = length = 0;
            let node: Node | undefined = current;
            do {
                result[i++] = [node.x, node.y];
            } while (node = node.p);
            result.reverse();
        }
    } while (length);
    return result;
}

export default AStar;
