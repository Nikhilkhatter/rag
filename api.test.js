
import { saveConsumer } from "./consumerRepository.js";

const url =
    "https://online.ulbharyana.gov.in/OnlineServices/OnlineWaterSewerPayment";

async function testApi(consumerId) {
    try {
        // Step 1: Initial GET request
        const initialResponse = await fetch(url);

        const cookies = initialResponse.headers.getSetCookie();

        const cookie = cookies
            .map(value => value.split(";")[0])
            .join("; ");

        // Step 2: POST request
        const formData = new FormData();

        formData.append("PaymentType", "2");
        formData.append("TransID", consumerId);

        const response = await fetch(url, {
            method: "POST",
            headers: {
                Cookie: cookie
            },
            body: formData
        });

        const html = await response.text();

        console.log(`Response length for ${consumerId}:`, html.length);

        // Step 3: Extract consumer information
        function extractConsumer(html, consumerId) {
            const index = html.indexOf(`<td>${consumerId}</td>`);

            if (index === -1) {
                console.log(`Consumer ${consumerId} not found`);
                return null;
            }

            const rowStart = html.lastIndexOf("<tr", index);
            const rowEnd = html.indexOf("</tr>", index) + 5;

            if (rowEnd < 5) {
                return null;
            }

            const rowHtml = html.substring(rowStart, rowEnd);

            const fields = [...rowHtml.matchAll(
                /<t[dh][^>]*>(.*?)<\/t[dh]>/gs
            )].map(match => match[1].trim());

            return {
                consumerId: fields[1],
                name: fields[2],
                address: fields[3],
                locality: fields[4],
                municipality: fields[5]
            };
        }

        const consumer = extractConsumer(html, consumerId);

        if (!consumer) {
            return null;
        }
        console.log("Consumer details:", consumer);

        /* 

        // Step 4: Save consumer in PostgreSQL
        const savedConsumer = await saveConsumer(consumer);

        console.log(`Saved consumer: ${savedConsumer.consumer_id}`);

        return savedConsumer; */

    } catch (error) {
        console.error(`Error for consumer ${consumerId}:`, error);
        return null;
    }
}

// Step 5: Fetch multiple consumers
const consumerIds = ["141320"];

const results = await Promise.all(
    consumerIds.map(id => testApi(id))
);

console.log("\nCompleted. Successfully saved:",
    results.filter(Boolean).length
);
