const fs = require('fs');
const { execSync } = require('child_process');

try { require('node-fetch'); } catch(e) { execSync('npm install node-fetch@2', { stdio: 'inherit' }); }
try { require('adm-zip'); } catch(e) { execSync('npm install adm-zip', { stdio: 'inherit' }); }

const fetch = require('node-fetch');
const AdmZip = require('adm-zip');

const CLIENT_ID = "1000.1RDZEQQNVHVS8JQPNS9S6E5XN4VWAI";
const CLIENT_SECRET = "a11076a0be309dd09e87fd970dab6e5242a69ae785";
const REFRESH_TOKEN = "1000.0462988f108b8067e04c40ea5c4bd898.69e72ab639c76cbced696179c3cb2ea6";
const FIELDS = ["Puller","Lead_Source2","Lender","Sell_Rate","Funded_Amount","Created_Time","Stage"];

async function getAccessToken() {
  const res = await fetch('https://accounts.zoho.com/oauth/v2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: REFRESH_TOKEN
    })
  });
  return (await res.json()).access_token;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function createBulkJob(token, page) {
  const res = await fetch('https://www.zohoapis.com/crm/bulk/v8/read', {
    method: 'POST',
    headers: {
      'Authorization': `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      query: {
        module: { api_name: 'Deals' },
        fields: FIELDS,
        page,
        criteria: {
          comparator: "greater_than",
          field: { api_name: "Created_Time" },
          value: "2010-01-01T00:00:00+00:00"
        }
      }
    })
  });
  const data = await res.json();
  return data.data[0].details.id;
}

async function waitForJob(token, jobId) {
  while (true) {
    const res = await fetch(`https://www.zohoapis.com/crm/bulk/v8/read/${jobId}`, {
      headers: { 'Authorization': `Zoho-oauthtoken ${token}` }
    });
    const data = await res.json();
    const state = data.data[0].state;
    console.log(`  Job state: ${state}`);
    if (state === 'COMPLETED') return data.data[0].result;
    if (state === 'FAILURE') throw new Error('Bulk job failed');
    await sleep(3000);
  }
}

async function downloadJob(token, jobId) {
  const res = await fetch(`https://www.zohoapis.com/crm/bulk/v8/read/${jobId}/result`, {
    headers: { 'Authorization': `Zoho-oauthtoken ${token}` }
  });
  const buf = await res.buffer();
  const zip = new AdmZip(buf);
  return zip.readAsText(zip.getEntries()[0]);
}

function parseCSV(csv) {
  const lines = csv.trim().split('\n');
  const headers = lines[0].split(',').map(h => h.replace(/"/g,'').trim());
  return lines.slice(1).map(line => {
    const vals = line.match(/(".*?"|[^,\n]+|(?<=,)(?=,)|^(?=,)|(?<=,)$)/g) || [];
    const obj = {};
    headers.forEach((h,i) => obj[h] = (vals[i]||'').replace(/^"|"$/g,'').trim() || null);
    return obj;
  });
}

async function main() {
  console.log('Starting Zoho bulk pipeline sync...');
  const token = await getAccessToken();
  const allDeals = [];
  let page = 1;

  while (true) {
    console.log(`\nCreating bulk job for page ${page}...`);
    const jobId = await createBulkJob(token, page);
    const result = await waitForJob(token, jobId);
    const csv = await downloadJob(token, jobId);
    const records = parseCSV(csv);

    const deals = records.map(d => ({
      Puller_Name: d['Puller'] || null,
      Lead_Source2: d['Lead_Source2'] || null,
      Lender: d['Lender'] || null,
      Sell_Rate: d['Sell_Rate'] || null,
      Funded_Amount: d['Funded_Amount'] || null,
      Created_Time: d['Created_Time'] || null,
      Stage: d['Stage'] || null
    }));

    allDeals.push(...deals);
    console.log(`Got ${records.length} records — total: ${allDeals.length}`);

    if (!result.more_records) break;
    page++;
  }

  fs.writeFileSync('pipeline.json', JSON.stringify(allDeals, null, 2));
  console.log(`\nDone — saved ${allDeals.length} deals to pipeline.json`);
}

main().catch(console.error);