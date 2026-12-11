
import pool from "./db.js";
import { saveConsumer } from "./consumerRepository.js";
import {
    TARGET_MUNICIPALITY,
    sleep,
    fetchConsumer,
    isTargetConsumer,
    parseIdRange
} from "./consumerClient.js";

const BATCH_SIZE = 20;
const CONCURRENCY = 3;
const REQUEST_DELAY_MS = 500;
const BATCH_DELAY_MS = 1500;
const MAX_IDS_PER_RUN = 5000;

// Process items with limited concurrency
async function processWithConcurrency(items, worker) {
    let nextIndex = 0;

    const workerCount = Math.min(CONCURRENCY, items.length);

    const workers = Array.from(
        { length: workerCount },
        async () => {
            while (true) {
                const index = nextIndex++;

                if (index >= items.length) break;

                await worker(items[index]);

                await sleep(REQUEST_DELAY_MS);
            }
        }
    );

    await Promise.all(workers);
}

async function importConsumers(startId, endId) {
    const stats = {
        checked: 0,
        found: 0,
        matched: 0,
        saved: 0,
        notFound: 0,
        skippedMunicipality: 0,
        errors: 0,
        localityCounts: {}
    };

    console.log("\nStarting Faridabad consumer import...");
    console.log(`Consumer ID range: ${startId} - ${endId}`);
    console.log(`Target municipality: ${TARGET_MUNICIPALITY}`);

    for (
        let batchStart = startId;
        batchStart <= endId;
        batchStart += BATCH_SIZE
    ) {
        const batchEnd = Math.min(
            batchStart + BATCH_SIZE - 1,
            endId
        );

        const consumerIds = Array.from(
            { length: batchEnd - batchStart + 1 },
            (_, index) => batchStart + index
        );

        console.log(`\nProcessing batch: ${batchStart} - ${batchEnd}`);

        await processWithConcurrency(consumerIds, async consumerId => {
            stats.checked++;

            try {
                const consumer = await fetchConsumer(consumerId);

                if (!consumer) {
                    stats.notFound++;
                    return;
                }

                stats.found++;

                if (!isTargetConsumer(consumer)) {
                    stats.skippedMunicipality++;
                    return;
                }

                stats.matched++;

                const locality =
                    consumer.locality.trim() || "Unknown";

                stats.localityCounts[locality] =
                    (stats.localityCounts[locality] || 0) + 1;

                const saved = await saveConsumer(consumer);

                stats.saved++;

                console.log(
                    `Saved: ${saved.consumer_id} | ${locality}`
                );

            } catch (error) {
                stats.errors++;

                console.error(
                    `Error for Consumer ID ${consumerId}:`,
                    error.message
                );
            }
        });

        console.log(
            `Batch completed. Checked: ${stats.checked}, ` +
            `Faridabad matches: ${stats.matched}, ` +
            `Saved: ${stats.saved}`
        );

        if (batchEnd < endId) {
            await sleep(BATCH_DELAY_MS);
        }
    }

    console.log("\n========== IMPORT SUMMARY ==========");
    console.log("IDs checked:", stats.checked);
    console.log("Consumers found:", stats.found);
    console.log("Faridabad matches:", stats.matched);
    console.log("Consumers saved:", stats.saved);
    console.log("Other municipalities skipped:", stats.skippedMunicipality);
    console.log("IDs not found:", stats.notFound);
    console.log("Errors:", stats.errors);

    console.log("\n========== LOCALITY BREAKDOWN ==========");

    for (const [locality, count] of Object.entries(stats.localityCounts)
        .sort((a, b) => b[1] - a[1])) {
        console.log(`${locality}: ${count}`);
    }

    console.log("========================================");
}

// Read range from command-line arguments
try {
    const { startId, endId } = parseIdRange(
        process.argv,
        "consumerImporter.js"
    );

    if (endId - startId + 1 > MAX_IDS_PER_RUN) {
        throw new Error(
            `Maximum ${MAX_IDS_PER_RUN} IDs per run. ` +
            "Split the range into smaller runs."
        );
    }

    await importConsumers(startId, endId);

} catch (error) {
    console.error("\nImport failed:", error.message);
    process.exitCode = 1;

} finally {
    await pool.end();
}
