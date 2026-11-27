const URL =
    "https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment";

const BLOCK_SIZE = 1000;
const SAMPLE_INTERVAL = 50;
const REQUEST_DELAY_MS = 300;

const TARGET_LOCALITY = "Sector-3";
const TARGET_MUNICIPALITY = "MC Faridabad";

let idsChecked = 0;
let errors = 0;

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}


async function fetchConsumer(consumerId) {
    // Step 1: Establish session
    const initialResponse = await fetch(URL, {
        signal: AbortSignal.timeout(30000)
    });

    if (!initialResponse.ok) {
        throw new Error(
            `Initial GET failed: ${initialResponse.status}`
        );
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

    // Step 3: Extract consumer row (same as old working script)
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

async function isTargetConsumer(consumerId) {
    await delay(REQUEST_DELAY_MS);

    idsChecked++;

    const consumer = await fetchConsumer(consumerId);

    if (!consumer) {
        return false;
    }

    const locality =
        consumer.locality?.trim().toLowerCase();

    const municipality =
        consumer.municipality?.trim().toLowerCase();

    const matched =
        locality === TARGET_LOCALITY.toLowerCase() &&
        municipality === TARGET_MUNICIPALITY.toLowerCase();

    console.log(
        `TARGET CHECK: ${consumerId} => ${matched}`
    );

    return matched;
}

// Find first matching ID.
// low is known non-matching, high is known matching.
async function findFirstMatch(low, high) {
    while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);

        const matched = await isTargetConsumer(mid);

        if (matched) {
            high = mid;
        } else {
            low = mid;
        }
    }

    return high;
}

// Find last matching ID.
// low is known matching, high is known non-matching.
async function findLastMatch(low, high) {
    while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);

        const matched = await isTargetConsumer(mid);

        if (matched) {
            low = mid;
        } else {
            high = mid;
        }
    }

    return low;
}

async function discoverRange(startId, endId) {
    console.log("\nProcessing block:", startId, "-", endId);

    // Stage 1: Generate sample IDs
    const sampleIds = [];

    for (
        let id = startId;
        id <= endId;
        id += SAMPLE_INTERVAL
    ) {
        sampleIds.push(id);
    }

    // Always check the final ID too
    if (sampleIds[sampleIds.length - 1] !== endId) {
        sampleIds.push(endId);
    }

    console.log("Sampling IDs:", sampleIds.length);

    const samples = [];

    for (const id of sampleIds) {
        const matched = await isTargetConsumer(id);

        samples.push({
            id,
            matched
        });

        if (matched) {
            console.log("MATCH:", id);
        }
    }

    const matchingSamples = samples.filter(s => s.matched);

    console.log("\nMatching samples:", matchingSamples.length);

    if (matchingSamples.length === 0) {
        console.log("No candidate ranges found.");
        return;
    }

    // Stage 2: Group consecutive matching samples
    const runs = [];

    let currentRun = [];

    for (let i = 0; i < samples.length; i++) {
        if (samples[i].matched) {
            currentRun.push(samples[i]);
        } else if (currentRun.length > 0) {
            runs.push(currentRun);
            currentRun = [];
        }
    }

    if (currentRun.length > 0) {
        runs.push(currentRun);
    }

    console.log("\nRunning binary search...");

    // Stage 3: Find candidate boundaries
    for (const run of runs) {
        const firstSample = run[0];
        const lastSample = run[run.length - 1];

        const firstIndex = samples.findIndex(
            s => s.id === firstSample.id
        );

        const lastIndex = samples.findIndex(
            s => s.id === lastSample.id
        );

        const previousSample = samples[firstIndex - 1];
        const nextSample = samples[lastIndex + 1];

        const leftBoundary = previousSample
            ? previousSample.id
            : startId - 1;

        const rightBoundary = nextSample
            ? nextSample.id
            : endId + 1;

        const exactStart = await findFirstMatch(
            leftBoundary,
            firstSample.id
        );

        const exactEnd = await findLastMatch(
            lastSample.id,
            rightBoundary
        );

        console.log("\nCandidate range:");
        console.log("Start ID:", exactStart);
        console.log("End ID:", exactEnd);

        console.log(
            "Estimated records:",
            exactEnd - exactStart + 1
        );

        console.log(
            `Import command: node .\\consumerImporter.js ${exactStart} ${exactEnd}`
        );
    }
}

async function main() {
    const startId = Number(process.argv[2]);
    const endId = Number(process.argv[3]);

    if (
        !Number.isInteger(startId) ||
        !Number.isInteger(endId) ||
        startId <= 0 ||
        endId < startId
    ) {
        console.log(
            "Usage: node consumerDiscoveryNew.js <startId> <endId>"
        );

        process.exitCode = 1;
        return;
    }

    console.log("========== CONSUMER DISCOVERY ==========");
    console.log(`Range: ${startId} - ${endId}`);
    console.log(`Block size: ${BLOCK_SIZE}`);
    console.log(`Sample interval: ${SAMPLE_INTERVAL}`);

    try {
        for (
            let blockStart = startId;
            blockStart <= endId;
            blockStart += BLOCK_SIZE
        ) {
            const blockEnd = Math.min(
                blockStart + BLOCK_SIZE - 1,
                endId
            );

            await discoverRange(blockStart, blockEnd);
        }
    } catch (error) {
        errors++;

        console.error(
            "\nDiscovery error:",
            error.message
        );
    }

    console.log("\n========== DISCOVERY SUMMARY ==========");
    console.log("IDs checked:", idsChecked);
    console.log("Errors:", errors);
    console.log("========================================");
}

await main();
