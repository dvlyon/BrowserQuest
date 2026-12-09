
import type { MapWorkerRequest, MapWorkerResponse } from './map.ts';

/** What this worker uses of its global scope (the webworker lib is not available). */
interface MapWorkerScope {
    onmessage: ((event: MessageEvent<MapWorkerRequest>) => void) | null;
    postMessage(message: MapWorkerResponse): void;
}

const worker = self as unknown as MapWorkerScope;

let mapData: MapWorkerResponse;

worker.onmessage = function (event) {
    // event.data is the absolute URL of the client map JSON file
    fetch(event.data)
        .then(function(response) {
            if(!response.ok) {
                throw new Error("Could not load map: " + response.status);
            }
            return response.json();
        })
        .then(function(data: MapWorkerResponse) {
            // The grids are missing from the file: they are generated here.
            mapData = data;
            generateCollisionGrid();
            generatePlateauGrid();

            worker.postMessage(mapData);
        });
};

function generateCollisionGrid(): void {
    mapData.grid = [];
    for(let j, i = 0; i < mapData.height; i++) {
        mapData.grid[i] = [];
        for(j = 0; j < mapData.width; j++) {
            mapData.grid[i][j] = 0;
        }
    }

    mapData.collisions.forEach(function(tileIndex) {
        const pos = tileIndexToGridPosition(tileIndex+1);
        mapData.grid[pos.y][pos.x] = 1;
    });

    mapData.blocking?.forEach(function(tileIndex) {
        const pos = tileIndexToGridPosition(tileIndex+1);
        if(mapData.grid[pos.y] !== undefined) {
            mapData.grid[pos.y][pos.x] = 1;
        }
    });
}

function generatePlateauGrid(): void {
    let tileIndex = 0;

    mapData.plateauGrid = [];
    for(let j, i = 0; i < mapData.height; i++) {
        mapData.plateauGrid[i] = [];
        for(j = 0; j < mapData.width; j++) {
            if(mapData.plateau?.includes(tileIndex)) {
                mapData.plateauGrid[i][j] = 1;
            } else {
                mapData.plateauGrid[i][j] = 0;
            }
            tileIndex += 1;
        }
    }
}

function tileIndexToGridPosition(tileNum: number): { x: number; y: number } {
    let x = 0,
        y = 0;

    const getX = function(num: number, w: number): number {
        if(num == 0) {
            return 0;
        }
        return (num % w == 0) ? w - 1 : (num % w) - 1;
    }

    tileNum -= 1;
    x = getX(tileNum + 1, mapData.width);
    y = Math.floor(tileNum / mapData.width);

    return { x: x, y: y };
}
