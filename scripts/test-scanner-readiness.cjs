const net = require("node:net");
const assert = require("node:assert/strict");

const host = process.env.CLAMAV_HOST;
const port = Number(process.env.CLAMAV_PORT);

function request(payload) {
    return new Promise((resolve, reject) => {
        const socket = new net.Socket();
        let response = "";
        let settled = false;

        const timer = setTimeout(() => {
            finish(new Error("Scanner request timed out"));
        }, 10000);

        function finish(error, result) {
            if (settled) return;

            settled = true;
            clearTimeout(timer);
            socket.destroy();

            if (error) reject(error);
            else resolve(result);
        }

        socket.on("error", error => finish(error));

        socket.on("data", chunk => {
            response += chunk.toString("utf8");

            if (response.length > 4096) {
                finish(new Error("Invalid scanner response"));
                return;
            }

            if (response.includes("\0")) {
                finish(null, response.split("\0")[0].trim());
            }
        });

        socket.on("end", () => {
            finish(new Error("Incomplete scanner response"));
        });

        socket.on("close", () => {
            finish(new Error("Scanner connection closed"));
        });

        socket.connect(port, host, () => {
            socket.write(payload);
        });
    });
}

async function main() {
    for (let attempt = 0; attempt < 60; attempt++) {
        try {
            const ping = await request(Buffer.from("zPING\0"));
            assert.equal(ping, "PONG");

            const version = await request(
                Buffer.from("zVERSION\0")
            );

            const match = version.match(
                /^ClamAV\s+[^/]+\/(\d+)\/(.+)$/
            );

            assert.ok(match, "Invalid scanner version response");

            const databaseVersion = Number(match[1]);
            const databaseDate = Date.parse(match[2]);
            const age = Date.now() - databaseDate;

            assert.ok(Number.isFinite(databaseDate));
            assert.ok(age >= -3600000);
            assert.ok(age <= 7 * 86400000);
            assert.ok(databaseVersion >= 28209);

            const data = Buffer.from(
                "Direct Drop scanner readiness acceptance"
            );

            const length = Buffer.alloc(4);
            length.writeUInt32BE(data.length);

            const result = await request(Buffer.concat([
                Buffer.from("zINSTREAM\0"),
                length,
                data,
                Buffer.alloc(4)
            ]));

            assert.equal(result, "stream: OK");

            console.log("SCANNER PING: PASS");
            console.log("ACTIVE VERSION:", version);
            console.log("DATABASE FRESHNESS: PASS");
            console.log("RAW FILE SCANNING: PASS");
            console.log("SCANNER READINESS: PASS");

            return;

        } catch (error) {
            console.log(
                "Readiness attempt",
                attempt + 1,
                "-",
                error.message
            );

            await new Promise(resolve => setTimeout(resolve, 5000));
        }
    }

    throw new Error("Scanner readiness deadline exceeded");
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});