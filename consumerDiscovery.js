
import pool from "./db.js";

const URL =
    "https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment";

const BLOCK_SIZE = 1000;
const SAMPLE_INTERVAL = 20;
const REQUEST_DELAY_MS = 300;

const TARGET_LOCALITY = "Sector-3";
const TARGET_MUNICIPALITY = "MC Faridabad";

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchConsumer(consumerId) {
    // Step 1: Establish session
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

    // Step 2: Submit Consumer ID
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

    // Step 3: Extract consumer row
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
    if (!consumer) {
        return false;
    }

    return (
        consumer.locality.trim().toLowerCase() ===
        TARGET_LOCALITY.toLowerCase() &&
        consumer.municipality.trim().toLowerCase() ===
        TARGET_MUNICIPALITY.toLowerCase()
    );
}

async function discoverConsumers(startId, endId) {
    const stats = {
        checked: 0,
        matched: 0,
        errors: 0
    };

    console.log("\n========== CONSUMER DISCOVERY ==========");
    console.log(`Range: ${startId} - ${endId}`);
    console.log(`Block size: ${BLOCK_SIZE}`);
    console.log(`Sample interval: ${SAMPLE_INTERVAL}`);

    // Process one block of 1000 IDs at a time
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

        // Check every 20th ID
        for (
            let consumerId = blockStart;
            consumerId <= blockEnd;
            consumerId += SAMPLE_INTERVAL
        ) {
            try {
                const consumer = await fetchConsumer(consumerId);

                stats.checked++;

                if (isTargetConsumer(consumer)) {
                    stats.matched++;
                    matchingSamples.push(consumerId);

                    console.log(`MATCH: ${consumerId}`);
                }

            } catch (error) {
                stats.errors++;

                console.error(
                    `Error for ${consumerId}:`,
                    error.message
                );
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
                // Expand by 20 IDs on both sides for verification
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

    console.log("\n========== DISCOVERY SUMMARY ==========");
    console.log("IDs checked:", stats.checked);
    console.log("Matching samples:", stats.matched);
    console.log("Errors:", stats.errors);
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
            "Usage: node consumerDiscovery.js <startId> <endId>"
        );
    }

    await discoverConsumers(startId, endId);

} catch (error) {
    console.error("\nDiscovery failed:", error.message);

} finally {
    await pool.end();
}
