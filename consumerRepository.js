
import pool from "./db.js";

export async function saveConsumer(consumer) {
    // Prepare text content for future embedding generation
    const content = `
Consumer ID: ${consumer.consumerId}
Name: ${consumer.name}
Address: ${consumer.address}
Locality: ${consumer.locality}
Municipality: ${consumer.municipality}
`.trim();

    const query = `
        INSERT INTO consumers (
            consumer_id,
            name,
            address,
            locality,
            municipality,
            content
        )
        VALUES ($1, $2, $3, $4, $5, $6)

        ON CONFLICT (consumer_id)
        DO UPDATE SET
            name = EXCLUDED.name,
            address = EXCLUDED.address,
            locality = EXCLUDED.locality,
            municipality = EXCLUDED.municipality,
            content = EXCLUDED.content,
            updated_at = CURRENT_TIMESTAMP

        RETURNING *;
    `;

    const values = [
        consumer.consumerId,
        consumer.name,
        consumer.address,
        consumer.locality,
        consumer.municipality,
        content
    ];

    const result = await pool.query(query, values);

    return result.rows[0];
}
