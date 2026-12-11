
import pool from "./db.js";
import {
    TARGET_MUNICIPALITY,
    sleep,
    fetchConsumer,
    isTargetConsumer,
    parseIdRange
} from "./consumerClient.js";

const BLOCK_SIZE = 1000;
const SAMPLE_INTERVAL = 20;
const REQUEST_DELAY_MS = 300;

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

try {
    const { startId, endId } = parseIdRange(
        process.argv,
        "consumerDiscovery.js"
    );

    await discoverConsumers(startId, endId);

} catch (error) {
    console.error("\nDiscovery failed:", error.message);
    process.exitCode = 1;

} finally {
    await pool.end();
}
