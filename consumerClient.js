export const PORTAL_URL =
    "https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment";

export const TARGET_MUNICIPALITY = "MC Faridabad";

/** Pause execution for the specified duration in milliseconds. */
export function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Trim and lowercase a string value for case-insensitive comparison. */
export function normalize(value) {
    return String(value ?? "").trim().toLowerCase();
}

/** Return true when a consumer record belongs to the target municipality. */
export function isTargetConsumer(
    consumer,
    targetMunicipality = TARGET_MUNICIPALITY
) {
    return Boolean(
        consumer &&
        normalize(consumer.municipality) === normalize(targetMunicipality)
    );
}

/** Parse and validate <startId> <endId> CLI arguments. */
export function parseIdRange(argv, scriptName) {
    const [startArg, endArg] = argv.slice(2);

    const startId = Number(startArg);
    const endId = Number(endArg);

    if (
        !Number.isSafeInteger(startId) ||
        !Number.isSafeInteger(endId) ||
        startId <= 0 ||
        endId < startId
    ) {
        throw new Error(`Usage: node ${scriptName} <startId> <endId>`);
    }

    return { startId, endId };
}

/** Fetch and parse consumer details for one Consumer ID from the portal. */
export async function fetchConsumer(consumerId, { timeoutMs = 30000 } = {}) {
    // Step 1: Start a session
    const initialResponse = await fetch(PORTAL_URL, {
        signal: AbortSignal.timeout(timeoutMs)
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

    const response = await fetch(PORTAL_URL, {
        method: "POST",
        headers: {
            Cookie: cookie
        },
        body: formData,
        signal: AbortSignal.timeout(timeoutMs)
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
