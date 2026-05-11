const fs = require('fs');
const deals = JSON.parse(fs.readFileSync('pipeline.json'));
const dates = deals.map(d => new Date(d.Created_Time)).filter(d => !isNaN(d));
dates.sort((a,b) => a-b);
console.log('Oldest deal:', dates[0].toLocaleDateString());
console.log('Newest deal:', dates[dates.length-1].toLocaleDateString());
console.log('Total deals:', deals.length);