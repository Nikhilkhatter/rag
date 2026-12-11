
import pool from "./db.js";
import { saveConsumer } from "./consumerRepository.js";

const URL =
    "https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment";

const BATCH_SIZE = 20;
const CONCURRENCY = 3;
const REQUEST_DELAY_MS = 500;
const BATCH_DELAY_MS = 1500;
const MAX_IDS_PER_RUN = 5000;

const TARGET_MUNICIPALITY = "MC Faridabad";

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function normalize(value) {
    return String(value ?? "").trim().toLowerCase();
}

// Fetch details for one Consumer ID
async function fetchConsumer(consumerId) {
    // Step 1: Start a session
    const initialResponse = await fetch(URL);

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

    // Step 2: Submit Consumer ID
    const formData = new FormData();

    formData.append("PaymentType", "2");
    formData.append("TransID", String(consumerId));

    const response = await fetch(URL, {
        method: "POST",
        headers: {
            Cookie: cookie
        },
        body: formData
    });

    if (!response.ok) {
        throw new Error(`POST failed: ${response.status}`);
    }

    const html = await response.text();

    // Step 3: Locate the consumer's table row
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

                const municipalityMatches =
                    normalize(consumer.municipality) ===
                    normalize(TARGET_MUNICIPALITY);

                if (!municipalityMatches) {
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
            "Usage: node consumerImporter.js <startId> <endId>"
        );
    }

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
