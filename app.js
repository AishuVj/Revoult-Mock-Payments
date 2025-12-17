require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const helmet = require('helmet');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(helmet());
app.use(express.json());
app.use(cors());

// MOCK MODE - works without real credentials!
const MOCK_MODE = process.env.MOCK_MODE === 'true';

// Database (PostgreSQL for Render)
let db;
if (process.env.DATABASE_URL) {
    db = new Pool({ connectionString: process.env.DATABASE_URL });
} else {
// Local fallback (JSON file for testing)
const fs = require('fs');
db = {
query: async (sql, params) => {
const data = fs.existsSync('test-data.json') ? JSON.parse(fs.readFileSync('test-data.json')) : [];
return { rows: data };
}
};
}

// Create table (runs once)
db.query(`
CREATE TABLE IF NOT EXISTS payouts (
id SERIAL PRIMARY KEY,
internal_id UUID UNIQUE,
revolut_link_id TEXT,
link_url TEXT,
recipient_name TEXT,
recipient_email TEXT,
amount NUMERIC,
currency TEXT DEFAULT 'GBP',
reference TEXT,
status TEXT DEFAULT 'created',
email_sent BOOLEAN DEFAULT false,
error TEXT,
created_at TIMESTAMP DEFAULT NOW()
)
`).catch(console.log);

// Mock functions (for testing without credentials)
async function createPayoutLink(recipient) {
if (MOCK_MODE) {
return {
id: `mock_${uuidv4().slice(0,8)}`,
url: `https://mock-payout-${recipient.reference.toLowerCase()}.test`,
state: 'active'
};
}
throw new Error('Real Revolut integration not implemented yet');
}

async function sendPayoutEmail(payout) {
if (MOCK_MODE) {
console.log(`✅ Mock email sent to ${payout.recipient_email}`);
return true;
}
throw new Error('Real email integration not implemented yet');
}

// MAIN ENDPOINT: Create bulk payouts
app.post('/create-payouts', async (req, res) => {
try {
const recipients = req.body.recipients;

if (!Array.isArray(recipients) || recipients.length === 0) {
return res.status(400).json({ error: 'No recipients provided' });
}

console.log(`🚀 Creating ${recipients.length} payout links...`);

const results = [];

for (const recipient of recipients) {
const internalId = uuidv4();

try {
// 1. Create payout link
const revolutData = await createPayoutLink(recipient);

// 2. Send email
await sendPayoutEmail({
...recipient,
link_url: revolutData.url,
revolut_link_id: revolutData.id
});

// 3. Save to database
await db.query(`
INSERT INTO payouts (internal_id, revolut_link_id, link_url, recipient_name, recipient_email, amount, currency, reference, status, email_sent)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'completed', true)
`, [internalId, revolutData.id, revolutData.url, recipient.name, recipient.email, recipient.amount, recipient.currency || 'GBP', recipient.reference]);

results.push({ 
internal_id: internalId, 
status: 'success', 
link: revolutData.url,
email: recipient.email 
});

} catch (error) {
results.push({ 
internal_id, 
status: 'failed', 
error: error.message,
email: recipient.email 
});
}
}

res.json({
success: results.filter(r => r.status === 'success').length,
failed: results.filter(r => r.status === 'failed').length,
total: results.length,
results: results.slice(0, 10) // First 10 results
});

} catch (error) {
res.status(500).json({ error: error.message });
}
});

// View all payouts
app.get('/payouts', async (req, res) => {
const result = await db.query('SELECT * FROM payouts ORDER BY created_at DESC LIMIT 20');
res.json(result.rows);
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`🌟 Server running on port ${PORT}`);
  console.log('📋 Test with: POST /create-payouts');
});
