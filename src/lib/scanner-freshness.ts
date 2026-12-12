import net from "node:net";

export function isFreshScannerVersion(
    version: string,
    now = Date.now()
): boolean {
    const match = version.trim().match(
        /^ClamAV\s+[^/]+\/(\d+)\/(.+)$/
    );

    if (!match) return false;

    const databaseVersion = Number(match[1]);

    if (
        !Number.isSafeInteger(databaseVersion) ||
        databaseVersion < 1
    ) {
        return false;
    }

    const timestamp = Date.parse(match[2] + " UTC");

    if (!Number.isFinite(timestamp)) {
        return false;
    }

    const age = now - timestamp;

    return (
        age >= -3600000 &&
        age <= 7 * 86400000
    );
}

export async function scannerIsFresh(
    host: string,
    port: number,
    timeout: number
): Promise<boolean> {
    return new Promise(resolve => {
        const socket = new net.Socket();

        let response = "";
        let settled = false;

        const timer = setTimeout(
            () => finish(false),
            Math.min(timeout,10000)
        );

        function finish(result: boolean) {
            if (settled) return;

            settled = true;
            clearTimeout(timer);
            socket.destroy();

            resolve(result);
        }

        socket.on("error", () => finish(false));
        socket.on("end", () => finish(false));
        socket.on("close", () => finish(false));

        socket.on("data", chunk => {
            response += chunk.toString("utf8");

            if (response.length > 4096) {
                finish(false);
                return;
            }

            if (!response.includes("\0")) return;

            finish(
                isFreshScannerVersion(
                    response.split("\0")[0]
                )
            );
        });

        socket.connect(port,host,() => {
            socket.write("zVERSION\0");
        });
    });
}