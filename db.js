
import pg from "pg";
import "dotenv/config";

const { Pool } = pg;

const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

export async function testConnection() {
    const result = await pool.query(
        "SELECT current_database()"
    );

    console.log(
        "Connected to:",
        result.rows[0].current_database
    );
}

export async function closePool() {
    await pool.end();
}

export default pool;
