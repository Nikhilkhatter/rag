
import pool from "./db.js";

const URL =
    "https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment";

const BLOCK_SIZE = 1000;
const SAMPLE_INTERVAL = 20;
const REQUEST_DELAY_MS = 300;

const TARGET_MUNICIPALITY = "MC Faridabad";

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function normalize(value) {
    return String(value ?? "").trim().toLowerCase();
}

async function fetchConsumer(consumerId) {
    const initialResponse = await fetch(URL, {
        signal: AbortSignal.timeout(30000)
    });

    if (!initialResponse.ok) {
        throw new Error(`Initial GET failed: ${initialResponse.status}`);
    }

    const cookies = initialResponse.headers.getSetCookie();

    const cookie = cookies
        .map(value => value.split(";")[0])
        .join("; ");

    if (!cookie) {
        throw new Error("No session cookie received");
    }

    const formData = new FormData();

    formData.append("PaymentType", "2");
    formData.append("TransID", String(consumerId));

    const response = await fetch(URL, {
        method: "POST",
        headers: {
            Cookie: cookie
        },
        body: formData,
        signal: AbortSignal.timeout(30000)
    });

    if (!response.ok) {
        throw new Error(`POST failed: ${response.status}`);
    }

    const html = await response.text();

    const index = html.indexOf(`<td>${consumerId}</td>`);

    if (index === -1) {
        return null;
    }

    const rowStart = html.lastIndexOf("<tr", index);
    const rowEnd = html.indexOf("</tr>", index);

    if (rowStart === -1 || rowEnd === -1) {
        return null;
    }

    const rowHtml = html.substring(rowStart, rowEnd + 5);

    const fields = [...rowHtml.matchAll(
        /<t[dh][^>]*>(.*?)<\/t[dh]>/gs
    )].map(match => match[1].trim());

    if (fields.length < 6) {
        return null;
    }

    return {
        consumerId: fields[1],
        name: fields[2],
        address: fields[3],
        locality: fields[4],
        municipality: fields[5]
    };
}

function isTargetConsumer(consumer) {
    return (
        consumer &&
        normalize(consumer.municipality) ===
        normalize(TARGET_MUNICIPALITY)
    );
}

async function discoverConsumers(startId, endId) {
    const stats = {
        checked: 0,
        found: 0,
        matched: 0,
        errors: 0,
        localityCounts: {}
    };

    console.log("\n========== FARIDABAD DISCOVERY ==========");
    console.log(`Range: ${startId} - ${endId}`);
    console.log(`Block size: ${BLOCK_SIZE}`);
    console.log(`Sample interval: ${SAMPLE_INTERVAL}`);
    console.log(`Target municipality: ${TARGET_MUNICIPALITY}`);

    for (
        let blockStart = startId;
        blockStart <= endId;
        blockStart += BLOCK_SIZE
    ) {
        const blockEnd = Math.min(
            blockStart + BLOCK_SIZE - 1,
            endId
        );

        const matchingSamples = [];

        console.log(
            `\nProcessing block: ${blockStart} - ${blockEnd}`
        );

        for (
            let consumerId = blockStart;
            consumerId <= blockEnd;
            consumerId += SAMPLE_INTERVAL
        ) {
            try {
                const consumer = await fetchConsumer(consumerId);

                stats.checked++;

                if (!consumer) {
                    continue;
                }

                stats.found++;

                if (isTargetConsumer(consumer)) {
                    stats.matched++;
                    matchingSamples.push(consumerId);

                    const locality =
                        consumer.locality.trim() || "Unknown";

                    stats.localityCounts[locality] =
                        (stats.localityCounts[locality] || 0) + 1;

                    console.log(
                        `MATCH: ${consumerId} | ${locality}`
                    );
                }

            } catch (error) {
                stats.errors++;

                console.error(`\nError for ${consumerId}:`);
                console.error("Message:", error.message);
                console.error("Cause:", error.cause);
                console.error("Code:", error.cause?.code);
                console.error("Stack:", error.stack);
            }

            await sleep(REQUEST_DELAY_MS);
        }

        // Group consecutive matching samples
        const ranges = [];

        for (const consumerId of matchingSamples) {
            const lastRange = ranges[ranges.length - 1];

            if (
                lastRange &&
                consumerId - lastRange.sampleEnd === SAMPLE_INTERVAL
            ) {
                lastRange.sampleEnd = consumerId;
            } else {
                ranges.push({
                    sampleStart: consumerId,
                    sampleEnd: consumerId
                });
            }
        }

        console.log(`\nBlock summary: ${blockStart} - ${blockEnd}`);
        console.log("Matching samples:", matchingSamples.length);

        if (ranges.length === 0) {
            console.log("No candidate ranges found.");
        } else {
            console.log("Candidate ranges:");

            for (const range of ranges) {
                const verifyStart = Math.max(
                    blockStart,
                    range.sampleStart - SAMPLE_INTERVAL
                );

                const verifyEnd = Math.min(
                    blockEnd,
                    range.sampleEnd + SAMPLE_INTERVAL
                );

                console.log(
                    `${verifyStart} - ${verifyEnd} ` +
                    `(sampled: ${range.sampleStart} - ${range.sampleEnd})`
                );
            }
        }
    }

    console.log("\n========== LOCALITY BREAKDOWN ==========");

    for (const [locality, count] of Object.entries(stats.localityCounts)
        .sort((a, b) => b[1] - a[1])) {
        console.log(`${locality}: ${count} samples`);
    }

    console.log("\n========== DISCOVERY SUMMARY ==========");
    console.log("IDs checked:", stats.checked);
    console.log("Consumers found:", stats.found);
    console.log("Faridabad matching samples:", stats.matched);
    console.log("Errors:", stats.errors);
    console.log("========================================");
}

const [startArg, endArg] = process.argv.slice(2);

const startId = Number(startArg);
const endId = Number(endArg);

try {
    if (
        !Number.isSafeInteger(startId) ||
        !Number.isSafeInteger(endId) ||
        startId <= 0 ||
        endId < startId
    ) {
        throw new Error(
            "Usage: node consumerDiscovery.js <startId> <endId>"
        );
    }

    await discoverConsumers(startId, endId);

} catch (error) {
    console.error("\nDiscovery failed:", error.message);
    process.exitCode = 1;

} finally {
    await pool.end();
}
